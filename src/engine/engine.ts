import {
  expandDeckList,
  getEffectById,
  getStarterDeckById,
  isUnitCard,
  requireCardById,
} from '../data';
import type { StarterDeckDefinition } from '../data/types';
import {
  canFreePromoteUnit,
  findFirstOpenUnitSlot,
  hasActiveAuraLock,
  isStrategyTypeDisabled,
} from './auraRules';
import {
  activateTrapInClash,
  openClash,
  passClashPriority,
} from './clash';
import {
  continueCombatAfterClash,
  continueCombatAfterReveal,
  startAttack,
} from './combat';
import {
  MAX_HAND_SIZE,
  STARTING_HAND_SIZE,
  STARTING_HP,
} from './constants';
import {
  paySpellActivationCost,
  validateBlockSpellActivation,
} from './effectInterpreter';
import {
  shuffleDeterministic,
  validateDeckList,
  type DeckListInput,
} from './deck';
import {
  applyPromptResolution,
  drainPendingTriggers,
  executeActiveUnitEffect,
  initiateDiscardPrompt,
  triggerOnDeploy,
  triggerOnReveal,
} from './effects';
import {
  allocateId,
  applyDamage,
  cloneState,
  drawOneCard,
  opponentOf,
  payHpCost,
  pushEvent,
  returnDeployedUnitToHand,
  returnUnitStolenByRelic,
  sendDeployedUnitToFallen,
} from './helpers';
import type {
  CardInstance,
  ClashLink,
  DiscardEffectSpec,
  GameAction,
  GameState,
  PlayerId,
  PlayerState,
  ZoneSlotIndex,
} from './types';
import { EngineError } from './types';

export interface CreateGameOptions {
  player0Name?: string;
  player1Name?: string;
  player0Deck?: StarterDeckDefinition['id'] | DeckListInput;
  player1Deck?: StarterDeckDefinition['id'] | DeckListInput;
  seed?: number;
  shuffle?: boolean;
  validateDecks?: boolean;
}

function resolveDeckInput(
  input: StarterDeckDefinition['id'] | DeckListInput | undefined,
  fallbackId: StarterDeckDefinition['id'],
): DeckListInput {
  if (!input) {
    return expandDeckList(getStarterDeckById(fallbackId));
  }
  if (typeof input === 'string') {
    return expandDeckList(getStarterDeckById(input));
  }
  return input;
}

function buildPlayerState(
  id: PlayerId,
  name: string,
  deck: DeckListInput,
  nextIdCounter: { value: number },
  seed: number,
  shouldShuffle: boolean,
): { player: PlayerState; seed: number } {
  const makeInstance = (cardId: string): CardInstance => {
    const instanceId = `p${id}-c${nextIdCounter.value}`;
    nextIdCounter.value += 1;
    return { instanceId, cardId: requireCardById(cardId).id, owner: id };
  };

  let reserveZone = deck.reserveCardIds.map(makeInstance);
  let nextSeed = seed;
  if (shouldShuffle) {
    const shuffled = shuffleDeterministic(reserveZone, nextSeed);
    reserveZone = shuffled.items;
    nextSeed = shuffled.seed;
  }

  const evolutionZone = deck.evolutionCardIds.map(makeInstance);
  const hand = reserveZone.splice(0, STARTING_HAND_SIZE);

  return {
    player: {
      id,
      name,
      hp: STARTING_HP,
      reserveZone,
      evolutionZone,
      hand,
      deploymentZones: [null, null, null],
      strategyZones: [null, null, null],
      fallenZone: [],
      voidZone: [],
    },
    seed: nextSeed,
  };
}

/**
 * Creates a fresh immutable YINY game state.
 * Turn 1 skips Player 0's Draw Phase and starts directly in the Action Phase.
 */
export function createGame(options: CreateGameOptions = {}): GameState {
  const deck0 = resolveDeckInput(options.player0Deck, 'citadel-and-tide');
  const deck1 = resolveDeckInput(options.player1Deck, 'ember-and-gale');

  if (options.validateDecks !== false) {
    const v0 = validateDeckList(deck0);
    if (!v0.valid) {
      throw new EngineError(
        'INVALID_DECK',
        `Player 0 deck invalid: ${v0.errors.join(' ')}`,
      );
    }
    const v1 = validateDeckList(deck1);
    if (!v1.valid) {
      throw new EngineError(
        'INVALID_DECK',
        `Player 1 deck invalid: ${v1.errors.join(' ')}`,
      );
    }
  }

  const shouldShuffle = options.shuffle ?? true;
  const counter = { value: 1 };
  const initialSeed = options.seed ?? 1337;

  const p0 = buildPlayerState(
    0,
    options.player0Name ?? 'Commander 1',
    deck0,
    counter,
    initialSeed,
    shouldShuffle,
  );
  const p1 = buildPlayerState(
    1,
    options.player1Name ?? 'Commander 2',
    deck1,
    counter,
    p0.seed,
    shouldShuffle,
  );

  const state: GameState = {
    turnNumber: 1,
    activePlayer: 0,
    phase: 'ACTION', // Turn 1 skips Draw Phase
    players: [p0.player, p1.player],
    divineIntervention: null,
    standardDeploymentUsedThisTurn: false,
    usedEffectNamesThisTurn: [[], []],
    clash: null,
    combat: null,
    pendingPrompt: null,
    pendingTriggers: [],
    winner: null,
    winReason: null,
    rngState: p1.seed,
    nextEntityId: counter.value,
    log: [],
  };

  pushEvent(
    state,
    'GAME_STARTED',
    `Match started! Turn 1 (${state.players[0].name}) skips Draw Phase and begins in Action Phase.`,
    0,
  );

  return state;
}

export function canEnterCombat(state: GameState, playerId: PlayerId): boolean {
  if (state.winner !== null) return false;
  if (state.pendingPrompt !== null || state.clash !== null || state.combat !== null) {
    return false;
  }
  if (state.activePlayer !== playerId || state.phase !== 'ACTION') return false;
  // Turn-1 restriction: first Commander cannot enter Combat Phase on Turn 1
  if (state.turnNumber === 1) return false;
  return true;
}

export function canSwitchStance(
  state: GameState,
  playerId: PlayerId,
  slot: ZoneSlotIndex,
): boolean {
  if (state.winner !== null) return false;
  if (state.pendingPrompt !== null || state.clash !== null || state.combat !== null) {
    return false;
  }
  if (state.activePlayer !== playerId || state.phase !== 'ACTION') return false;
  if (hasActiveAuraLock(state, 'LOCK_STANCE')) return false;
  const unit = state.players[playerId].deploymentZones[slot];
  if (!unit) return false;
  if (unit.enteredTurn === state.turnNumber) return false;
  if (unit.stanceChangedThisTurn) return false;
  if (unit.hasAttackedThisTurn) return false;
  return true;
}

export function getRequiredSacrifices(level: number): number {
  if (level <= 4) return 0;
  if (level <= 6) return 1;
  return 2;
}

/**
 * Pure immutable helper to initiate a structured discard effect (`target: 'self' | 'opponent'`,
 * `revealHandBeforePick: boolean` defaulting to `false`). If the target hand is empty,
 * resolves as a no-op without setting a pending prompt.
 */
export function triggerDiscardEffect(
  currentState: GameState,
  spec: DiscardEffectSpec,
): GameState {
  const state = cloneState(currentState);
  if (state.winner !== null) {
    throw new EngineError('GAME_OVER', 'Cannot trigger discard after the match has ended.');
  }
  initiateDiscardPrompt(state, spec);
  return state;
}

function findFirstEmptyStrategySlot(
  state: GameState,
  playerId: PlayerId,
): ZoneSlotIndex | null {
  for (const s of [0, 1, 2] as const) {
    if (state.players[playerId].strategyZones[s] === null) return s;
  }
  return null;
}

function finalizeEndPhase(state: GameState): void {
  const endingTurn = state.turnNumber;
  const endingPlayer = state.activePlayer;

  // ER-49: AUTO_RETURN_TO_HAND_END — return active Player's units with that Ongoing step
  for (const slot of [0, 1, 2] as const) {
    const u = state.players[endingPlayer].deploymentZones[slot];
    if (!u || !u.faceUp) continue;
    const uCard = requireCardById(u.instance.cardId);
    const eff = getEffectById(uCard.effectId);
    if (
      eff &&
      eff.mode === 'BLOCK' &&
      eff.steps.some((s) => s.action === 'AUTO_RETURN_TO_HAND_END')
    ) {
      returnDeployedUnitToHand(state, endingPlayer, slot, `${uCard.name} End Phase`);
    }
  }

  // ER-22: Return units whose temporary control expires at End Phase
  for (const pId of [0, 1] as const) {
    for (const slot of [0, 1, 2] as const) {
      const unit = state.players[pId].deploymentZones[slot];
      if (
        !unit ||
        unit.controlExpiresAtEndOfTurn === undefined ||
        unit.controlExpiresAtEndOfTurn === null ||
        unit.controlExpiresAtEndOfTurn > endingTurn
      ) {
        continue;
      }
      unit.controlExpiresAtEndOfTurn = null;
      const origOwner = unit.instance.owner;
      if (origOwner !== pId) {
        state.players[pId].deploymentZones[slot] = null;
        const openSlot = findFirstOpenUnitSlot(state, origOwner);
        const uCard = requireCardById(unit.instance.cardId);
        if (openSlot !== null) {
          state.players[origOwner].deploymentZones[openSlot] = unit;
          pushEvent(
            state,
            'CONTROL_RETURNED',
            `${uCard.name} returned to ${state.players[origOwner].name}'s Unit Zone at End Phase.`,
            origOwner,
          );
        } else {
          state.players[origOwner].fallenZone.push(unit.instance);
          pushEvent(
            state,
            'UNIT_TO_FALLEN',
            `${uCard.name} was sent to ${state.players[origOwner].name}'s Discard Zone (no open Unit Zone on control return).`,
            origOwner,
          );
        }
      }
    }
  }

  // ER-45: Relic End Phase burn on equipped units
  for (const p of state.players) {
    for (const strat of p.strategyZones) {
      if (!strat || !strat.faceUp || !strat.equippedToInstanceId) continue;
      const relicCard = requireCardById(strat.instance.cardId);
      const eff = getEffectById(relicCard.effectId);
      if (!eff || eff.mode !== 'BLOCK' || eff.trigger !== 'RELIC') continue;
      for (const step of eff.steps) {
        if (step.action === 'MODIFY_STATS' && step.endPhaseBurn && step.endPhaseBurn > 0) {
          for (const targetOwner of [0, 1] as const) {
            const hasUnit = state.players[targetOwner].deploymentZones.some(
              (u) => u && u.instance.instanceId === strat.equippedToInstanceId,
            );
            if (hasUnit && targetOwner === endingPlayer) {
              applyDamage(state, targetOwner, step.endPhaseBurn, 'EFFECT', relicCard.name);
            }
          }
        }
      }
    }
  }
  if (state.winner !== null) return;

  // ER-17 / ER-34: Optional End Phase HP upkeep on active Player's Aura/Field AURA_LOCK
  for (const slot of [0, 1, 2] as const) {
    const strat = state.players[endingPlayer].strategyZones[slot];
    if (!strat || !strat.faceUp) continue;
    const card = requireCardById(strat.instance.cardId);
    if (card.category !== 'Spell Card' || card.subtype !== 'Aura') continue;
    const eff = getEffectById(card.effectId);
    const lockStep = eff?.steps.find((s) => s.action === 'AURA_LOCK');
    if (lockStep && lockStep.action === 'AURA_LOCK' && lockStep.endPhaseHpCost && lockStep.endPhaseHpCost > 0) {
      if (state.players[endingPlayer].hp > lockStep.endPhaseHpCost) {
        payHpCost(state, endingPlayer, lockStep.endPhaseHpCost, card.name);
      } else {
        state.players[endingPlayer].strategyZones[slot] = null;
        state.players[strat.instance.owner].fallenZone.push(strat.instance);
        returnUnitStolenByRelic(state, strat.instance.instanceId);
        pushEvent(
          state,
          'AURA_EXPIRED',
          `${card.name} was sent to the Discard Zone (could not pay ${lockStep.endPhaseHpCost} HP upkeep).`,
          endingPlayer,
        );
      }
    }
  }
  if (state.winner !== null) return;

  // Clear end-of-turn temporary modifiers and per-turn flags on all units
  for (const p of state.players) {
    for (const unit of p.deploymentZones) {
      if (unit) {
        unit.tempModifiers = unit.tempModifiers.filter(
          (m) => m.expiresAtEndOfTurn > endingTurn,
        );
        unit.stanceChangedThisTurn = false;
        unit.hasAttackedThisTurn = false;
        unit.attacksDeclaredThisTurn = 0;
        unit.protectionUsedThisTurn = false;
      }
    }
  }

  state.standardDeploymentUsedThisTurn = false;
  state.usedEffectNamesThisTurn = [[], []];
  state.activePlayer = opponentOf(state.activePlayer);
  state.turnNumber += 1;

  // ER-46: Skip next Draw Phase if flagged by COST_SKIP_NEXT_DRAW
  if (state.skipNextDrawPhase?.[state.activePlayer]) {
    state.skipNextDrawPhase[state.activePlayer] = false;
    state.phase = 'ACTION';
    pushEvent(
      state,
      'DRAW_PHASE_SKIPPED',
      `Turn ${state.turnNumber} begins (${state.players[state.activePlayer].name}) — Draw Phase skipped due to card cost.`,
      state.activePlayer,
    );
    return;
  }

  state.phase = 'DRAW';

  pushEvent(
    state,
    'TURN_STARTED',
    `Turn ${state.turnNumber} begins (${state.players[state.activePlayer].name}) — Draw Phase.`,
    state.activePlayer,
  );
}

function requireNoBlockingState(state: GameState): void {
  if (state.winner !== null) {
    throw new EngineError('GAME_OVER', 'Match has already ended.');
  }
  if (state.pendingPrompt !== null) {
    throw new EngineError(
      'PROMPT_PENDING',
      `Must resolve pending ${state.pendingPrompt.type} prompt before taking another action.`,
    );
  }
  if (state.clash !== null) {
    throw new EngineError('CLASH_IN_PROGRESS', 'A Clash is currently resolving.');
  }
}

function requireActiveActionPhase(state: GameState, playerId: PlayerId): void {
  requireNoBlockingState(state);
  if (state.activePlayer !== playerId) {
    throw new EngineError('WRONG_PLAYER', 'It is not your turn.');
  }
  if (state.phase !== 'ACTION') {
    throw new EngineError(
      'WRONG_PHASE',
      `Action is only allowed in Action Phase (current: ${state.phase}).`,
    );
  }
}

/**
 * Pure immutable state transition function for the YINY headless rules engine.
 */
export function dispatch(
  currentState: GameState,
  action: GameAction,
): GameState {
  const state = cloneState(currentState);

  if (state.winner !== null) {
    throw new EngineError('GAME_OVER', 'Cannot dispatch actions after the match has ended.');
  }

  switch (action.type) {
    case 'DRAW_CARD': {
      requireNoBlockingState(state);
      if (state.activePlayer !== action.playerId) {
        throw new EngineError('WRONG_PLAYER', 'Only the active Commander draws in Draw Phase.');
      }
      if (state.phase !== 'DRAW') {
        throw new EngineError('WRONG_PHASE', 'DRAW_CARD is only valid during Draw Phase.');
      }
      drawOneCard(state, action.playerId, 'Draw Phase');
      if (state.winner === null) {
        state.phase = 'ACTION';
        pushEvent(
          state,
          'PHASE_CHANGED',
          `${state.players[action.playerId].name} entered Action Phase.`,
          action.playerId,
        );
      }
      return state;
    }

    case 'DEPLOY_UNIT': {
      requireActiveActionPhase(state, action.playerId);
      if (state.standardDeploymentUsedThisTurn) {
        throw new EngineError(
          'STANDARD_DEPLOYMENT_USED',
          'You have already used your 1 Standard Deployment this turn.',
        );
      }
      const player = state.players[action.playerId];
      if (player.deploymentZones[action.slot] !== null) {
        throw new EngineError('ZONE_OCCUPIED', 'Selected Deployment Zone is occupied.');
      }
      const handIdx = player.hand.findIndex(
        (c) => c.instanceId === action.handInstanceId,
      );
      if (handIdx === -1) {
        throw new EngineError('CARD_NOT_IN_HAND', 'Selected card is not in your hand.');
      }
      const instance = player.hand[handIdx];
      const card = requireCardById(instance.cardId);
      if (!isUnitCard(card) || card.deckZone !== 'Reserve Zone') {
        throw new EngineError('NOT_DEPLOYABLE_UNIT', 'Only Reserve Zone units can be Deployed.');
      }
      if (card.level > 4 && !canFreePromoteUnit(state, action.playerId, card)) {
        throw new EngineError(
          'LEVEL_REQUIRES_PROMOTION',
          `${card.name} is Level ${card.level} and must be Promoted with sacrifices.`,
        );
      }

      player.hand.splice(handIdx, 1);
      const deployed = {
        instance,
        stance: 'ATTACK' as const,
        faceUp: true,
        enteredTurn: state.turnNumber,
        stanceChangedThisTurn: false,
        hasAttackedThisTurn: false,
        attacksDeclaredThisTurn: 0,
        protectionUsedThisTurn: false,
        tempModifiers: [],
      };
      player.deploymentZones[action.slot] = deployed;
      state.standardDeploymentUsedThisTurn = true;

      pushEvent(
        state,
        'UNIT_DEPLOYED',
        `${player.name} Deployed ${card.name} (ATK ${card.atk} / DEF ${card.def}) into Zone ${action.slot + 1}.`,
        action.playerId,
        { cardId: card.id, slot: action.slot },
      );

      triggerOnDeploy(state, action.playerId, deployed);
      if (state.pendingPrompt === null && state.winner === null) {
        // ER-48: Open ON_DEPLOY_OR_PROMOTE Snare Trap Clash window (auto-skips if no live eligible Trap)
        openClash(
          state,
          'UNIT_DEPLOYED_OR_PROMOTED',
          null,
          opponentOf(action.playerId),
        );
      }
      return state;
    }

    case 'CONCEAL_UNIT': {
      requireActiveActionPhase(state, action.playerId);
      if (hasActiveAuraLock(state, 'NO_CONCEAL')) {
        throw new EngineError(
          'CONCEAL_LOCKED_BY_AURA',
          'An active Aura or Field effect prevents Concealing units face-down.',
        );
      }
      if (state.standardDeploymentUsedThisTurn) {
        throw new EngineError(
          'STANDARD_DEPLOYMENT_USED',
          'You have already used your 1 Standard Deployment this turn.',
        );
      }
      const player = state.players[action.playerId];
      if (player.deploymentZones[action.slot] !== null) {
        throw new EngineError('ZONE_OCCUPIED', 'Selected Deployment Zone is occupied.');
      }
      const handIdx = player.hand.findIndex(
        (c) => c.instanceId === action.handInstanceId,
      );
      if (handIdx === -1) {
        throw new EngineError('CARD_NOT_IN_HAND', 'Selected card is not in your hand.');
      }
      const instance = player.hand[handIdx];
      const card = requireCardById(instance.cardId);
      if (!isUnitCard(card) || card.deckZone !== 'Reserve Zone') {
        throw new EngineError('NOT_DEPLOYABLE_UNIT', 'Only Reserve Zone units can be Concealed.');
      }
      if (card.level > 4) {
        throw new EngineError(
          'LEVEL_REQUIRES_PROMOTION',
          `${card.name} is Level ${card.level} and cannot be Concealed without Promotion.`,
        );
      }

      player.hand.splice(handIdx, 1);
      player.deploymentZones[action.slot] = {
        instance,
        stance: 'DEFENSE',
        faceUp: false,
        enteredTurn: state.turnNumber,
        stanceChangedThisTurn: false,
        hasAttackedThisTurn: false,
        tempModifiers: [],
      };
      state.standardDeploymentUsedThisTurn = true;

      pushEvent(
        state,
        'UNIT_CONCEALED',
        `${player.name} Concealed a unit face-down in Defense Stance in Zone ${action.slot + 1}.`,
        action.playerId,
        { slot: action.slot },
      );
      return state;
    }

    case 'PROMOTE_UNIT': {
      requireActiveActionPhase(state, action.playerId);
      if (state.standardDeploymentUsedThisTurn) {
        throw new EngineError(
          'STANDARD_DEPLOYMENT_USED',
          'You have already used your 1 Standard Deployment this turn.',
        );
      }
      const player = state.players[action.playerId];
      const handIdx = player.hand.findIndex(
        (c) => c.instanceId === action.handInstanceId,
      );
      if (handIdx === -1) {
        throw new EngineError('CARD_NOT_IN_HAND', 'Selected card is not in your hand.');
      }
      const instance = player.hand[handIdx];
      const card = requireCardById(instance.cardId);
      if (!isUnitCard(card) || card.deckZone !== 'Reserve Zone') {
        throw new EngineError('NOT_DEPLOYABLE_UNIT', 'Only Reserve Zone units can be Promoted.');
      }
      const required = getRequiredSacrifices(card.level);
      if (required === 0) {
        throw new EngineError(
          'NO_PROMOTION_NEEDED',
          `${card.name} is Level ${card.level} and should be Deployed or Concealed instead.`,
        );
      }
      const uniqueSacrifices = new Set(action.sacrificeSlots);
      if (
        action.sacrificeSlots.length !== required ||
        uniqueSacrifices.size !== required
      ) {
        throw new EngineError(
          'INVALID_SACRIFICES',
          `${card.name} (Level ${card.level}) requires exactly ${required} distinct sacrifice(s).`,
        );
      }
      for (const s of action.sacrificeSlots) {
        if (!player.deploymentZones[s]) {
          throw new EngineError(
            'INVALID_SACRIFICES',
            `Deployment Zone ${s} has no unit to sacrifice.`,
          );
        }
      }

      // Target slot must either be currently empty OR one of the sacrificed slots
      if (
        player.deploymentZones[action.targetSlot] !== null &&
        !uniqueSacrifices.has(action.targetSlot)
      ) {
        throw new EngineError(
          'ZONE_OCCUPIED',
          'Target Deployment Zone must be empty or vacated by a sacrifice.',
        );
      }

      // Sacrifice units to Fallen Zone
      for (const s of action.sacrificeSlots) {
        sendDeployedUnitToFallen(
          state,
          action.playerId,
          s,
          `sacrificed to Promote ${card.name}`,
        );
      }

      player.hand.splice(handIdx, 1);
      const stance = action.stance ?? 'ATTACK';
      const deployed = {
        instance,
        stance,
        faceUp: true,
        enteredTurn: state.turnNumber,
        stanceChangedThisTurn: false,
        hasAttackedThisTurn: false,
        tempModifiers: [],
      };
      player.deploymentZones[action.targetSlot] = deployed;
      state.standardDeploymentUsedThisTurn = true;

      pushEvent(
        state,
        'UNIT_PROMOTED',
        `${player.name} Promoted ${card.name} into Zone ${action.targetSlot + 1} (${stance} Stance).`,
        action.playerId,
        { cardId: card.id, slot: action.targetSlot, sacrifices: action.sacrificeSlots },
      );

      // Resolve any On Deploy or On Fallen triggers from sacrificed units
      triggerOnDeploy(state, action.playerId, deployed);
      if (state.pendingPrompt === null) {
        drainPendingTriggers(state);
      }
      if (state.pendingPrompt === null && state.winner === null) {
        // ER-48: Open ON_DEPLOY_OR_PROMOTE Snare Trap Clash window
        openClash(
          state,
          'UNIT_DEPLOYED_OR_PROMOTED',
          null,
          opponentOf(action.playerId),
        );
      }
      return state;
    }

    case 'SPECIAL_DEPLOY_TO_OPPONENT': {
      // ER-62: Sacrifice N opponent units to deploy this boss from hand onto opponent's Unit Zone
      requireActiveActionPhase(state, action.playerId);
      const player = state.players[action.playerId];
      const opp = opponentOf(action.playerId);
      const oppState = state.players[opp];
      const handIdx = player.hand.findIndex(
        (c) => c.instanceId === action.handInstanceId,
      );
      if (handIdx === -1) {
        throw new EngineError('CARD_NOT_IN_HAND', 'Selected card is not in your hand.');
      }
      const instance = player.hand[handIdx];
      const card = requireCardById(instance.cardId);
      const eff = getEffectById(card.effectId);
      const specialStep = eff?.steps.find(
        (s) => s.action === 'SPECIAL_DEPLOY_TO_OPPONENT',
      );
      if (
        !isUnitCard(card) ||
        !specialStep ||
        specialStep.action !== 'SPECIAL_DEPLOY_TO_OPPONENT'
      ) {
        throw new EngineError(
          'INVALID_ACTION',
          `${card.name} cannot be Special Deployed to the opponent's Unit Zone.`,
        );
      }
      const reqCount = specialStep.sacrificeEnemyCount;
      const uniqueEnemySlots = new Set(action.sacrificeEnemySlots);
      if (
        action.sacrificeEnemySlots.length !== reqCount ||
        uniqueEnemySlots.size !== reqCount
      ) {
        throw new EngineError(
          'INVALID_SACRIFICES',
          `${card.name} requires sacrificing exactly ${reqCount} opponent unit(s).`,
        );
      }
      for (const s of action.sacrificeEnemySlots) {
        if (!oppState.deploymentZones[s]) {
          throw new EngineError(
            'INVALID_SACRIFICES',
            `Opponent Unit Zone ${s} has no unit to sacrifice.`,
          );
        }
      }
      if (
        oppState.deploymentZones[action.targetSlot] !== null &&
        !uniqueEnemySlots.has(action.targetSlot)
      ) {
        throw new EngineError(
          'ZONE_OCCUPIED',
          'Target opponent Unit Zone must be empty or vacated by a sacrificed unit.',
        );
      }
      for (const s of action.sacrificeEnemySlots) {
        sendDeployedUnitToFallen(
          state,
          opp,
          s,
          `sacrificed to Special Deploy ${card.name}`,
        );
      }
      player.hand.splice(handIdx, 1);
      oppState.deploymentZones[action.targetSlot] = {
        instance,
        stance: 'ATTACK',
        faceUp: true,
        enteredTurn: state.turnNumber,
        stanceChangedThisTurn: false,
        hasAttackedThisTurn: false,
        attacksDeclaredThisTurn: 0,
        protectionUsedThisTurn: false,
        tempModifiers: [],
      };
      pushEvent(
        state,
        'UNIT_SPECIAL_DEPLOYED_TO_OPPONENT',
        `${player.name} sacrificed ${reqCount} opponent unit(s) to deploy ${card.name} onto ${oppState.name}'s Unit Zone ${action.targetSlot + 1}!`,
        action.playerId,
        { cardId: card.id, slot: action.targetSlot },
      );
      drainPendingTriggers(state);
      return state;
    }

    case 'SWITCH_STANCE': {
      requireActiveActionPhase(state, action.playerId);
      if (hasActiveAuraLock(state, 'LOCK_STANCE')) {
        throw new EngineError(
          'STANCE_LOCKED_BY_AURA',
          'An active Aura or Field effect prevents manual stance changes.',
        );
      }
      const player = state.players[action.playerId];
      const unit = player.deploymentZones[action.slot];
      if (!unit) {
        throw new EngineError('EMPTY_ZONE', 'No unit in that Deployment Zone.');
      }
      if (unit.enteredTurn === state.turnNumber) {
        throw new EngineError(
          'STANCE_LOCKED_ENTRY_TURN',
          'A unit cannot manually switch stance on the turn it entered the Deployment Zone.',
        );
      }
      if (unit.stanceChangedThisTurn) {
        throw new EngineError(
          'STANCE_ALREADY_CHANGED',
          'This unit has already manually changed stance this turn.',
        );
      }
      if (unit.hasAttackedThisTurn) {
        throw new EngineError(
          'STANCE_LOCKED_ATTACKED',
          'A unit cannot manually switch stance after declaring an attack this turn.',
        );
      }

      const card = requireCardById(unit.instance.cardId);
      const wasConcealed = !unit.faceUp;
      unit.stanceChangedThisTurn = true;

      if (wasConcealed) {
        unit.faceUp = true;
        unit.stance = 'ATTACK';
        pushEvent(
          state,
          'UNIT_FLIPPED_MANUAL',
          `${player.name} flipped Concealed ${card.name} face-up into Attack Stance!`,
          action.playerId,
          { cardId: card.id, slot: action.slot },
        );
        triggerOnReveal(state, action.playerId, unit);
      } else {
        unit.stance = unit.stance === 'ATTACK' ? 'DEFENSE' : 'ATTACK';
        pushEvent(
          state,
          'STANCE_SWITCHED',
          `${player.name} switched ${card.name} to ${unit.stance} Stance.`,
          action.playerId,
          { cardId: card.id, slot: action.slot, stance: unit.stance },
        );
      }
      return state;
    }

    case 'SET_TRAP': {
      requireActiveActionPhase(state, action.playerId);
      const player = state.players[action.playerId];
      if (player.strategyZones[action.strategySlot] !== null) {
        throw new EngineError('ZONE_OCCUPIED', 'Selected Strategy Zone is occupied.');
      }
      const handIdx = player.hand.findIndex(
        (c) => c.instanceId === action.handInstanceId,
      );
      if (handIdx === -1) {
        throw new EngineError('CARD_NOT_IN_HAND', 'Selected card is not in your hand.');
      }
      const instance = player.hand[handIdx];
      const card = requireCardById(instance.cardId);
      if (card.category !== 'Trap Card') {
        throw new EngineError(
          'NOT_A_TRAP',
          'Only Trap Cards can be Set face-down in the Strategy Zone.',
        );
      }

      player.hand.splice(handIdx, 1);
      player.strategyZones[action.strategySlot] = {
        instance,
        faceUp: false,
        setTurn: state.turnNumber,
        equippedToInstanceId: null,
      };

      pushEvent(
        state,
        'TRAP_SET',
        `${player.name} Set a Trap Card face-down in Strategy Zone ${action.strategySlot + 1}.`,
        action.playerId,
        { strategySlot: action.strategySlot },
      );
      return state;
    }

    case 'ACTIVATE_SPELL': {
      requireActiveActionPhase(state, action.playerId);
      if (isStrategyTypeDisabled(state, action.playerId, 'SPELL')) {
        throw new EngineError(
          'SPELLS_DISABLED',
          'Spell activation is currently disabled by an active card effect.',
        );
      }
      const player = state.players[action.playerId];
      const opp = opponentOf(action.playerId);
      const handIdx = player.hand.findIndex(
        (c) => c.instanceId === action.handInstanceId,
      );
      if (handIdx === -1) {
        throw new EngineError('CARD_NOT_IN_HAND', 'Selected Spell is not in your hand.');
      }
      const instance = player.hand[handIdx];
      const card = requireCardById(instance.cardId);
      if (card.category !== 'Spell Card') {
        throw new EngineError('NOT_A_SPELL', `${card.name} is not a Spell Card.`);
      }

      const stratSlot =
        action.strategySlot ?? findFirstEmptyStrategySlot(state, action.playerId);
      if (stratSlot === null || player.strategyZones[stratSlot] !== null) {
        throw new EngineError(
          'NO_STRATEGY_ZONE',
          'No empty Strategy Zone slot available to activate this Spell.',
        );
      }

      // Validate targets & costs via data-driven block interpreter BEFORE placing on Clash stack
      validateBlockSpellActivation(state, action.playerId, card, action);

      // Pay immediate HP activation cost if defined on the block effect
      paySpellActivationCost(state, action.playerId, card);

      // Place Spell face-up in Strategy Zone and open Clash window
      player.hand.splice(handIdx, 1);
      player.strategyZones[stratSlot] = {
        instance,
        faceUp: true,
        setTurn: state.turnNumber,
        equippedToInstanceId: null,
      };

      const link: ClashLink = {
        id: allocateId(state, 'clash'),
        controller: action.playerId,
        instance,
        speed: 'NORMAL',
        strategySlot: stratSlot,
        payload: {
          strategySlot: stratSlot,
          targetPlayer: action.targetPlayer,
          targetSlot: action.targetSlot,
          targetStrategyOwner: action.targetStrategyOwner,
          targetStrategySlot: action.targetStrategySlot,
          evolutionInstanceId: action.evolutionInstanceId,
          materialInstanceIds: action.materialInstanceIds,
          targetDeploymentSlot: action.targetDeploymentSlot,
          evolveStance: action.evolveStance,
          sacrificeSlots: action.sacrificeSlots,
        },
        cancelsLinkId: null,
        canceled: false,
      };

      pushEvent(
        state,
        'SPELL_ACTIVATED',
        `${player.name} activated Spell Card: ${card.name}.`,
        action.playerId,
        { cardId: card.id, strategySlot: stratSlot },
      );

      openClash(state, 'SPELL_OR_FIELD_ACTIVATION', link, opp);
      return state;
    }

    case 'ACTIVATE_DIVINE_INTERVENTION': {
      requireActiveActionPhase(state, action.playerId);
      if (isStrategyTypeDisabled(state, action.playerId, 'SPELL')) {
        throw new EngineError(
          'SPELLS_DISABLED',
          'Field / Spell activation is currently disabled by an active card effect.',
        );
      }
      const player = state.players[action.playerId];
      const opp = opponentOf(action.playerId);
      const handIdx = player.hand.findIndex(
        (c) => c.instanceId === action.handInstanceId,
      );
      if (handIdx === -1) {
        throw new EngineError(
          'CARD_NOT_IN_HAND',
          'Selected Divine Intervention is not in your hand.',
        );
      }
      const instance = player.hand[handIdx];
      const card = requireCardById(instance.cardId);
      if (card.category !== 'Divine Intervention') {
        throw new EngineError(
          'NOT_DIVINE_INTERVENTION',
          `${card.name} is not a Divine Intervention card.`,
        );
      }

      player.hand.splice(handIdx, 1);
      const link: ClashLink = {
        id: allocateId(state, 'clash'),
        controller: action.playerId,
        instance,
        speed: 'NORMAL',
        strategySlot: null,
        payload: {},
        cancelsLinkId: null,
        canceled: false,
      };

      pushEvent(
        state,
        'DIVINE_INTERVENTION_ACTIVATED',
        `${player.name} activated Divine Intervention: ${card.name}.`,
        action.playerId,
        { cardId: card.id },
      );

      openClash(state, 'SPELL_OR_FIELD_ACTIVATION', link, opp);
      return state;
    }

    case 'ACTIVATE_UNIT_EFFECT': {
      requireActiveActionPhase(state, action.playerId);
      executeActiveUnitEffect(
        state,
        action.playerId,
        action.slot,
        action.targetPlayer,
        action.targetSlot,
        action.sacrificeSlots,
      );
      return state;
    }

    case 'ENTER_COMBAT': {
      requireActiveActionPhase(state, action.playerId);
      if (state.turnNumber === 1) {
        throw new EngineError(
          'TURN_1_NO_COMBAT',
          'The first Commander cannot enter the Combat Phase on Turn 1.',
        );
      }
      state.phase = 'COMBAT';
      pushEvent(
        state,
        'PHASE_CHANGED',
        `${state.players[action.playerId].name} entered Combat Phase.`,
        action.playerId,
      );
      return state;
    }

    case 'DECLARE_ATTACK': {
      requireNoBlockingState(state);
      startAttack(
        state,
        action.playerId,
        action.attackerSlot,
        action.targetSlot,
      );
      return state;
    }

    case 'ACTIVATE_TRAP': {
      const resolved = activateTrapInClash(
        state,
        action.playerId,
        action.strategySlot,
      );
      if (resolved && state.combat !== null && state.pendingPrompt === null) {
        continueCombatAfterClash(state);
      }
      return state;
    }

    case 'PASS_CLASH': {
      const resolved = passClashPriority(state, action.playerId);
      if (resolved && state.combat !== null && state.pendingPrompt === null) {
        continueCombatAfterClash(state);
      }
      return state;
    }

    case 'RESOLVE_PROMPT': {
      const resolvedKind = applyPromptResolution(
        state,
        action.playerId,
        action.selectedInstanceIds,
        action.selectedSlot,
        action.choiceIndex,
      );

      if (resolvedKind === 'END_PHASE_HAND_LIMIT') {
        finalizeEndPhase(state);
        return state;
      }

      if (
        state.combat !== null &&
        state.combat.step === 'TRAP_CLASH' &&
        state.pendingPrompt === null
      ) {
        continueCombatAfterClash(state);
        return state;
      }

      if (
        state.combat !== null &&
        state.combat.step === 'ON_REVEAL' &&
        state.pendingPrompt === null
      ) {
        continueCombatAfterReveal(state);
        return state;
      }

      drainPendingTriggers(state);
      return state;
    }

    case 'END_TURN': {
      requireNoBlockingState(state);
      if (state.activePlayer !== action.playerId) {
        throw new EngineError('WRONG_PLAYER', 'Only the active Commander may end the turn.');
      }
      if (state.phase !== 'ACTION' && state.phase !== 'COMBAT') {
        throw new EngineError(
          'WRONG_PHASE',
          `Cannot end turn from ${state.phase} phase.`,
        );
      }

      state.phase = 'END';
      const player = state.players[action.playerId];
      if (player.hand.length > MAX_HAND_SIZE) {
        const excess = player.hand.length - MAX_HAND_SIZE;
        initiateDiscardPrompt(state, {
          actorPlayerId: action.playerId,
          target: 'self',
          count: excess,
          revealHandBeforePick: false,
          reason: 'END_PHASE_HAND_LIMIT',
        });
        pushEvent(
          state,
          'END_PHASE_DISCARD_REQUIRED',
          `${player.name} has ${player.hand.length} cards in hand and must discard ${excess} card(s).`,
          action.playerId,
        );
        return state;
      }

      finalizeEndPhase(state);
      return state;
    }

    default: {
      const _exhaustive: never = action;
      throw new EngineError(
        'UNKNOWN_ACTION',
        `Unknown action: ${JSON.stringify(_exhaustive)}`,
      );
    }
  }
}

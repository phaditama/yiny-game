import { requireCardById } from '../data';
import type { EffectStep } from '../data/types';
import {
  findFirstOpenUnitSlot,
  tryConsumeDestructionProtection,
} from './auraRules';
import {
  executeBlockActiveUnitEffect,
  executeBlockSteps,
  resolveBlockClashLink,
  triggerBlockUnitEffect,
} from './effectInterpreter';
import {
  allocateId,
  applySimultaneousEffectDamage,
  drawOneCard,
  forceConcealDeployedUnit,
  opponentOf,
  pushEvent,
  returnDeployedUnitToHand,
  sendDeployedUnitToFallen,
  sendDeployedUnitToVoid,
  shuffleReserveZone,
} from './helpers';
import { computeUnitStats } from './stats';
import type {
  ClashLink,
  DeployedUnit,
  DiscardEffectSpec,
  DiscardPromptCardView,
  GameState,
  PlayerId,
  ZoneSlotIndex,
} from './types';
import { EngineError } from './types';

/**
 * Triggers `On Deploy` effect for a face-up newly deployed unit (Hard OPT).
 */
export function triggerOnDeploy(
  state: GameState,
  playerId: PlayerId,
  unit: DeployedUnit,
): void {
  if (state.winner !== null) return;
  const card = requireCardById(unit.instance.cardId);
  if (
    (card.category !== 'Special Unit' && card.category !== 'Evolved Unit') ||
    card.subtype !== 'On Deploy'
  ) {
    return;
  }
  triggerBlockUnitEffect(state, playerId, card, 'ON_DEPLOY', initiateDiscardPrompt);
}

/**
 * Initiates a structured discard prompt using explicit `target` ('self' | 'opponent')
 * and `revealHandBeforePick` (default false) flags.
 *
 * If the target hand is empty (or count <= 0), resolves cleanly as a no-op without pausing.
 * Returns `true` if a `SELECT_DISCARD` prompt was opened, `false` if resolved as a no-op.
 */
export function initiateDiscardPrompt(
  state: GameState,
  spec: DiscardEffectSpec,
  remainingSteps?: EffectStep[],
): boolean {
  const targetPlayerId =
    spec.target === 'self' ? spec.actorPlayerId : opponentOf(spec.actorPlayerId);
  const revealHandBeforePick = spec.revealHandBeforePick ?? false;
  const reason = spec.reason ?? 'CARD_EFFECT';
  const targetHand = state.players[targetPlayerId].hand;

  if (spec.count <= 0 || targetHand.length === 0) {
    pushEvent(
      state,
      'DISCARD_NOOP',
      `${state.players[targetPlayerId].name}'s hand is empty; discard step resolved as a no-op.`,
      spec.actorPlayerId,
      {
        target: spec.target,
        targetPlayerId,
        revealHandBeforePick,
        requestedCount: spec.count,
        reason,
        sourceCardName: spec.sourceCardName,
      },
    );
    return false;
  }

  const actualCount = Math.min(spec.count, targetHand.length);
  state.pendingPrompt = {
    type: 'SELECT_DISCARD',
    playerId: spec.actorPlayerId,
    target: spec.target,
    targetPlayerId,
    revealHandBeforePick,
    count: actualCount,
    reason,
    sourceCardName: spec.sourceCardName,
    ...(remainingSteps && remainingSteps.length > 0 ? { remainingSteps } : {}),
  };

  pushEvent(
    state,
    'DISCARD_PROMPT_OPENED',
    `${state.players[spec.actorPlayerId].name} must select ${actualCount} card(s) to discard from ${
      spec.target === 'self'
        ? 'their own hand'
        : `${state.players[targetPlayerId].name}'s ${revealHandBeforePick ? 'revealed' : 'hidden'} hand`
    }.`,
    spec.actorPlayerId,
    {
      target: spec.target,
      targetPlayerId,
      revealHandBeforePick,
      count: actualCount,
      reason,
      sourceCardName: spec.sourceCardName,
    },
  );
  return true;
}

/**
 * Returns the visibility-safe card list for an active `SELECT_DISCARD` prompt.
 * - `target: 'self'` -> cards are face-up (`cardId` exposed).
 * - `target: 'opponent', revealHandBeforePick: true` -> cards are face-up (`cardId` exposed).
 * - `target: 'opponent', revealHandBeforePick: false` -> cards are face-down (`cardId: null`).
 */
export function getDiscardPromptView(
  state: GameState,
): DiscardPromptCardView[] | null {
  const prompt = state.pendingPrompt;
  if (!prompt || prompt.type !== 'SELECT_DISCARD') return null;

  const isFaceUp = prompt.target === 'self' || prompt.revealHandBeforePick;
  return state.players[prompt.targetPlayerId].hand.map((inst) => ({
    instanceId: inst.instanceId,
    faceUp: isFaceUp,
    cardId: isFaceUp ? inst.cardId : null,
  }));
}

/**
 * Triggers `On Reveal` effect when a Concealed unit is flipped face-up (Hard OPT).
 */
export function triggerOnReveal(
  state: GameState,
  playerId: PlayerId,
  unit: DeployedUnit,
): void {
  if (state.winner !== null) return;
  const card = requireCardById(unit.instance.cardId);
  if (
    (card.category !== 'Special Unit' && card.category !== 'Evolved Unit') ||
    card.subtype !== 'On Reveal'
  ) {
    return;
  }
  triggerBlockUnitEffect(state, playerId, card, 'ON_REVEAL', initiateDiscardPrompt);
}

/**
 * Drains queued `On Fallen` triggers in FIFO order until empty or a player prompt is needed.
 */
export function drainPendingTriggers(state: GameState): void {
  while (
    state.winner === null &&
    state.pendingPrompt === null &&
    state.pendingTriggers.length > 0
  ) {
    const trigger = state.pendingTriggers.shift()!;
    const card = requireCardById(trigger.cardId);
    const paused = triggerBlockUnitEffect(
      state,
      trigger.playerId,
      card,
      'ON_FALLEN',
      initiateDiscardPrompt,
    );
    if (paused) return;
  }
}

/**
 * Sends a Clash link's card from its temporary Strategy slot (if any) to its owner's Fallen Zone.
 */
export function discardClashLinkCard(state: GameState, link: ClashLink): void {
  if (link.strategySlot !== null) {
    const slotCard = state.players[link.controller].strategyZones[link.strategySlot];
    if (slotCard && slotCard.instance.instanceId === link.instance.instanceId) {
      state.players[link.controller].strategyZones[link.strategySlot] = null;
    }
  }
  const ownerFallen = state.players[link.instance.owner].fallenZone;
  if (!ownerFallen.some((c) => c.instanceId === link.instance.instanceId)) {
    ownerFallen.push(link.instance);
  }
}

/**
 * Resolves a single non-canceled link from the Clash stack (LIFO) using `effects.json`.
 */
export function resolveClashLinkEffect(state: GameState, link: ClashLink): void {
  resolveBlockClashLink(state, link, initiateDiscardPrompt, discardClashLinkCard);
}

/**
 * Activates a face-up unit's `Active (Once per turn)` effect during Action Phase.
 */
export function executeActiveUnitEffect(
  state: GameState,
  playerId: PlayerId,
  slot: ZoneSlotIndex,
  targetPlayer?: PlayerId,
  targetSlot?: ZoneSlotIndex,
  sacrificeSlots?: ZoneSlotIndex[],
): void {
  executeBlockActiveUnitEffect(
    state,
    playerId,
    slot,
    targetPlayer,
    targetSlot,
    initiateDiscardPrompt,
    sacrificeSlots,
  );
}

function resumeRemainingSteps(
  state: GameState,
  playerId: PlayerId,
  sourceCardName: string | undefined,
  reason: string,
  remainingSteps: EffectStep[] | undefined,
): void {
  if (!remainingSteps || remainingSteps.length === 0 || state.winner !== null) return;
  executeBlockSteps(state, remainingSteps, {
    controller: playerId,
    sourceCardName: sourceCardName ?? reason,
    sourceEffectId: reason,
    initiateDiscard: initiateDiscardPrompt,
  });
}

/**
 * Resolves a player response to `state.pendingPrompt` (non-Clash prompts).
 */
export function applyPromptResolution(
  state: GameState,
  playerId: PlayerId,
  selectedInstanceIds?: string[],
  selectedSlot?: ZoneSlotIndex,
  choiceIndex?: 0 | 1,
): 'END_PHASE_HAND_LIMIT' | 'OTHER' {
  const prompt = state.pendingPrompt;
  if (!prompt) {
    throw new EngineError('NO_PROMPT', 'There is no pending prompt to resolve.');
  }
  if (prompt.type === 'CLASH_RESPONSE') {
    throw new EngineError(
      'WRONG_ACTION',
      'Use ACTIVATE_TRAP or PASS_CLASH to respond to a Clash window.',
    );
  }
  if (prompt.playerId !== playerId) {
    throw new EngineError(
      'WRONG_PLAYER',
      `Waiting for Player ${prompt.playerId} to resolve prompt.`,
    );
  }

  if (prompt.type === 'SELECT_ENEMY_UNIT') {
    if (
      selectedSlot === undefined ||
      !prompt.eligibleSlots.includes(selectedSlot)
    ) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Selected enemy unit slot is not an eligible target.',
      );
    }
    const opp = opponentOf(playerId);
    const enemy = state.players[opp].deploymentZones[selectedSlot]!;
    const enemyCard = requireCardById(enemy.instance.cardId);
    const sourceLabel = prompt.sourceCardName ?? 'Unit effect';
    const actionKind = prompt.actionKind ?? 'SWITCH_STANCE';
    const remainingSteps = prompt.remainingSteps;
    const reason = prompt.reason;

    state.pendingPrompt = null;

    if (actionKind === 'DESTROY_UNIT') {
      if (!tryConsumeDestructionProtection(state, opp, selectedSlot, 'EFFECT')) {
        sendDeployedUnitToFallen(state, opp, selectedSlot, sourceLabel);
        pushEvent(
          state,
          'EFFECT_RESOLVED',
          `${sourceLabel} destroyed enemy ${enemyCard.name}.`,
          playerId,
        );
      }
    } else if (actionKind === 'DESTROY_TO_VOID') {
      if (!tryConsumeDestructionProtection(state, opp, selectedSlot, 'EFFECT')) {
        sendDeployedUnitToVoid(state, opp, selectedSlot, sourceLabel);
      }
    } else if (actionKind === 'DESTROY_AND_BURN_BOTH') {
      const stats = computeUnitStats(state, opp, enemy);
      if (!tryConsumeDestructionProtection(state, opp, selectedSlot, 'EFFECT')) {
        sendDeployedUnitToFallen(state, opp, selectedSlot, sourceLabel);
        applySimultaneousEffectDamage(state, stats.atk, stats.atk, sourceLabel);
      }
    } else if (actionKind === 'RETURN_TO_HAND') {
      returnDeployedUnitToHand(state, opp, selectedSlot, sourceLabel);
    } else if (actionKind === 'EXILE_TO_VOID') {
      sendDeployedUnitToVoid(state, opp, selectedSlot, sourceLabel);
    } else if (actionKind === 'FORCE_CONCEAL') {
      forceConcealDeployedUnit(state, opp, selectedSlot, sourceLabel);
    } else if (actionKind === 'TAKE_CONTROL') {
      const openSlot = findFirstOpenUnitSlot(state, playerId);
      if (openSlot !== null) {
        state.players[opp].deploymentZones[selectedSlot] = null;
        enemy.controlExpiresAtEndOfTurn =
          prompt.takeControlDuration === 'PERMANENT' ? null : state.turnNumber;
        state.players[playerId].deploymentZones[openSlot] = enemy;
        pushEvent(
          state,
          'CONTROL_TAKEN',
          `${sourceLabel} took control of enemy ${enemyCard.name} into Unit Zone ${openSlot + 1}.`,
          playerId,
          { cardId: enemyCard.id, slot: openSlot },
        );
      }
    } else if (actionKind === 'ABSORB_AS_RELIC') {
      const stratSlot = ([0, 1, 2] as const).find(
        (s) => state.players[playerId].strategyZones[s] === null,
      );
      const sourceUnit =
        prompt.sourceUnitSlot !== undefined
          ? state.players[playerId].deploymentZones[prompt.sourceUnitSlot]
          : null;
      if (stratSlot !== undefined && sourceUnit) {
        state.players[opp].deploymentZones[selectedSlot] = null;
        state.players[playerId].strategyZones[stratSlot] = {
          instance: enemy.instance,
          faceUp: true,
          setTurn: state.turnNumber,
          equippedToInstanceId: sourceUnit.instance.instanceId,
          absorbedUnitCardId: enemy.instance.cardId,
        };
        pushEvent(
          state,
          'UNIT_ABSORBED_AS_RELIC',
          `${sourceLabel} absorbed ${enemyCard.name} as an equipped Relic in Strategy Zone ${stratSlot + 1}!`,
          playerId,
          { cardId: enemyCard.id, strategySlot: stratSlot },
        );
      }
    } else if (actionKind === 'MODIFY_STATS') {
      enemy.tempModifiers.push({
        id: allocateId(state, 'mod'),
        sourceCardName: sourceLabel,
        atkDelta: prompt.atkDelta ?? 0,
        defDelta: prompt.defDelta ?? 0,
        expiresAtEndOfTurn: state.turnNumber,
      });
      pushEvent(
        state,
        'EFFECT_RESOLVED',
        `${sourceLabel} modified enemy ${enemyCard.name} until end of turn.`,
        playerId,
      );
    } else {
      const nextStance =
        prompt.toStance === 'TOGGLE'
          ? enemy.stance === 'ATTACK'
            ? 'DEFENSE'
            : 'ATTACK'
          : (prompt.toStance ?? 'DEFENSE');
      enemy.stance = nextStance;
      pushEvent(
        state,
        'EFFECT_RESOLVED',
        `${sourceLabel} switched enemy ${enemyCard.name} to ${enemy.stance === 'DEFENSE' ? 'Defense' : 'Attack'} Stance.`,
        playerId,
      );
    }

    resumeRemainingSteps(state, playerId, prompt.sourceCardName, reason, remainingSteps);
    return 'OTHER';
  }

  if (prompt.type === 'SELECT_ENEMY_SET_STRATEGY') {
    if (
      selectedSlot === undefined ||
      !prompt.eligibleSlots.includes(selectedSlot)
    ) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Selected enemy Strategy Zone slot is not an eligible set card.',
      );
    }
    const opp = opponentOf(playerId);
    const setCard = state.players[opp].strategyZones[selectedSlot]!;
    state.players[opp].strategyZones[selectedSlot] = null;
    const sourceLabel = prompt.sourceCardName ?? 'Tempest Herald';
    const actionKind = prompt.actionKind ?? 'RETURN_TO_HAND';
    const remainingSteps = prompt.remainingSteps;
    const reason = prompt.reason;

    state.pendingPrompt = null;

    if (actionKind === 'DESTROY_BACKROW') {
      state.players[setCard.instance.owner].fallenZone.push(setCard.instance);
      pushEvent(
        state,
        'EFFECT_RESOLVED',
        `${sourceLabel} destroyed a set card in ${state.players[opp].name}'s Strategy Zone.`,
        playerId,
      );
    } else {
      state.players[setCard.instance.owner].hand.push(setCard.instance);
      pushEvent(
        state,
        'EFFECT_RESOLVED',
        `${sourceLabel} returned a set card in ${state.players[opp].name}'s Strategy Zone to their hand.`,
        playerId,
      );
    }

    resumeRemainingSteps(state, playerId, prompt.sourceCardName, reason, remainingSteps);
    return 'OTHER';
  }

  if (prompt.type === 'SELECT_RESERVE_CARD') {
    if (!selectedInstanceIds || selectedInstanceIds.length !== 1) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Must select exactly 1 eligible card from Reserve Zone.',
      );
    }
    const chosenId = selectedInstanceIds[0];
    if (!prompt.eligibleInstanceIds.includes(chosenId)) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Selected card is not an eligible Reserve Zone target.',
      );
    }
    const player = state.players[playerId];
    const idx = player.reserveZone.findIndex((c) => c.instanceId === chosenId);
    if (idx === -1) {
      throw new EngineError('INVALID_SELECTION', 'Card not found in Reserve Zone.');
    }
    const [found] = player.reserveZone.splice(idx, 1);
    const foundCard = requireCardById(found.cardId);
    const sourceLabel = prompt.sourceCardName ?? 'Riptide Stalker';
    const remainingSteps = prompt.remainingSteps;
    const reason = prompt.reason;

    state.pendingPrompt = null;

    if (prompt.actionKind === 'RANK_UP_TO_FIELD') {
      const openSlot = findFirstOpenUnitSlot(state, playerId);
      if (openSlot !== null) {
        const deployed = {
          instance: found,
          stance: prompt.deployStance ?? ('ATTACK' as const),
          faceUp: true,
          enteredTurn: state.turnNumber,
          stanceChangedThisTurn: false,
          hasAttackedThisTurn: false,
          attacksDeclaredThisTurn: 0,
          protectionUsedThisTurn: false,
          tempModifiers: [],
        };
        player.deploymentZones[openSlot] = deployed;
        pushEvent(
          state,
          'UNIT_RANKED_UP',
          `${sourceLabel} Ranked Up ${foundCard.name} from Reserve Zone into Unit Zone ${openSlot + 1}!`,
          playerId,
          { cardId: found.cardId, slot: openSlot },
        );
        shuffleReserveZone(state, playerId);
        triggerOnDeploy(state, playerId, deployed);
      } else {
        player.reserveZone.push(found);
        shuffleReserveZone(state, playerId);
      }
    } else {
      player.hand.push(found);
      pushEvent(
        state,
        'EFFECT_RESOLVED',
        `${sourceLabel} added ${foundCard.name} from Reserve Zone to ${player.name}'s hand.`,
        playerId,
      );
      shuffleReserveZone(state, playerId);
    }
    resumeRemainingSteps(state, playerId, prompt.sourceCardName, reason, remainingSteps);
    return 'OTHER';
  }

  if (prompt.type === 'SELECT_FALLEN_CARD') {
    const requiredCount = Math.min(
      prompt.count ?? 1,
      prompt.eligibleInstanceIds.length,
    );
    if (!selectedInstanceIds || selectedInstanceIds.length !== requiredCount) {
      throw new EngineError(
        'INVALID_SELECTION',
        `Must select exactly ${requiredCount} eligible card(s) from the Discard Zone.`,
      );
    }
    const uniqueSel = new Set(selectedInstanceIds);
    if (uniqueSel.size !== requiredCount) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Duplicate Discard Zone selections are not allowed.',
      );
    }
    for (const chosenId of selectedInstanceIds) {
      if (!prompt.eligibleInstanceIds.includes(chosenId)) {
        throw new EngineError(
          'INVALID_SELECTION',
          'Selected card is not an eligible Discard Zone target.',
        );
      }
    }

    const targetPlayer = state.players[prompt.targetPlayerId];
    const sourceLabel = prompt.sourceCardName ?? 'Effect';
    const remainingSteps = prompt.remainingSteps;
    const reason = prompt.reason;
    const drawAfterCount = prompt.drawAfterCount ?? 0;

    state.pendingPrompt = null;

    for (const chosenId of selectedInstanceIds) {
      const idx = targetPlayer.fallenZone.findIndex((c) => c.instanceId === chosenId);
      if (idx === -1) continue;
      const [chosen] = targetPlayer.fallenZone.splice(idx, 1);
      const chosenCard = requireCardById(chosen.cardId);

      if (prompt.actionKind === 'EXILE_TO_VOID') {
        state.players[chosen.owner].voidZone.push(chosen);
        pushEvent(
          state,
          'CARD_EXILED',
          `${sourceLabel} exiled ${chosenCard.name} from ${targetPlayer.name}'s Discard Zone to the Void Zone.`,
          playerId,
          { cardId: chosen.cardId, instanceId: chosen.instanceId },
        );
      } else if (prompt.actionKind === 'RANK_UP_TO_FIELD') {
        const openSlot = findFirstOpenUnitSlot(state, playerId);
        if (openSlot !== null) {
          const deployed = {
            instance: chosen,
            stance: prompt.deployStance ?? ('ATTACK' as const),
            faceUp: true,
            enteredTurn: state.turnNumber,
            stanceChangedThisTurn: false,
            hasAttackedThisTurn: false,
            attacksDeclaredThisTurn: 0,
            protectionUsedThisTurn: false,
            tempModifiers: [],
          };
          state.players[playerId].deploymentZones[openSlot] = deployed;
          pushEvent(
            state,
            'UNIT_RANKED_UP',
            `${sourceLabel} Ranked Up ${chosenCard.name} from Discard Zone into Unit Zone ${openSlot + 1}!`,
            playerId,
            { cardId: chosen.cardId, slot: openSlot },
          );
          triggerOnDeploy(state, playerId, deployed);
        } else {
          targetPlayer.fallenZone.push(chosen);
        }
      } else if (prompt.actionKind === 'SHUFFLE_TO_RESERVE') {
        state.players[chosen.owner].reserveZone.push(chosen);
        pushEvent(
          state,
          'CARD_RETURNED_TO_RESERVE',
          `${sourceLabel} shuffled ${chosenCard.name} from Discard Zone into Reserve Zone.`,
          playerId,
          { cardId: chosen.cardId, instanceId: chosen.instanceId },
        );
      } else {
        state.players[chosen.owner].hand.push(chosen);
        pushEvent(
          state,
          'EFFECT_RESOLVED',
          `${sourceLabel} recovered ${chosenCard.name} from ${targetPlayer.name}'s Discard Zone to hand.`,
          playerId,
          { cardId: chosen.cardId, instanceId: chosen.instanceId },
        );
      }
    }

    if (prompt.actionKind === 'SHUFFLE_TO_RESERVE') {
      shuffleReserveZone(state, prompt.targetPlayerId);
      for (let d = 0; d < drawAfterCount; d += 1) {
        drawOneCard(state, playerId, sourceLabel);
        if (state.winner !== null) break;
      }
    }

    resumeRemainingSteps(state, playerId, prompt.sourceCardName, reason, remainingSteps);
    return 'OTHER';
  }

  if (prompt.type === 'SELECT_HAND_CARD') {
    if (!selectedInstanceIds || selectedInstanceIds.length !== 1) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Must select exactly 1 eligible card from hand.',
      );
    }
    const chosenId = selectedInstanceIds[0];
    if (!prompt.eligibleInstanceIds.includes(chosenId)) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Selected hand card is not eligible.',
      );
    }
    const player = state.players[playerId];
    const idx = player.hand.findIndex((c) => c.instanceId === chosenId);
    if (idx === -1) {
      throw new EngineError('INVALID_SELECTION', 'Card not found in hand.');
    }
    const openSlot = findFirstOpenUnitSlot(state, playerId);
    const remainingSteps = prompt.remainingSteps;
    const reason = prompt.reason;
    const sourceLabel = prompt.sourceCardName ?? 'Effect';
    state.pendingPrompt = null;

    if (openSlot !== null) {
      const [chosen] = player.hand.splice(idx, 1);
      const chosenCard = requireCardById(chosen.cardId);
      const deployed = {
        instance: chosen,
        stance: prompt.deployStance ?? ('ATTACK' as const),
        faceUp: true,
        enteredTurn: state.turnNumber,
        stanceChangedThisTurn: false,
        hasAttackedThisTurn: false,
        attacksDeclaredThisTurn: 0,
        protectionUsedThisTurn: false,
        tempModifiers: [],
      };
      player.deploymentZones[openSlot] = deployed;
      pushEvent(
        state,
        'UNIT_RANKED_UP',
        `${sourceLabel} Ranked Up ${chosenCard.name} from hand into Unit Zone ${openSlot + 1}!`,
        playerId,
        { cardId: chosen.cardId, slot: openSlot },
      );
      triggerOnDeploy(state, playerId, deployed);
    }
    resumeRemainingSteps(state, playerId, sourceLabel, reason, remainingSteps);
    return 'OTHER';
  }

  if (prompt.type === 'SELECT_MODAL_CHOICE') {
    if (choiceIndex !== 0 && choiceIndex !== 1) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Must choose option 0 or option 1.',
      );
    }
    const chosenOption = prompt.options[choiceIndex];
    const remainingSteps = prompt.remainingSteps;
    const reason = prompt.reason;
    const sourceLabel = prompt.sourceCardName ?? 'Modal Effect';
    state.pendingPrompt = null;

    pushEvent(
      state,
      'MODAL_OPTION_CHOSEN',
      `${state.players[playerId].name} chose "${chosenOption.label}" for ${sourceLabel}.`,
      playerId,
      { choiceIndex, label: chosenOption.label },
    );

    const stepsToRun: EffectStep[] = [
      chosenOption.step,
      ...(remainingSteps ?? []),
    ];
    executeBlockSteps(state, stepsToRun, {
      controller: playerId,
      sourceCardName: sourceLabel,
      sourceEffectId: reason,
      initiateDiscard: initiateDiscardPrompt,
    });
    return 'OTHER';
  }

  if (prompt.type === 'SELECT_DISCARD') {
    if (!selectedInstanceIds || selectedInstanceIds.length !== prompt.count) {
      throw new EngineError(
        'INVALID_SELECTION',
        `Must select exactly ${prompt.count} card(s) from hand to discard.`,
      );
    }
    const uniqueIds = new Set(selectedInstanceIds);
    if (uniqueIds.size !== prompt.count) {
      throw new EngineError(
        'INVALID_SELECTION',
        'Duplicate card selections are not allowed.',
      );
    }
    const actor = state.players[playerId];
    const targetPlayer = state.players[prompt.targetPlayerId];
    for (const id of selectedInstanceIds) {
      if (!targetPlayer.hand.some((c) => c.instanceId === id)) {
        throw new EngineError(
          'INVALID_SELECTION',
          `Card ${id} is not in ${targetPlayer.name}'s hand.`,
        );
      }
    }
    const blindReveal =
      prompt.target === 'opponent' && !prompt.revealHandBeforePick;

    for (const id of selectedInstanceIds) {
      const idx = targetPlayer.hand.findIndex((c) => c.instanceId === id);
      const [discarded] = targetPlayer.hand.splice(idx, 1);
      state.players[discarded.owner].fallenZone.push(discarded);
      const discardedCard = requireCardById(discarded.cardId);

      const message =
        prompt.target === 'self'
          ? `${targetPlayer.name} discarded ${discardedCard.name} to the Discard Zone.`
          : blindReveal
            ? `${actor.name} blindly selected and revealed ${discardedCard.name} from ${targetPlayer.name}'s hand, sending it to the Discard Zone.`
            : `${actor.name} selected ${discardedCard.name} from ${targetPlayer.name}'s revealed hand, sending it to the Discard Zone.`;

      pushEvent(state, 'CARD_DISCARDED', message, playerId, {
        target: prompt.target,
        targetPlayerId: prompt.targetPlayerId,
        revealHandBeforePick: prompt.revealHandBeforePick,
        blindReveal,
        cardId: discarded.cardId,
        cardName: discardedCard.name,
        instanceId: discarded.instanceId,
        sourceCardName: prompt.sourceCardName,
      });
    }
    const reason = prompt.reason;
    const remainingSteps = prompt.remainingSteps;
    const sourceCardName = prompt.sourceCardName;
    state.pendingPrompt = null;

    resumeRemainingSteps(state, playerId, sourceCardName, reason, remainingSteps);

    return reason === 'END_PHASE_HAND_LIMIT' ? 'END_PHASE_HAND_LIMIT' : 'OTHER';
  }

  throw new EngineError('UNHANDLED_PROMPT', 'Unhandled pending prompt type.');
}

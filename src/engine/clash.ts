import { requireCardById } from '../data';
import { isStrategyTypeDisabled } from './auraRules';
import {
  isBlockTrapEligible,
  prepareTrapActivation,
} from './effectInterpreter';
import {
  discardClashLinkCard,
  drainPendingTriggers,
  resolveClashLinkEffect,
} from './effects';
import {
  allocateId,
  opponentOf,
  pushEvent,
} from './helpers';
import type {
  ClashLink,
  ClashTrigger,
  GameState,
  PlayerId,
  ZoneSlotIndex,
} from './types';
import { EngineError } from './types';

/**
 * Returns all Strategy Zone slots containing a live, eligible face-down Trap
 * that `playerId` may activate in the current Clash window.
 *
 * Enforces:
 * - Same-turn Trap lock (`setTurn < state.turnNumber`)
 * - Counter Trap hierarchy (only Counter Traps may respond to Counter Traps)
 * - Live condition & cost checks (e.g. Aegis Rebuttal requires HP > 500 and opponent Spell/Trap/Field on top)
 */
export function getEligibleTrapSlots(
  state: GameState,
  playerId: PlayerId,
): ZoneSlotIndex[] {
  if (!state.clash || state.winner !== null) return [];
  // ER-37: Suppress Trap-response prompts cleanly when Traps are disabled for this Player
  if (isStrategyTypeDisabled(state, playerId, 'TRAP')) return [];

  const player = state.players[playerId];
  const stack = state.clash.stack;
  const topLink = stack.length > 0 ? stack[stack.length - 1] : null;
  const requiresCounter = topLink !== null && topLink.speed === 'COUNTER';

  const eligible: ZoneSlotIndex[] = [];

  for (const slot of [0, 1, 2] as const) {
    const strat = player.strategyZones[slot];
    if (!strat || strat.faceUp) continue;

    // Trap same-turn lock: cannot activate on the turn it was Set
    if (strat.setTurn >= state.turnNumber) continue;

    const card = requireCardById(strat.instance.cardId);
    if (card.category !== 'Trap Card') continue;

    // Counter Trap hierarchy: only a Counter Trap can respond to another Counter Trap
    if (requiresCounter && card.subtype !== 'Counter') continue;

    if (isBlockTrapEligible(state, playerId, card)) {
      eligible.push(slot);
    }
  }

  return eligible;
}

/**
 * Opens a Clash window and prompts the first player with an eligible Trap.
 * If neither player has a live, eligible face-down Trap, resolves immediately
 * without pausing (per UX rules).
 *
 * Returns `true` if the Clash finished resolving synchronously, `false` if paused for a prompt.
 */
export function openClash(
  state: GameState,
  trigger: ClashTrigger,
  initialLink: ClashLink | null,
  firstResponder: PlayerId,
): boolean {
  state.clash = {
    trigger,
    stack: initialLink ? [initialLink] : [],
    priorityPlayer: firstResponder,
    consecutivePasses: 0,
  };

  return advanceClashPriority(state, firstResponder);
}

/**
 * Checks whether `nextPlayer` has any eligible Traps. If yes, pauses with a CLASH_RESPONSE prompt.
 * If not, automatically passes for them and checks the other player; if neither can respond, resolves LIFO!
 */
export function advanceClashPriority(
  state: GameState,
  candidatePlayer: PlayerId,
): boolean {
  if (!state.clash) return true;

  let current = candidatePlayer;
  while (state.clash.consecutivePasses < 2) {
    const eligible = getEligibleTrapSlots(state, current);
    if (eligible.length > 0) {
      state.clash.priorityPlayer = current;
      state.pendingPrompt = {
        type: 'CLASH_RESPONSE',
        playerId: current,
        eligibleStrategySlots: eligible,
      };
      return false;
    }
    state.clash.consecutivePasses += 1;
    current = opponentOf(current);
  }

  resolveClashStack(state);
  return true;
}

/**
 * Adds a player's eligible face-down Trap to the top of the Clash stack and passes priority to opponent.
 * Returns `true` if the Clash resolved synchronously afterwards, `false` if paused for opponent response.
 */
export function activateTrapInClash(
  state: GameState,
  playerId: PlayerId,
  strategySlot: ZoneSlotIndex,
): boolean {
  if (!state.clash || state.pendingPrompt?.type !== 'CLASH_RESPONSE') {
    throw new EngineError('NO_CLASH_WINDOW', 'No active Clash window for Traps.');
  }
  if (state.pendingPrompt.playerId !== playerId) {
    throw new EngineError(
      'WRONG_PLAYER',
      `Waiting for Player ${state.pendingPrompt.playerId} to respond.`,
    );
  }
  const eligible = getEligibleTrapSlots(state, playerId);
  if (!eligible.includes(strategySlot)) {
    throw new EngineError(
      'TRAP_NOT_ELIGIBLE',
      'That Trap card is not eligible to activate in this Clash window.',
    );
  }

  const strat = state.players[playerId].strategyZones[strategySlot]!;
  const card = requireCardById(strat.instance.cardId);
  if (card.category !== 'Trap Card') {
    throw new EngineError('NOT_A_TRAP', 'Selected Strategy card is not a Trap.');
  }

  // Flip Trap face-up
  strat.faceUp = true;

  // Pay activation cost immediately (not refunded even if negated!)
  const { cancelsLinkId } = prepareTrapActivation(state, playerId, card);

  const link: ClashLink = {
    id: allocateId(state, 'clash'),
    controller: playerId,
    instance: strat.instance,
    speed: card.subtype === 'Counter' ? 'COUNTER' : 'NORMAL',
    strategySlot,
    payload: {},
    cancelsLinkId,
    canceled: false,
  };

  state.clash.stack.push(link);
  state.clash.consecutivePasses = 0;
  state.pendingPrompt = null;

  pushEvent(
    state,
    'TRAP_ACTIVATED',
    `${state.players[playerId].name} activated ${card.name} (Clash Link ${state.clash.stack.length}).`,
    playerId,
    {
      cardId: card.id,
      subtype: card.subtype,
      linkIndex: state.clash.stack.length,
      cancelsLinkId,
    },
  );

  return advanceClashPriority(state, opponentOf(playerId));
}

/**
 * Current priority player passes on activating a Trap.
 * Returns `true` if the Clash resolved synchronously, `false` if waiting on the other player.
 */
export function passClashPriority(
  state: GameState,
  playerId: PlayerId,
): boolean {
  if (!state.clash || state.pendingPrompt?.type !== 'CLASH_RESPONSE') {
    throw new EngineError('NO_CLASH_WINDOW', 'No active Clash window to pass.');
  }
  if (state.pendingPrompt.playerId !== playerId) {
    throw new EngineError(
      'WRONG_PLAYER',
      `Waiting for Player ${state.pendingPrompt.playerId} to respond.`,
    );
  }

  state.pendingPrompt = null;
  state.clash.consecutivePasses += 1;
  pushEvent(
    state,
    'CLASH_PASS',
    `${state.players[playerId].name} passed priority in Clash.`,
    playerId,
  );

  return advanceClashPriority(state, opponentOf(playerId));
}

/**
 * Unwinds the Clash stack in strict Last-In, First-Out (LIFO) order.
 */
export function resolveClashStack(state: GameState): void {
  if (!state.clash) return;
  state.clash.priorityPlayer = null;
  state.pendingPrompt = null;

  const stack = state.clash.stack;
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const link = stack[i];
    if (link.canceled) {
      discardClashLinkCard(state, link);
      continue;
    }
    if (state.winner !== null) {
      discardClashLinkCard(state, link);
      continue;
    }
    resolveClashLinkEffect(state, link);
  }

  state.clash = null;

  // If we are NOT inside an ongoing combat (e.g. Action Phase spell destroyed Ember Imp / Riptide Stalker),
  // drain any queued On Fallen triggers right away.
  if (state.combat === null) {
    drainPendingTriggers(state);
  }
}

import {
  createGame,
  dispatch,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '..';
import { requireCardById } from '../../data';

/**
 * Helper to create a deterministic sandbox game where we can place specific cards
 * in hands, fields, or decks cleanly for targeted rule tests.
 */
export function createTestGame(seed = 42): GameState {
  return createGame({
    player0Name: 'Citadel Commander',
    player1Name: 'Ember Commander',
    player0Deck: 'citadel-and-tide',
    player1Deck: 'ember-and-gale',
    seed,
    shuffle: false,
  });
}

let testCardSeq = 1000;

export function makeCardInstance(cardId: string, owner: PlayerId) {
  const card = requireCardById(cardId);
  testCardSeq += 1;
  return {
    instanceId: `test-${owner}-${testCardSeq}`,
    cardId: card.id,
    owner,
  };
}

export function addCardToHand(
  state: GameState,
  playerId: PlayerId,
  cardId: string,
): { state: GameState; instanceId: string } {
  const next = structuredClone(state);
  const inst = makeCardInstance(cardId, playerId);
  next.players[playerId].hand.push(inst);
  return { state: next, instanceId: inst.instanceId };
}

export function placeUnitOnField(
  state: GameState,
  playerId: PlayerId,
  slot: ZoneSlotIndex,
  cardId: string,
  options: {
    stance?: 'ATTACK' | 'DEFENSE';
    faceUp?: boolean;
    enteredTurn?: number;
  } = {},
): { state: GameState; instanceId: string } {
  const next = structuredClone(state);
  const inst = makeCardInstance(cardId, playerId);
  next.players[playerId].deploymentZones[slot] = {
    instance: inst,
    stance: options.stance ?? 'ATTACK',
    faceUp: options.faceUp ?? true,
    enteredTurn: options.enteredTurn ?? 0,
    stanceChangedThisTurn: false,
    hasAttackedThisTurn: false,
    tempModifiers: [],
  };
  return { state: next, instanceId: inst.instanceId };
}

export function placeSetTrap(
  state: GameState,
  playerId: PlayerId,
  slot: ZoneSlotIndex,
  cardId: string,
  setTurn = 0,
): { state: GameState; instanceId: string } {
  const next = structuredClone(state);
  const inst = makeCardInstance(cardId, playerId);
  next.players[playerId].strategyZones[slot] = {
    instance: inst,
    faceUp: false,
    setTurn,
    equippedToInstanceId: null,
  };
  return { state: next, instanceId: inst.instanceId };
}

export function advanceToTurn2Action(state: GameState): GameState {
  let s = dispatch(state, { type: 'END_TURN', playerId: 0 });
  s = dispatch(s, { type: 'DRAW_CARD', playerId: 1 });
  return s;
}

export function advanceToTurn3Action(state: GameState): GameState {
  let s = advanceToTurn2Action(state);
  s = dispatch(s, { type: 'END_TURN', playerId: 1 });
  s = dispatch(s, { type: 'DRAW_CARD', playerId: 0 });
  return s;
}

import { requireCardById } from '../data';
import { shuffleDeterministic } from './deck';
import type {
  CardInstance,
  DeployedUnit,
  GameState,
  PlayerId,
  ZoneSlotIndex,
} from './types';

export function opponentOf(playerId: PlayerId): PlayerId {
  return playerId === 0 ? 1 : 0;
}

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function allocateId(state: GameState, prefix: string): string {
  const id = `${prefix}-${state.nextEntityId}`;
  state.nextEntityId += 1;
  return id;
}

export function pushEvent(
  state: GameState,
  type: string,
  message: string,
  actor?: PlayerId,
  details?: Record<string, unknown>,
): void {
  state.log.push({
    turn: state.turnNumber,
    phase: state.phase,
    type,
    message,
    actor,
    details,
  });
}

export function hasUsedEffectThisTurn(
  state: GameState,
  playerId: PlayerId,
  cardName: string,
): boolean {
  return state.usedEffectNamesThisTurn[playerId].includes(cardName);
}

export function markEffectUsedThisTurn(
  state: GameState,
  playerId: PlayerId,
  cardName: string,
): void {
  if (!state.usedEffectNamesThisTurn[playerId].includes(cardName)) {
    state.usedEffectNamesThisTurn[playerId].push(cardName);
  }
}

export function checkHpWinCondition(state: GameState): boolean {
  if (state.winner !== null) return true;
  const p0Dead = state.players[0].hp <= 0;
  const p1Dead = state.players[1].hp <= 0;
  if (p0Dead && p1Dead) {
    state.winner = 'DRAW';
    state.winReason = 'HP_ZERO';
    pushEvent(state, 'GAME_OVER', 'Both Commanders reached 0 HP. Match is a draw.');
    return true;
  }
  if (p0Dead) {
    state.winner = 1;
    state.winReason = 'HP_ZERO';
    pushEvent(
      state,
      'GAME_OVER',
      `${state.players[1].name} wins! ${state.players[0].name} reached 0 HP.`,
      1,
    );
    return true;
  }
  if (p1Dead) {
    state.winner = 0;
    state.winReason = 'HP_ZERO';
    pushEvent(
      state,
      'GAME_OVER',
      `${state.players[0].name} wins! ${state.players[1].name} reached 0 HP.`,
      0,
    );
    return true;
  }
  return false;
}

export function applyDamage(
  state: GameState,
  targetPlayer: PlayerId,
  amount: number,
  damageType: 'COMBAT' | 'EFFECT',
  sourceLabel: string,
): void {
  if (amount <= 0 || state.winner !== null) return;
  const target = state.players[targetPlayer];
  target.hp = Math.max(0, target.hp - amount);
  pushEvent(
    state,
    damageType === 'COMBAT' ? 'COMBAT_DAMAGE' : 'EFFECT_DAMAGE',
    `${target.name} takes ${amount} ${damageType === 'COMBAT' ? 'Combat' : 'Effect'} Damage from ${sourceLabel} (HP: ${target.hp}).`,
    targetPlayer,
    { amount, damageType, sourceLabel, remainingHp: target.hp },
  );
  checkHpWinCondition(state);
}

/**
 * ER-60: Deals Effect Damage to both Players simultaneously before checking win condition,
 * so both Players hitting 0 HP resolves cleanly as a `'DRAW'`.
 */
export function applySimultaneousEffectDamage(
  state: GameState,
  amountP0: number,
  amountP1: number,
  sourceLabel: string,
): void {
  if (state.winner !== null) return;
  if (amountP0 > 0) {
    const p0 = state.players[0];
    p0.hp = Math.max(0, p0.hp - amountP0);
    pushEvent(
      state,
      'EFFECT_DAMAGE',
      `${p0.name} takes ${amountP0} Effect Damage from ${sourceLabel} (HP: ${p0.hp}).`,
      0,
      { amount: amountP0, damageType: 'EFFECT', sourceLabel, remainingHp: p0.hp },
    );
  }
  if (amountP1 > 0) {
    const p1 = state.players[1];
    p1.hp = Math.max(0, p1.hp - amountP1);
    pushEvent(
      state,
      'EFFECT_DAMAGE',
      `${p1.name} takes ${amountP1} Effect Damage from ${sourceLabel} (HP: ${p1.hp}).`,
      1,
      { amount: amountP1, damageType: 'EFFECT', sourceLabel, remainingHp: p1.hp },
    );
  }
  checkHpWinCondition(state);
}

export function payHpCost(
  state: GameState,
  playerId: PlayerId,
  amount: number,
  sourceLabel: string,
): void {
  const player = state.players[playerId];
  player.hp = Math.max(0, player.hp - amount);
  pushEvent(
    state,
    'PAY_HP_COST',
    `${player.name} pays ${amount} HP for ${sourceLabel} (HP: ${player.hp}).`,
    playerId,
    { amount, sourceLabel, remainingHp: player.hp },
  );
  checkHpWinCondition(state);
}

export function applyHeal(
  state: GameState,
  targetPlayer: PlayerId,
  amount: number,
  sourceLabel: string,
): void {
  if (amount <= 0 || state.winner !== null) return;
  const target = state.players[targetPlayer];
  target.hp += amount;
  pushEvent(
    state,
    'HEAL_HP',
    `${target.name} gained ${amount} HP from ${sourceLabel} (HP: ${target.hp}).`,
    targetPlayer,
    { amount, sourceLabel, remainingHp: target.hp },
  );
}

/**
 * Draws 1 card from `playerId`'s Reserve Zone.
 * If Reserve Zone is empty, `playerId` immediately loses via DECK_OUT.
 */
export function drawOneCard(
  state: GameState,
  playerId: PlayerId,
  reason: string,
): CardInstance | null {
  if (state.winner !== null) return null;
  const player = state.players[playerId];
  if (player.reserveZone.length === 0) {
    const winner = opponentOf(playerId);
    state.winner = winner;
    state.winReason = 'DECK_OUT';
    pushEvent(
      state,
      'GAME_OVER',
      `${player.name} attempted to draw from an empty Reserve Zone (${reason}) and loses by Deck-Out!`,
      winner,
      { loser: playerId, reason },
    );
    return null;
  }
  const drawn = player.reserveZone.shift()!;
  player.hand.push(drawn);
  const card = requireCardById(drawn.cardId);
  pushEvent(
    state,
    'DRAW_CARD',
    `${player.name} drew ${card.name} (${reason}).`,
    playerId,
    { instanceId: drawn.instanceId, cardId: drawn.cardId },
  );
  return drawn;
}

export function shuffleReserveZone(state: GameState, playerId: PlayerId): void {
  const player = state.players[playerId];
  const { items, seed } = shuffleDeterministic(player.reserveZone, state.rngState);
  player.reserveZone = items;
  state.rngState = seed;
  pushEvent(state, 'SHUFFLE_DECK', `${player.name} shuffled their Reserve Zone.`, playerId);
}

/**
 * Sends all Relics equipped to `unitInstanceId` to their owners' Fallen Zones.
 */
export function cleanupRelicsForUnit(
  state: GameState,
  unitInstanceId: string,
): void {
  for (const p of state.players) {
    for (let slot = 0; slot < 3; slot += 1) {
      const strat = p.strategyZones[slot];
      if (strat && strat.equippedToInstanceId === unitInstanceId) {
        p.strategyZones[slot] = null;
        state.players[strat.instance.owner].fallenZone.push(strat.instance);
        const relicCard = requireCardById(strat.instance.cardId);
        pushEvent(
          state,
          'RELIC_SENT_TO_FALLEN',
          `${relicCard.name} was sent to the Discard Zone because its equipped unit left the field.`,
          strat.instance.owner,
          { cardId: strat.instance.cardId, instanceId: strat.instance.instanceId },
        );
      }
    }
  }
}

/**
 * Removes a unit from `controller`'s Deployment Zone slot, sends it to its owner's Fallen Zone,
 * cleans up any attached Relics, and queues `On Fallen` if applicable.
 */
export function sendDeployedUnitToFallen(
  state: GameState,
  controller: PlayerId,
  slot: ZoneSlotIndex,
  cause: string,
): DeployedUnit | null {
  const unit = state.players[controller].deploymentZones[slot];
  if (!unit) return null;

  state.players[controller].deploymentZones[slot] = null;
  state.players[unit.instance.owner].fallenZone.push(unit.instance);

  const card = requireCardById(unit.instance.cardId);
  pushEvent(
    state,
    'UNIT_TO_FALLEN',
    `${card.name} was sent to ${state.players[unit.instance.owner].name}'s Discard Zone (${cause}).`,
    controller,
    { cardId: unit.instance.cardId, instanceId: unit.instance.instanceId, cause },
  );

  cleanupRelicsForUnit(state, unit.instance.instanceId);

  if (
    (card.category === 'Special Unit' || card.category === 'Evolved Unit') &&
    card.subtype === 'On Fallen' &&
    card.effectId !== null
  ) {
    state.pendingTriggers.push({
      kind: 'ON_FALLEN',
      playerId: unit.instance.owner,
      cardId: card.id,
      cardName: card.name,
    });
  }

  return unit;
}

/**
 * Exiles a deployed unit from `controller`'s Deployment Zone to its owner's Void Zone.
 * Cleans up equipped Relics; does NOT trigger `On Fallen`.
 */
export function sendDeployedUnitToVoid(
  state: GameState,
  controller: PlayerId,
  slot: ZoneSlotIndex,
  cause: string,
): DeployedUnit | null {
  const unit = state.players[controller].deploymentZones[slot];
  if (!unit) return null;

  state.players[controller].deploymentZones[slot] = null;
  state.players[unit.instance.owner].voidZone.push(unit.instance);

  const card = requireCardById(unit.instance.cardId);
  pushEvent(
    state,
    'UNIT_EXILED',
    `${card.name} was exiled to ${state.players[unit.instance.owner].name}'s Void Zone (${cause}).`,
    controller,
    { cardId: unit.instance.cardId, instanceId: unit.instance.instanceId, cause },
  );

  cleanupRelicsForUnit(state, unit.instance.instanceId);
  return unit;
}

/**
 * Returns a unit stolen via `RELIC_STEAL` (ER-24) back to its original owner's Unit Zone
 * (or sends it to its owner's Discard Zone if their Unit Zones are full).
 */
export function returnUnitStolenByRelic(
  state: GameState,
  relicInstanceId: string,
): void {
  for (const controller of [0, 1] as const) {
    for (const slot of [0, 1, 2] as const) {
      const unit = state.players[controller].deploymentZones[slot];
      if (!unit || unit.stolenByRelicInstanceId !== relicInstanceId) continue;

      unit.stolenByRelicInstanceId = null;
      const origOwner = unit.instance.owner;
      if (origOwner === controller) return;

      state.players[controller].deploymentZones[slot] = null;
      const openSlot = ([0, 1, 2] as const).find(
        (s) => state.players[origOwner].deploymentZones[s] === null,
      );
      const card = requireCardById(unit.instance.cardId);
      if (openSlot !== undefined) {
        state.players[origOwner].deploymentZones[openSlot] = unit;
        pushEvent(
          state,
          'CONTROL_RETURNED',
          `${card.name} returned to ${state.players[origOwner].name}'s Unit Zone because its Relic left the field.`,
          origOwner,
          { cardId: card.id, slot: openSlot },
        );
      } else {
        state.players[origOwner].fallenZone.push(unit.instance);
        cleanupRelicsForUnit(state, unit.instance.instanceId);
        pushEvent(
          state,
          'UNIT_TO_FALLEN',
          `${card.name} was sent to ${state.players[origOwner].name}'s Discard Zone (no open Unit Zone on control return).`,
          origOwner,
          { cardId: card.id },
        );
      }
      return;
    }
  }
}

/**
 * Forces a face-up deployed unit into Concealed Defense Stance (ER-50 / ER-58).
 * Breaks Relic tethers and does NOT mark `stanceChangedThisTurn`, so its controller
 * may manually flip it face-up next turn (re-enabling `On Reveal`).
 */
export function forceConcealDeployedUnit(
  state: GameState,
  controller: PlayerId,
  slot: ZoneSlotIndex,
  cause: string,
): DeployedUnit | null {
  const unit = state.players[controller].deploymentZones[slot];
  if (!unit || !unit.faceUp) return null;

  const card = requireCardById(unit.instance.cardId);
  unit.faceUp = false;
  unit.stance = 'DEFENSE';
  unit.tempModifiers = [];
  cleanupRelicsForUnit(state, unit.instance.instanceId);

  pushEvent(
    state,
    'UNIT_FORCED_CONCEAL',
    `${card.name} was flipped face-down into Concealed Defense Stance (${cause}).`,
    controller,
    { cardId: card.id, slot, cause },
  );
  return unit;
}

/**
 * Returns a deployed unit from `controller`'s Deployment Zone to its owner's hand,
 * or back to its owner's Evolution Zone if it is an Evolved Unit (ER-07).
 * Cleans up equipped Relics; does NOT trigger `On Fallen`.
 */
export function returnDeployedUnitToHand(
  state: GameState,
  controller: PlayerId,
  slot: ZoneSlotIndex,
  cause: string,
): DeployedUnit | null {
  const unit = state.players[controller].deploymentZones[slot];
  if (!unit) return null;

  const card = requireCardById(unit.instance.cardId);
  state.players[controller].deploymentZones[slot] = null;
  const ownerState = state.players[unit.instance.owner];

  if (card.deckZone === 'Evolution Zone') {
    ownerState.evolutionZone.push(unit.instance);
    pushEvent(
      state,
      'UNIT_RETURNED_TO_EVOLUTION',
      `${card.name} was returned to ${ownerState.name}'s Evolution Zone (${cause}).`,
      controller,
      { cardId: unit.instance.cardId, instanceId: unit.instance.instanceId, cause },
    );
  } else {
    ownerState.hand.push(unit.instance);
    pushEvent(
      state,
      'UNIT_RETURNED_TO_HAND',
      `${card.name} was returned to ${ownerState.name}'s hand (${cause}).`,
      controller,
      { cardId: unit.instance.cardId, instanceId: unit.instance.instanceId, cause },
    );
  }

  cleanupRelicsForUnit(state, unit.instance.instanceId);
  return unit;
}

export function findUnitByInstanceId(
  state: GameState,
  instanceId: string,
): { playerId: PlayerId; slot: ZoneSlotIndex; unit: DeployedUnit } | null {
  for (const playerId of [0, 1] as const) {
    for (const slot of [0, 1, 2] as const) {
      const unit = state.players[playerId].deploymentZones[slot];
      if (unit && unit.instance.instanceId === instanceId) {
        return { playerId, slot, unit };
      }
    }
  }
  return null;
}

export function countUnitsOnField(state: GameState, playerId: PlayerId): number {
  return state.players[playerId].deploymentZones.filter((u) => u !== null).length;
}

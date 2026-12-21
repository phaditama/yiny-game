import { getEffectById, isUnitCard, requireCardById } from '../data';
import type {
  AuraLockMode,
  CardDefinition,
  EffectDefinition,
  EffectStep,
} from '../data/types';
import { pushEvent } from './helpers';
import type { DeployedUnit, GameState, PlayerId, ZoneSlotIndex } from './types';

interface ActiveContinuousSource {
  controller: PlayerId;
  effect: EffectDefinition;
  cardName: string;
  unitInstanceId?: string;
}

/**
 * Collects all currently active continuous sources on the board
 * (Field Zone, face-up Aura Spells, and face-up Ongoing Units).
 */
export function getActiveContinuousSources(
  state: GameState,
): ActiveContinuousSource[] {
  const sources: ActiveContinuousSource[] = [];

  if (state.divineIntervention) {
    const fieldCard = requireCardById(state.divineIntervention.instance.cardId);
    const eff = getEffectById(fieldCard.effectId);
    if (eff && eff.mode === 'BLOCK') {
      sources.push({
        controller: state.divineIntervention.controller,
        effect: eff,
        cardName: fieldCard.name,
      });
    }
  }

  for (const pId of [0, 1] as const) {
    for (const strat of state.players[pId].strategyZones) {
      if (!strat || !strat.faceUp) continue;
      const card = requireCardById(strat.instance.cardId);
      if (card.category !== 'Spell Card' || card.subtype !== 'Aura') continue;
      const eff = getEffectById(card.effectId);
      if (eff && eff.mode === 'BLOCK') {
        sources.push({ controller: pId, effect: eff, cardName: card.name });
      }
    }

    for (const unit of state.players[pId].deploymentZones) {
      if (!unit || !unit.faceUp) continue;
      const card = requireCardById(unit.instance.cardId);
      const eff = getEffectById(card.effectId);
      if (eff && eff.mode === 'BLOCK' && eff.trigger === 'ONGOING') {
        sources.push({
          controller: pId,
          effect: eff,
          cardName: card.name,
          unitInstanceId: unit.instance.instanceId,
        });
      }
    }
  }

  return sources;
}

/**
 * Evaluates consolidated `AURA_LOCK` modes across Field, Aura, and Ongoing units:
 * - `LOCK_STANCE`: prevents manual stance changes
 * - `LOCK_ATTACK`: prevents attacks (optionally gated by `atkThreshold`, e.g., ATK >= 1500)
 * - `NO_CONCEAL`: prevents Concealing units face-down
 * - `LOCK_DISCARD`: blocks `RANK_UP_FROM_DISCARD` and `EXILE_FROM_DISCARD` for both Players
 */
export function hasActiveAuraLock(
  state: GameState,
  mode: AuraLockMode,
  unitAtk?: number,
): boolean {
  for (const src of getActiveContinuousSources(state)) {
    for (const step of src.effect.steps) {
      if (step.action !== 'AURA_LOCK' || step.mode !== mode) continue;
      if (mode === 'LOCK_ATTACK' && step.atkThreshold !== undefined) {
        if (unitAtk !== undefined && unitAtk >= step.atkThreshold) {
          return true;
        }
        continue;
      }
      return true;
    }
  }
  return false;
}

/**
 * ER-37: Checks if `DISABLE_STRATEGY_TYPE` currently blocks `playerId` from
 * activating Spells or Traps (when Traps are disabled, Trap prompts are suppressed cleanly).
 */
export function isStrategyTypeDisabled(
  state: GameState,
  playerId: PlayerId,
  strategyType: 'SPELL' | 'TRAP',
): boolean {
  for (const src of getActiveContinuousSources(state)) {
    for (const step of src.effect.steps) {
      if (step.action !== 'DISABLE_STRATEGY_TYPE') continue;
      if (step.strategyType !== strategyType) continue;
      if (step.scope === 'BOTH' || src.controller !== playerId) {
        return true;
      }
    }
  }
  return false;
}

function getUnitAndEquippedSteps(
  state: GameState,
  unit: DeployedUnit,
): Array<{ step: EffectStep; isRelic: boolean }> {
  const out: Array<{ step: EffectStep; isRelic: boolean }> = [];
  if (!unit.faceUp) return out;

  const card = requireCardById(unit.instance.cardId);
  const eff = getEffectById(card.effectId);
  if (eff && eff.mode === 'BLOCK' && eff.trigger === 'ONGOING') {
    for (const step of eff.steps) {
      out.push({ step, isRelic: false });
    }
  }

  for (const p of state.players) {
    for (const strat of p.strategyZones) {
      if (
        strat &&
        strat.faceUp &&
        strat.equippedToInstanceId === unit.instance.instanceId
      ) {
        const relicCard = requireCardById(strat.instance.cardId);
        const relicEff = getEffectById(relicCard.effectId);
        if (relicEff && relicEff.mode === 'BLOCK' && relicEff.trigger === 'RELIC') {
          for (const step of relicEff.steps) {
            out.push({ step, isRelic: true });
          }
        }
      }
    }
  }

  return out;
}

/**
 * ER-29: Checks if a unit can attack directly even while opponent controls units.
 */
export function canUnitAttackDirectly(
  state: GameState,
  unit: DeployedUnit,
): boolean {
  for (const { step, isRelic } of getUnitAndEquippedSteps(state, unit)) {
    if (step.action !== 'CAN_ATTACK_DIRECTLY') continue;
    if (step.target === 'SELF' && !isRelic) return true;
    if (step.target === 'EQUIPPED_UNIT' && isRelic) return true;
  }
  return false;
}

/**
 * ER-38: Returns max attacks per turn for a unit (default 1; 2+ when `MULTI_ATTACK` applies).
 */
export function getUnitMultiAttackConfig(
  state: GameState,
  unit: DeployedUnit,
): { maxAttacks: number; unitsOnlyAfterFirst: boolean } {
  let maxAttacks = 1;
  let unitsOnlyAfterFirst = false;
  for (const { step } of getUnitAndEquippedSteps(state, unit)) {
    if (step.action === 'MULTI_ATTACK' && step.maxAttacks > maxAttacks) {
      maxAttacks = step.maxAttacks;
      unitsOnlyAfterFirst = Boolean(step.unitsOnlyAfterFirst);
    }
  }
  return { maxAttacks, unitsOnlyAfterFirst };
}

/**
 * ER-54: Returns any face-up defender slots with `REDIRECT_ATTACK_TARGET` (`ONGOING_TAUNT`).
 */
export function getMandatoryAttackTargetSlots(
  state: GameState,
  defenderPlayer: PlayerId,
): ZoneSlotIndex[] {
  const slots: ZoneSlotIndex[] = [];
  for (const slot of [0, 1, 2] as const) {
    const unit = state.players[defenderPlayer].deploymentZones[slot];
    if (!unit || !unit.faceUp) continue;
    const card = requireCardById(unit.instance.cardId);
    const eff = getEffectById(card.effectId);
    if (
      eff &&
      eff.mode === 'BLOCK' &&
      eff.trigger === 'ONGOING' &&
      eff.steps.some(
        (s) => s.action === 'REDIRECT_ATTACK_TARGET' && s.mode === 'ONGOING_TAUNT',
      )
    ) {
      slots.push(slot);
    }
  }
  return slots;
}

/**
 * ER-26: Checks if a unit has unused once-per-turn destruction protection.
 * If protected, consumes its protection for the turn, logs an event, and returns `true`.
 */
export function tryConsumeDestructionProtection(
  state: GameState,
  controller: PlayerId,
  slot: ZoneSlotIndex,
  causeKind: 'COMBAT' | 'EFFECT',
): boolean {
  const unit = state.players[controller].deploymentZones[slot];
  if (!unit || !unit.faceUp || unit.protectionUsedThisTurn) return false;

  const matchesCause = (protectFrom: 'COMBAT' | 'EFFECT' | 'ANY') =>
    protectFrom === 'ANY' || protectFrom === causeKind;

  let protectedBy: string | null = null;

  if (
    unit.tempProtectionUntilTurn !== undefined &&
    unit.tempProtectionUntilTurn >= state.turnNumber &&
    matchesCause(unit.tempProtectionCause ?? 'ANY')
  ) {
    protectedBy = unit.tempProtectionSourceName ?? 'Trap protection';
  }

  if (!protectedBy) {
    for (const { step, isRelic } of getUnitAndEquippedSteps(state, unit)) {
      if (step.action !== 'PROTECT_FROM_DESTRUCTION') continue;
      if (!matchesCause(step.protectFrom)) continue;
      if (step.scope === 'SELF' && !isRelic) {
        protectedBy = requireCardById(unit.instance.cardId).name;
        break;
      }
      if (step.scope === 'EQUIPPED_UNIT' && isRelic) {
        protectedBy = 'Equipped Relic';
        break;
      }
    }
  }

  if (!protectedBy) {
    for (const src of getActiveContinuousSources(state)) {
      if (src.controller !== controller) continue;
      for (const step of src.effect.steps) {
        if (
          step.action === 'PROTECT_FROM_DESTRUCTION' &&
          step.scope === 'OWN_UNITS' &&
          matchesCause(step.protectFrom)
        ) {
          protectedBy = src.cardName;
          break;
        }
      }
      if (protectedBy) break;
    }
  }

  if (!protectedBy) return false;

  unit.protectionUsedThisTurn = true;
  const card = requireCardById(unit.instance.cardId);
  pushEvent(
    state,
    'UNIT_DESTRUCTION_PREVENTED',
    `${card.name} was protected from ${causeKind === 'COMBAT' ? 'combat' : 'effect'} destruction by ${protectedBy} (once per turn).`,
    controller,
    { cardId: card.id, slot, causeKind, protectedBy },
  );
  return true;
}

/**
 * Checks if a face-up unit has `EXILE_COMBAT_DEFEATED` (sends combat-defeated units directly to Void Zone).
 */
export function unitExilesCombatDefeated(unit: DeployedUnit | null): boolean {
  if (!unit || !unit.faceUp) return false;
  const card = requireCardById(unit.instance.cardId);
  const eff = getEffectById(card.effectId);
  if (!eff || eff.mode !== 'BLOCK' || eff.trigger !== 'ONGOING') return false;
  return eff.steps.some((s) => s.action === 'EXILE_COMBAT_DEFEATED');
}

/**
 * ER-63: Checks if a face-up unit has `FRAGILE_IF_TARGETED`.
 */
export function isUnitFragileIfTargeted(unit: DeployedUnit): boolean {
  if (!unit.faceUp) return false;
  const card = requireCardById(unit.instance.cardId);
  const eff = getEffectById(card.effectId);
  if (!eff || eff.mode !== 'BLOCK' || eff.trigger !== 'ONGOING') return false;
  return eff.steps.some((s) => s.action === 'FRAGILE_IF_TARGETED');
}

/**
 * ER-43: Checks if a Level 5+ unit can be Deployed without sacrifices due to `FREE_PROMOTE_CONDITION`.
 */
export function canFreePromoteUnit(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
): boolean {
  if (!isUnitCard(card) || card.level <= 4) return false;
  const eff = getEffectById(card.effectId);
  if (!eff || eff.mode !== 'BLOCK') return false;

  const opp: PlayerId = playerId === 0 ? 1 : 0;
  const ownUnits = state.players[playerId].deploymentZones.filter(Boolean).length;
  const enemyUnits = state.players[opp].deploymentZones.filter(Boolean).length;

  const checkCond = (emptyOwnField?: boolean, minEnemyUnits?: number): boolean => {
    if (emptyOwnField && ownUnits > 0) return false;
    if (minEnemyUnits !== undefined && enemyUnits < minEnemyUnits) return false;
    return Boolean(emptyOwnField || minEnemyUnits !== undefined);
  };

  if (eff.condition?.kind === 'FREE_PROMOTE_CONDITION') {
    if (checkCond(eff.condition.emptyOwnField, eff.condition.minEnemyUnits)) return true;
  }

  for (const step of eff.steps) {
    if (step.action === 'FREE_PROMOTE_CONDITION') {
      if (checkCond(step.emptyOwnField, step.minEnemyUnits)) return true;
    }
  }
  return false;
}

/**
 * Finds the first open Unit Zone slot (`0 | 1 | 2`) for `playerId`, or `null` if full.
 */
export function findFirstOpenUnitSlot(
  state: GameState,
  playerId: PlayerId,
): ZoneSlotIndex | null {
  for (const s of [0, 1, 2] as const) {
    if (state.players[playerId].deploymentZones[s] === null) return s;
  }
  return null;
}

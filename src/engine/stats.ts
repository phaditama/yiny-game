import { getEffectById, isUnitCard, requireCardById } from '../data';
import type { AffinityIndex, TagIndex, UnitCard } from '../data/types';
import { evaluateElementalCombat } from './elemental';
import type {
  CombatPreview,
  DeployedUnit,
  EffectiveUnitStats,
  GameState,
  PlayerId,
  ZoneSlotIndex,
} from './types';

export function getEffectiveStats(
  state: GameState,
  owner: PlayerId,
  slot: ZoneSlotIndex,
): EffectiveUnitStats | null {
  const unit = state.players[owner].deploymentZones[slot];
  if (!unit) return null;
  return computeUnitStats(state, owner, unit);
}

function matchesContinuousFilters(
  card: UnitCard,
  unit: DeployedUnit,
  filters: {
    affinityIndices?: AffinityIndex[];
    tagIndices?: TagIndex[];
    stanceFilter?: 'ATTACK' | 'DEFENSE' | 'ANY';
  },
): boolean {
  if (
    filters.affinityIndices &&
    filters.affinityIndices.length > 0 &&
    !filters.affinityIndices.includes(card.affinityIndex)
  ) {
    return false;
  }
  if (
    filters.tagIndices &&
    filters.tagIndices.length > 0 &&
    !filters.tagIndices.includes(card.tagIndex)
  ) {
    return false;
  }
  if (filters.stanceFilter && filters.stanceFilter !== 'ANY' && unit.stance !== filters.stanceFilter) {
    return false;
  }
  return true;
}

export function computeUnitStats(
  state: GameState,
  controller: PlayerId,
  unit: DeployedUnit,
): EffectiveUnitStats {
  const card = requireCardById(unit.instance.cardId);
  if (!isUnitCard(card)) {
    throw new Error(`Card ${card.id} in Deployment Zone is not a unit.`);
  }

  let atk = card.atk;
  let def = card.def;
  const equippedRelicIds: string[] = [];
  let hasOngoingPiercing = false;

  if (unit.faceUp) {
    // 1. Global Divine Intervention (Field) — driven by effects.json
    if (state.divineIntervention) {
      const fieldCard = requireCardById(state.divineIntervention.instance.cardId);
      const fieldEffect = getEffectById(fieldCard.effectId);
      if (
        fieldEffect &&
        fieldEffect.mode === 'BLOCK' &&
        fieldEffect.trigger === 'DIVINE_INTERVENTION'
      ) {
        const fieldController = state.divineIntervention.controller;
        for (const step of fieldEffect.steps) {
          if (step.action === 'MODIFY_STATS' && step.duration === 'CONTINUOUS') {
            const scopeMatches =
              step.target === 'ALL_UNITS' ||
              (step.target === 'OWN_UNITS' && controller === fieldController) ||
              (step.target === 'ENEMY_UNITS' && controller !== fieldController);
            if (scopeMatches && matchesContinuousFilters(card, unit, step)) {
              atk += step.atkDelta;
              def += step.defDelta;
            }
          } else if (step.action === 'GRANT_KEYWORD' && step.keyword === 'PIERCING') {
            if (
              step.target === 'OWN_UNITS' &&
              controller === fieldController &&
              matchesContinuousFilters(card, unit, { affinityIndices: step.affinityIndices })
            ) {
              hasOngoingPiercing = true;
            }
          }
        }
      }
    }

    // 2. Face-up Aura Spells in either player's Strategy Zone — driven by effects.json
    for (const pId of [0, 1] as const) {
      for (const strat of state.players[pId].strategyZones) {
        if (!strat || !strat.faceUp) continue;
        const stratCard = requireCardById(strat.instance.cardId);
        if (stratCard.category !== 'Spell Card' || stratCard.subtype !== 'Aura') continue;
        const auraEffect = getEffectById(stratCard.effectId);
        if (!auraEffect || auraEffect.mode !== 'BLOCK' || auraEffect.trigger !== 'AURA') continue;
        for (const step of auraEffect.steps) {
          if (step.action === 'MODIFY_STATS' && step.duration === 'CONTINUOUS') {
            const scopeMatches =
              step.target === 'ALL_UNITS' ||
              (step.target === 'OWN_UNITS' && controller === pId) ||
              (step.target === 'ENEMY_UNITS' && controller !== pId);
            if (scopeMatches && matchesContinuousFilters(card, unit, step)) {
              atk += step.atkDelta;
              def += step.defDelta;
            }
          } else if (step.action === 'GRANT_KEYWORD' && step.keyword === 'PIERCING') {
            if (
              step.target === 'OWN_UNITS' &&
              controller === pId &&
              matchesContinuousFilters(card, unit, { affinityIndices: step.affinityIndices })
            ) {
              hasOngoingPiercing = true;
            }
          }
        }
      }
    }

    // 3. Ongoing Unit Effects on either board — driven by effects.json
    for (const pId of [0, 1] as const) {
      for (const fieldUnit of state.players[pId].deploymentZones) {
        if (!fieldUnit || !fieldUnit.faceUp) continue;
        const fieldCard = requireCardById(fieldUnit.instance.cardId);
        const ongoingEffect = getEffectById(fieldCard.effectId);
        if (
          !ongoingEffect ||
          ongoingEffect.mode !== 'BLOCK' ||
          ongoingEffect.trigger !== 'ONGOING'
        ) {
          continue;
        }
        // Conditional combat-triggered Ongoing effects (e.g. Tidebreaker Colossus) are not static stat buffs
        if (ongoingEffect.condition && ongoingEffect.condition.kind !== 'NONE') {
          continue;
        }
        const isSelf = fieldUnit.instance.instanceId === unit.instance.instanceId;
        for (const step of ongoingEffect.steps) {
          if (step.action === 'MODIFY_STATS' && step.duration === 'CONTINUOUS') {
            const scopeMatches =
              (step.target === 'SELF' && isSelf) ||
              (step.target === 'OWN_UNITS' && controller === pId) ||
              (step.target === 'OTHER_ALLY_UNIT' && controller === pId && !isSelf) ||
              (step.target === 'ENEMY_UNITS' && controller !== pId) ||
              step.target === 'ALL_UNITS';
            if (scopeMatches && matchesContinuousFilters(card, unit, step)) {
              atk += step.atkDelta;
              def += step.defDelta;
            }
          } else if (step.action === 'GRANT_KEYWORD' && step.keyword === 'PIERCING') {
            const scopeMatches =
              (step.target === 'SELF' && isSelf) ||
              (step.target === 'OWN_UNITS' && controller === pId);
            if (
              scopeMatches &&
              matchesContinuousFilters(card, unit, { affinityIndices: step.affinityIndices })
            ) {
              hasOngoingPiercing = true;
            }
          }
        }
      }
    }

    // 4. Equipped Relic / Gear Spells (can be in either player's Strategy Zone) — driven by effects.json
    for (const p of state.players) {
      for (const strat of p.strategyZones) {
        if (
          strat &&
          strat.faceUp &&
          strat.equippedToInstanceId === unit.instance.instanceId
        ) {
          const stratCard = requireCardById(strat.instance.cardId);
          equippedRelicIds.push(strat.instance.instanceId);
          // ER-35: Absorbed enemy unit attached as Relic grants its base ATK/DEF
          if (strat.absorbedUnitCardId) {
            const absorbedCard = requireCardById(strat.absorbedUnitCardId);
            if (isUnitCard(absorbedCard)) {
              atk += absorbedCard.atk;
              def += absorbedCard.def;
            }
          }
          const relicEffect = getEffectById(stratCard.effectId);
          if (
            relicEffect &&
            relicEffect.mode === 'BLOCK' &&
            relicEffect.trigger === 'RELIC'
          ) {
            for (const step of relicEffect.steps) {
              if (
                step.action === 'MODIFY_STATS' &&
                step.duration === 'CONTINUOUS' &&
                step.target === 'EQUIPPED_UNIT' &&
                matchesContinuousFilters(card, unit, step)
              ) {
                atk += step.atkDelta;
                def += step.defDelta;
              } else if (
                step.action === 'GRANT_KEYWORD' &&
                step.target === 'EQUIPPED_UNIT' &&
                step.keyword === 'PIERCING' &&
                matchesContinuousFilters(card, unit, { affinityIndices: step.affinityIndices })
              ) {
                hasOngoingPiercing = true;
              }
            }
          }
        }
      }
    }

    // 5. Temporary Modifiers (Active unit effects, Instant EOT buffs, etc.)
    for (const mod of unit.tempModifiers) {
      atk += mod.atkDelta;
      def += mod.defDelta;
    }
  }

  return {
    card,
    affinityIndex: card.affinityIndex,
    baseAtk: card.atk,
    baseDef: card.def,
    atk: Math.max(0, atk),
    def: Math.max(0, def),
    equippedRelicIds,
    hasOngoingPiercing,
  };
}

/**
 * Pure combat preview for UI hints and Step 5 combat math.
 * Note: Assumes the defender is face-up (Step 3 already flipped Concealed targets).
 */
export function previewCombat(
  state: GameState,
  attackerPlayer: PlayerId,
  attackerSlot: ZoneSlotIndex,
  defenderPlayer: PlayerId,
  targetSlot: ZoneSlotIndex | null,
): CombatPreview {
  const attackerUnit = state.players[attackerPlayer].deploymentZones[attackerSlot];
  if (!attackerUnit) {
    throw new Error('Attacker slot is empty.');
  }
  const attackerStats = computeUnitStats(state, attackerPlayer, attackerUnit);

  if (targetSlot === null) {
    return {
      outcome: 'NEUTRAL',
      attackerBaseAtk: attackerStats.baseAtk,
      attackerEffectiveAtk: attackerStats.atk,
      attackerBreakBonus: 0,
      defenderEffectiveStat: 0,
      defenderFortifyBonus: 0,
      hasPiercing: false,
      attackerDefeated: false,
      defenderDefeated: false,
      attackerDamage: 0,
      defenderDamage: attackerStats.atk,
    };
  }

  const defenderUnit = state.players[defenderPlayer].deploymentZones[targetSlot];
  if (!defenderUnit) {
    throw new Error('Defender slot is empty.');
  }
  const defenderStats = computeUnitStats(state, defenderPlayer, defenderUnit);

  const elemental = evaluateElementalCombat(
    attackerStats.affinityIndex,
    defenderStats.affinityIndex,
    defenderUnit.stance,
  );

  const attackerEffectiveAtk = attackerStats.atk + elemental.attackerAtkBonus;

  if (defenderUnit.stance === 'ATTACK') {
    const defenderEffectiveAtk = defenderStats.atk;
    let attackerDefeated = false;
    let defenderDefeated = false;
    let attackerDamage = 0;
    let defenderDamage = 0;

    if (attackerEffectiveAtk > defenderEffectiveAtk) {
      defenderDefeated = true;
      defenderDamage = attackerEffectiveAtk - defenderEffectiveAtk;
    } else if (attackerEffectiveAtk < defenderEffectiveAtk) {
      attackerDefeated = true;
      attackerDamage = defenderEffectiveAtk - attackerEffectiveAtk;
    } else {
      attackerDefeated = true;
      defenderDefeated = true;
    }

    return {
      outcome: elemental.outcome,
      attackerBaseAtk: attackerStats.baseAtk,
      attackerEffectiveAtk,
      attackerBreakBonus: elemental.attackerAtkBonus,
      defenderEffectiveStat: defenderEffectiveAtk,
      defenderFortifyBonus: 0,
      hasPiercing: elemental.grantsPiercing || attackerStats.hasOngoingPiercing,
      attackerDefeated,
      defenderDefeated,
      attackerDamage,
      defenderDamage,
    };
  }

  // Defender in DEFENSE stance
  const defenderEffectiveDef = defenderStats.def + elemental.defenderDefBonus;
  const hasPiercing = elemental.grantsPiercing || attackerStats.hasOngoingPiercing;

  let defenderDefeated = false;
  let attackerDamage = 0;
  let defenderDamage = 0;

  if (attackerEffectiveAtk > defenderEffectiveDef) {
    defenderDefeated = true;
    if (hasPiercing) {
      defenderDamage = attackerEffectiveAtk - defenderEffectiveDef;
    }
  } else if (attackerEffectiveAtk < defenderEffectiveDef) {
    attackerDamage = defenderEffectiveDef - attackerEffectiveAtk;
  }

  return {
    outcome: elemental.outcome,
    attackerBaseAtk: attackerStats.baseAtk,
    attackerEffectiveAtk,
    attackerBreakBonus: elemental.attackerAtkBonus,
    defenderEffectiveStat: defenderEffectiveDef,
    defenderFortifyBonus: elemental.defenderDefBonus,
    hasPiercing,
    attackerDefeated: false,
    defenderDefeated,
    attackerDamage,
    defenderDamage,
  };
}

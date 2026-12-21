import { getEffectById, isUnitCard, requireCardById } from '../data';
import type { AffinityIndex, CardDefinition, UnitCard } from '../data/types';
import {
  evaluateElementalCombat,
  getRequiredSacrifices,
  hasElementalAdvantage,
  nextRandom,
  type GameAction,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '../engine';
import {
  getSanitizedEmptyDeploymentSlots,
  getSanitizedEmptyStrategySlots,
  sanitizeGameStateForPlayer,
  type SanitizedDeployedUnit,
  type SanitizedGameState,
} from './sanitize';

function oppOf(p: PlayerId): PlayerId {
  return p === 0 ? 1 : 0;
}

/**
 * Anti-cheat visible Aura/Field/Ongoing lock check operating strictly on `SanitizedGameState`.
 */
function hasVisibleAuraLock(
  view: SanitizedGameState,
  mode: 'LOCK_STANCE' | 'LOCK_ATTACK' | 'NO_CONCEAL' | 'LOCK_DISCARD',
  attackerAtk?: number,
): boolean {
  const checkCard = (cardId: string | null) => {
    if (!cardId) return false;
    const card = requireCardById(cardId);
    const eff = getEffectById(card.effectId);
    if (!eff || eff.mode !== 'BLOCK') return false;
    for (const step of eff.steps) {
      if (step.action === 'AURA_LOCK' && step.mode === mode) {
        if (
          mode === 'LOCK_ATTACK' &&
          step.atkThreshold !== undefined &&
          attackerAtk !== undefined
        ) {
          if (attackerAtk >= step.atkThreshold) return true;
        } else {
          return true;
        }
      }
    }
    return false;
  };

  if (view.divineIntervention && checkCard(view.divineIntervention.instance.cardId)) {
    return true;
  }
  for (const pId of [0, 1] as const) {
    for (const strat of view.players[pId].strategyZones) {
      if (strat && strat.faceUp && checkCard(strat.instance.cardId)) {
        return true;
      }
    }
    for (const u of view.players[pId].deploymentZones) {
      if (u && u.faceUp && checkCard(u.instance.cardId)) {
        return true;
      }
    }
  }
  return false;
}

function isVisibleStrategyDisabled(
  view: SanitizedGameState,
  playerId: PlayerId,
  strategyType: 'SPELL' | 'TRAP',
): boolean {
  const check = (controller: PlayerId, cardId: string | null) => {
    if (!cardId) return false;
    const card = requireCardById(cardId);
    const eff = getEffectById(card.effectId);
    if (!eff || eff.mode !== 'BLOCK') return false;
    return eff.steps.some(
      (step) =>
        step.action === 'DISABLE_STRATEGY_TYPE' &&
        step.strategyType === strategyType &&
        (step.scope === 'BOTH' || controller !== playerId),
    );
  };
  if (
    view.divineIntervention &&
    check(view.divineIntervention.controller, view.divineIntervention.instance.cardId)
  ) {
    return true;
  }
  for (const pId of [0, 1] as const) {
    for (const strat of view.players[pId].strategyZones) {
      if (strat && strat.faceUp && check(pId, strat.instance.cardId)) return true;
    }
    for (const u of view.players[pId].deploymentZones) {
      if (u && u.faceUp && check(pId, u.instance.cardId)) return true;
    }
  }
  return false;
}

function canVisibleUnitAttackDirectly(unit: SanitizedDeployedUnit): boolean {
  if (!unit.faceUp || !unit.instance.cardId) return false;
  const card = requireCardById(unit.instance.cardId);
  const eff = getEffectById(card.effectId);
  return Boolean(
    eff &&
      eff.mode === 'BLOCK' &&
      eff.trigger === 'ONGOING' &&
      eff.steps.some(
        (s) => s.action === 'CAN_ATTACK_DIRECTLY' && s.target === 'SELF',
      ),
  );
}

interface SimulatedCombatResult {
  outcome: 'BREAK' | 'FORTIFY' | 'OPEN_FLANK' | 'NEUTRAL';
  attackerEffectiveAtk: number;
  defenderEffectiveStat: number;
  hasPiercing: boolean;
  attackerDefeated: boolean;
  defenderDefeated: boolean;
  attackerDamage: number;
  defenderDamage: number;
}

/**
 * Pure combat math operating exclusively on visible sanitized stats (no peeking at hidden cards).
 */
function simulateVisibleCombat(
  attackerAtk: number,
  attackerAffinity: AffinityIndex,
  attackerHasOngoingPiercing: boolean,
  defender: SanitizedDeployedUnit,
): SimulatedCombatResult | null {
  if (!defender.faceUp || !defender.stats) return null;

  const elemental = evaluateElementalCombat(
    attackerAffinity,
    defender.stats.affinityIndex,
    defender.stance,
  );
  const attackerEffectiveAtk = attackerAtk + elemental.attackerAtkBonus;

  if (defender.stance === 'ATTACK') {
    const defAtk = defender.stats.atk;
    let attackerDefeated = false;
    let defenderDefeated = false;
    let attackerDamage = 0;
    let defenderDamage = 0;
    if (attackerEffectiveAtk > defAtk) {
      defenderDefeated = true;
      defenderDamage = attackerEffectiveAtk - defAtk;
    } else if (attackerEffectiveAtk < defAtk) {
      attackerDefeated = true;
      attackerDamage = defAtk - attackerEffectiveAtk;
    } else {
      attackerDefeated = true;
      defenderDefeated = true;
    }
    return {
      outcome: elemental.outcome,
      attackerEffectiveAtk,
      defenderEffectiveStat: defAtk,
      hasPiercing: elemental.grantsPiercing || attackerHasOngoingPiercing,
      attackerDefeated,
      defenderDefeated,
      attackerDamage,
      defenderDamage,
    };
  }

  // Defender in DEFENSE Stance
  const defStat = defender.stats.def + elemental.defenderDefBonus;
  const hasPiercing = elemental.grantsPiercing || attackerHasOngoingPiercing;
  let defenderDefeated = false;
  let attackerDamage = 0;
  let defenderDamage = 0;

  if (attackerEffectiveAtk > defStat) {
    defenderDefeated = true;
    if (hasPiercing) {
      defenderDamage = attackerEffectiveAtk - defStat;
    }
  } else if (attackerEffectiveAtk < defStat) {
    attackerDamage = defStat - attackerEffectiveAtk;
  }

  return {
    outcome: elemental.outcome,
    attackerEffectiveAtk,
    defenderEffectiveStat: defStat,
    hasPiercing,
    attackerDefeated: false,
    defenderDefeated,
    attackerDamage,
    defenderDamage,
  };
}

/**
 * Estimates a unit card's effective ATK/DEF if deployed face-up under the current Field terrain.
 */
function estimateCardFieldStats(
  view: SanitizedGameState,
  card: UnitCard,
  controllerId?: PlayerId,
): { atk: number; def: number } {
  let atk = card.atk;
  let def = card.def;
  const applyContinuousEffect = (
    effectId: string | null,
    effectController: PlayerId,
  ) => {
    const eff = getEffectById(effectId);
    if (!eff || eff.mode !== 'BLOCK') return;
    for (const step of eff.steps) {
      if (step.action !== 'MODIFY_STATS' || step.duration !== 'CONTINUOUS') continue;
      const scopeOk =
        step.target === 'ALL_UNITS' ||
        (controllerId !== undefined &&
          step.target === 'OWN_UNITS' &&
          controllerId === effectController) ||
        (controllerId !== undefined &&
          step.target === 'ENEMY_UNITS' &&
          controllerId !== effectController);
      if (!scopeOk) continue;
      if (
        step.affinityIndices &&
        step.affinityIndices.length > 0 &&
        !step.affinityIndices.includes(card.affinityIndex)
      ) {
        continue;
      }
      if (
        step.tagIndices &&
        step.tagIndices.length > 0 &&
        !step.tagIndices.includes(card.tagIndex)
      ) {
        continue;
      }
      atk += step.atkDelta;
      def += step.defDelta;
    }
  };

  if (view.divineIntervention) {
    const field = requireCardById(view.divineIntervention.instance.cardId);
    applyContinuousEffect(field.effectId, view.divineIntervention.controller);
  }
  for (const pId of [0, 1] as const) {
    for (const strat of view.players[pId].strategyZones) {
      if (!strat || !strat.faceUp || !strat.instance.cardId) continue;
      const stCard = requireCardById(strat.instance.cardId);
      if (stCard.category === 'Spell Card' && stCard.subtype === 'Aura') {
        applyContinuousEffect(stCard.effectId, pId);
      }
    }
  }
  return { atk: Math.max(0, atk), def: Math.max(0, def) };
}

function getVisibleEnemyUnits(
  view: SanitizedGameState,
  aiId: PlayerId,
): Array<{ slot: ZoneSlotIndex; unit: SanitizedDeployedUnit }> {
  const opp = view.players[oppOf(aiId)];
  const out: Array<{ slot: ZoneSlotIndex; unit: SanitizedDeployedUnit }> = [];
  for (const s of [0, 1, 2] as const) {
    const u = opp.deploymentZones[s];
    if (u && u.faceUp && u.stats) out.push({ slot: s, unit: u });
  }
  return out;
}

function getAllEnemyUnits(
  view: SanitizedGameState,
  aiId: PlayerId,
): Array<{ slot: ZoneSlotIndex; unit: SanitizedDeployedUnit }> {
  const opp = view.players[oppOf(aiId)];
  const out: Array<{ slot: ZoneSlotIndex; unit: SanitizedDeployedUnit }> = [];
  for (const s of [0, 1, 2] as const) {
    const u = opp.deploymentZones[s];
    if (u) out.push({ slot: s, unit: u });
  }
  return out;
}

function getOwnUnits(
  view: SanitizedGameState,
  aiId: PlayerId,
): Array<{ slot: ZoneSlotIndex; unit: SanitizedDeployedUnit }> {
  const me = view.players[aiId];
  const out: Array<{ slot: ZoneSlotIndex; unit: SanitizedDeployedUnit }> = [];
  for (const s of [0, 1, 2] as const) {
    const u = me.deploymentZones[s];
    if (u) out.push({ slot: s, unit: u });
  }
  return out;
}

function highestVisibleEnemyAtkAgainst(
  view: SanitizedGameState,
  aiId: PlayerId,
  myAffinity: AffinityIndex,
): number {
  let maxAtk = 0;
  for (const { unit } of getVisibleEnemyUnits(view, aiId)) {
    if (!unit.stats) continue;
    const bonus = hasElementalAdvantage(unit.stats.affinityIndex, myAffinity) ? 300 : 0;
    const total = unit.stats.atk + bonus;
    if (total > maxAtk) maxAtk = total;
  }
  return maxAtk;
}

function isEvolveSpell(card: CardDefinition): boolean {
  if (card.category !== 'Spell Card') return false;
  const eff = getEffectById(card.effectId);
  return Boolean(
    eff &&
      eff.mode === 'BLOCK' &&
      eff.steps.some((s) => s.action === 'EVOLVE_SUMMON'),
  );
}

function getCombatDestroyAliveBurn(card: CardDefinition): number {
  const eff = getEffectById(card.effectId);
  if (
    !eff ||
    eff.mode !== 'BLOCK' ||
    eff.trigger !== 'ONGOING' ||
    eff.condition?.kind !== 'ON_COMBAT_DESTROY_ALIVE'
  ) {
    return 0;
  }
  const dmgStep = eff.steps.find(
    (s) => s.action === 'DEAL_EFFECT_DAMAGE' && s.target === 'OPPONENT',
  );
  return dmgStep && dmgStep.action === 'DEAL_EFFECT_DAMAGE' ? dmgStep.amount : 0;
}

function hasPlayableOnFallen(card: CardDefinition): boolean {
  if (
    (card.category !== 'Special Unit' && card.category !== 'Evolved Unit') ||
    card.subtype !== 'On Fallen'
  ) {
    return false;
  }
  const eff = getEffectById(card.effectId);
  return Boolean(eff && eff.mode === 'BLOCK' && eff.trigger === 'ON_FALLEN');
}

function isRevealDrawUnit(card: CardDefinition): boolean {
  if (
    (card.category !== 'Special Unit' && card.category !== 'Evolved Unit') ||
    card.subtype !== 'On Reveal'
  ) {
    return false;
  }
  const eff = getEffectById(card.effectId);
  return Boolean(
    eff &&
      eff.mode === 'BLOCK' &&
      eff.trigger === 'ON_REVEAL' &&
      eff.steps.some((s) => s.action === 'DRAW_CARDS' && s.target === 'SELF'),
  );
}

/**
 * Scores a card in hand for keeping vs discarding (higher = more valuable to keep / bigger threat).
 */
function scoreCardValue(
  view: SanitizedGameState,
  cardId: string,
  ownerId: PlayerId,
): number {
  const card = requireCardById(cardId);
  const owner = view.players[ownerId];
  const unitsOnField = getOwnUnits(view, ownerId).length;

  if (card.category === 'Spell Card') {
    const eff = getEffectById(card.effectId);
    if (eff && eff.mode === 'BLOCK') {
      return Math.max(40, Math.min(95, eff.aiMeta.priority));
    }
    return card.subtype === 'Relic / Gear' ? 78 : 75;
  }
  if (card.category === 'Divine Intervention') {
    const activeFieldId = view.divineIntervention?.instance.cardId;
    return activeFieldId === card.id ? 20 : 80;
  }
  if (card.category === 'Trap Card') {
    const eff = getEffectById(card.effectId);
    if (eff && eff.mode === 'BLOCK') {
      return Math.max(40, Math.min(95, eff.aiMeta.priority));
    }
    return 84;
  }
  if (isUnitCard(card)) {
    // High-level bosses are bricks if we have no field presence to Promote
    const reqSac = getRequiredSacrifices(card.level);
    if (reqSac > 0 && unitsOnField < reqSac) {
      return 35 + Math.round(card.atk / 100);
    }
    const baseScore = Math.max(card.atk, card.def) / 25;
    // Bonus if it is an Evolution material while holding an Evolution Spell
    const hasEvolveSpell = owner.hand.some(
      (c) => c.cardId !== null && isEvolveSpell(requireCardById(c.cardId)),
    );
    const isMaterial = owner.evolutionZone.some((evo) => {
      if (!evo.cardId) return false;
      const evoCard = requireCardById(evo.cardId);
      return (
        evoCard.category === 'Evolved Unit' &&
        evoCard.materials.includes(card.id)
      );
    });
    return baseScore + (hasEvolveSpell && isMaterial ? 25 : 0);
  }
  return 50;
}

function decidePromptAction(
  view: SanitizedGameState,
  aiId: PlayerId,
): GameAction {
  const prompt = view.pendingPrompt!;
  const me = view.players[aiId];
  const opp = view.players[oppOf(aiId)];

  if (prompt.type === 'CLASH_RESPONSE') {
    const stack = view.clash?.stack ?? [];
    const topLink = stack.length > 0 ? stack[stack.length - 1] : null;

    // Evaluate Counter Traps first via generic block + aiMeta inspection
    for (const slot of prompt.eligibleStrategySlots) {
      const strat = me.strategyZones[slot];
      if (!strat || !strat.instance.cardId) continue;
      const card = requireCardById(strat.instance.cardId);
      const eff = getEffectById(card.effectId);
      if (
        card.category !== 'Trap Card' ||
        card.subtype !== 'Counter' ||
        !eff ||
        eff.mode !== 'BLOCK' ||
        eff.trigger !== 'COUNTER' ||
        !topLink
      ) {
        continue;
      }

      const hpCost = eff.cost?.kind === 'PAY_HP' ? eff.cost.amount : 0;
      if (me.hp <= hpCost) continue;

      const hasNegateStep = eff.steps.some(
        (s) => s.action === 'NEGATE_ACTIVATION',
      );
      if (!hasNegateStep) continue;

      const topCard = requireCardById(topLink.instance.cardId);
      const topEff = getEffectById(topCard.effectId);
      const topSteps = topEff?.mode === 'BLOCK' ? topEff.steps : [];

      const topHasEvolve = topSteps.some((s) => s.action === 'EVOLVE_SUMMON');
      const topHasDestroyUnit = topSteps.some((s) => s.action === 'DESTROY_UNIT');
      const topHasDestroyAttacker = topSteps.some(
        (s) => s.action === 'DESTROY_ATTACKER',
      );
      const topHasNegateAttack = topSteps.some(
        (s) => s.action === 'NEGATE_ATTACK',
      );
      const topHasBackrowBreak = topSteps.some(
        (s) => s.action === 'DESTROY_BACKROW',
      );
      const topBurnStep = topSteps.find(
        (s) =>
          s.action === 'DEAL_EFFECT_DAMAGE' &&
          (s.target === 'OPPONENT' || s.target === 'BOTH'),
      );
      const topBurnAmount =
        topBurnStep && topBurnStep.action === 'DEAL_EFFECT_DAMAGE'
          ? topBurnStep.amount
          : 0;

      const isHighImpact =
        topHasEvolve ||
        topHasDestroyUnit ||
        topHasDestroyAttacker ||
        topHasNegateAttack ||
        topHasBackrowBreak ||
        topCard.category === 'Divine Intervention' ||
        (topCard.category === 'Spell Card' &&
          (topCard.subtype === 'Relic / Gear' || topCard.subtype === 'Aura')) ||
        (topCard.category === 'Trap Card' && topCard.subtype === 'Counter') ||
        (topEff?.mode === 'BLOCK' && topEff.aiMeta.priority >= 80);

      const comfortableHp = me.hp >= hpCost + 600;

      // At low HP above activation cost, still counter high-impact plays that save a key unit or stop lethal/boss swings
      let criticalAtLowHp = false;
      if (!comfortableHp && isHighImpact) {
        if (topHasEvolve) {
          criticalAtLowHp = true;
        } else if (topHasDestroyUnit) {
          const tSlot = topLink.payload.targetSlot;
          const targetedAlly =
            tSlot !== undefined ? me.deploymentZones[tSlot] : null;
          const allyCount = getOwnUnits(view, aiId).length;
          const targetVal = Math.max(
            targetedAlly?.stats?.atk ?? 0,
            targetedAlly?.stats?.def ?? 0,
          );
          criticalAtLowHp =
            targetedAlly !== null && (targetVal >= 1600 || allyCount === 1);
        } else if (topHasDestroyAttacker) {
          const atkUnit =
            view.combat && view.combat.attackerPlayer === aiId
              ? me.deploymentZones[view.combat.attackerSlot]
              : null;
          const minAtk =
            topEff?.condition?.kind === 'ATTACKER_ATK_AT_LEAST'
              ? topEff.condition.amount
              : 1800;
          criticalAtLowHp = (atkUnit?.stats?.atk ?? 0) >= minAtk;
        } else if (topBurnAmount > 0 || topHasBackrowBreak) {
          const hitsMyBackrow =
            topLink.payload.targetStrategyOwner === aiId &&
            topLink.payload.targetStrategySlot !== undefined;
          const enemyTotalAtk = getVisibleEnemyUnits(view, aiId).reduce(
            (sum, e) => sum + (e.unit.stats?.atk ?? 0),
            0,
          );
          criticalAtLowHp =
            hitsMyBackrow ||
            topBurnAmount >= me.hp ||
            (topBurnAmount > 0 &&
              enemyTotalAtk > 0 &&
              me.hp - topBurnAmount <= enemyTotalAtk);
        } else if (topHasNegateAttack) {
          const atkUnit =
            view.combat && view.combat.attackerPlayer === aiId
              ? me.deploymentZones[view.combat.attackerSlot]
              : null;
          const directLethal =
            view.combat?.targetSlot === null &&
            (atkUnit?.stats?.atk ?? 0) >= opp.hp;
          criticalAtLowHp = directLethal;
        }
      }

      if (isHighImpact && (comfortableHp || criticalAtLowHp)) {
        return { type: 'ACTIVATE_TRAP', playerId: aiId, strategySlot: slot };
      }
    }

    // Evaluate Snare Traps during Attack Declaration
    if (view.combat && view.combat.defenderPlayer === aiId) {
      const attackerSlot = view.combat.attackerSlot;
      const attackerUnit = opp.deploymentZones[attackerSlot];
      const attackerAtk = attackerUnit?.stats?.atk ?? 0;
      const defenderUnit =
        view.combat.targetSlot !== null
          ? me.deploymentZones[view.combat.targetSlot]
          : null;

      // Estimate whether attack is dangerous
      let isDangerous = false;
      if (view.combat.targetSlot === null) {
        // Direct attack: dangerous if >= 1200 or lethal
        isDangerous = attackerAtk >= 1200 || attackerAtk >= me.hp;
      } else if (defenderUnit && attackerUnit?.stats) {
        if (!defenderUnit.faceUp && defenderUnit.revealedStats) {
          // Use post-reveal Step 4/5 stats (including Field & Ongoing DEF buffs)
          const sim = simulateVisibleCombat(
            attackerUnit.stats.atk,
            attackerUnit.stats.affinityIndex,
            attackerUnit.stats.hasOngoingPiercing,
            {
              ...defenderUnit,
              faceUp: true,
              stats: defenderUnit.revealedStats,
            },
          );
          isDangerous =
            sim !== null &&
            (sim.defenderDefeated ||
              sim.defenderDamage >= 400 ||
              sim.defenderDamage >= me.hp);
        } else {
          const sim = simulateVisibleCombat(
            attackerUnit.stats.atk,
            attackerUnit.stats.affinityIndex,
            attackerUnit.stats.hasOngoingPiercing,
            defenderUnit,
          );
          isDangerous =
            sim !== null &&
            (sim.defenderDefeated ||
              sim.defenderDamage >= 500 ||
              sim.defenderDamage >= me.hp);
        }
      }

      if (isDangerous) {
        // Sort eligible Snare Traps by aiMeta.priority descending, preferring DESTROY_ATTACKER over NEGATE_ATTACK on ties
        const rankedSnares = prompt.eligibleStrategySlots
          .map((s) => {
            const id = me.strategyZones[s]?.instance.cardId;
            if (!id) return null;
            const c = requireCardById(id);
            const eff = getEffectById(c.effectId);
            if (!eff || eff.mode !== 'BLOCK' || eff.trigger !== 'SNARE') return null;
            const destroysAttacker = eff.steps.some(
              (st) => st.action === 'DESTROY_ATTACKER',
            );
            return {
              slot: s,
              priority: eff.aiMeta.priority,
              destroysAttacker: destroysAttacker ? 1 : 0,
            };
          })
          .filter(
            (x): x is { slot: ZoneSlotIndex; priority: number; destroysAttacker: number } =>
              x !== null,
          )
          .sort(
            (a, b) =>
              b.priority - a.priority || b.destroysAttacker - a.destroysAttacker,
          );
        if (rankedSnares.length > 0) {
          return {
            type: 'ACTIVATE_TRAP',
            playerId: aiId,
            strategySlot: rankedSnares[0].slot,
          };
        }
      }
    }

    if (view.clash?.trigger === 'UNIT_DEPLOYED_OR_PROMOTED') {
      const myCount = me.deploymentZones.filter(Boolean).length;
      const oppCount = opp.deploymentZones.filter(Boolean).length;
      if (oppCount >= 2 || oppCount > myCount) {
        return {
          type: 'ACTIVATE_TRAP',
          playerId: aiId,
          strategySlot: prompt.eligibleStrategySlots[0],
        };
      }
      return { type: 'PASS_CLASH', playerId: aiId };
    }

    return { type: 'PASS_CLASH', playerId: aiId };
  }

  if (prompt.type === 'SELECT_DISCARD') {
    const targetHand = view.players[prompt.targetPlayerId].hand;

    // 1. Own Hand Discard (target: 'self') -> discard lowest-value card(s)
    if (prompt.target === 'self') {
      const sorted = [...targetHand].sort((a, b) => {
        const scoreA = a.cardId ? scoreCardValue(view, a.cardId, aiId) : 0;
        const scoreB = b.cardId ? scoreCardValue(view, b.cardId, aiId) : 0;
        return scoreA - scoreB;
      });
      return {
        type: 'RESOLVE_PROMPT',
        playerId: aiId,
        selectedInstanceIds: sorted
          .slice(0, prompt.count)
          .map((c) => c.instanceId),
      };
    }

    // 2. Opponent Hand Discard — Revealed (target: 'opponent', revealHandBeforePick: true) -> discard highest-threat card(s)
    if (prompt.revealHandBeforePick) {
      const sorted = [...targetHand].sort((a, b) => {
        const scoreA = a.cardId
          ? scoreCardValue(view, a.cardId, prompt.targetPlayerId)
          : 0;
        const scoreB = b.cardId
          ? scoreCardValue(view, b.cardId, prompt.targetPlayerId)
          : 0;
        return scoreB - scoreA;
      });
      return {
        type: 'RESOLVE_PROMPT',
        playerId: aiId,
        selectedInstanceIds: sorted
          .slice(0, prompt.count)
          .map((c) => c.instanceId),
      };
    }

    // 3. Opponent Hand Discard — Blind (target: 'opponent', revealHandBeforePick: false) -> deterministic random pick
    const pool = [...targetHand];
    const picked: string[] = [];
    let seed = (view.rngState ^ (view.turnNumber * 2654435761)) | 0;
    for (let i = 0; i < prompt.count && pool.length > 0; i += 1) {
      const [nextSeed, r] = nextRandom(seed);
      seed = nextSeed;
      const idx = Math.floor(r * pool.length);
      picked.push(pool[idx].instanceId);
      pool.splice(idx, 1);
    }
    return {
      type: 'RESOLVE_PROMPT',
      playerId: aiId,
      selectedInstanceIds: picked,
    };
  }

  if (prompt.type === 'SELECT_ENEMY_UNIT') {
    // Stonecall Shaman: switch highest-ATK enemy (preferring low-DEF / breakable targets)
    let bestSlot = prompt.eligibleSlots[0];
    let bestScore = -Infinity;
    for (const slot of prompt.eligibleSlots) {
      const enemy = opp.deploymentZones[slot];
      if (!enemy?.stats) continue;
      const score = enemy.stats.atk * 2 - enemy.stats.def;
      if (score > bestScore) {
        bestScore = score;
        bestSlot = slot;
      }
    }
    return {
      type: 'RESOLVE_PROMPT',
      playerId: aiId,
      selectedSlot: bestSlot,
    };
  }

  if (prompt.type === 'SELECT_ENEMY_SET_STRATEGY') {
    // Tempest Herald: bounce oldest set card (most likely live Trap)
    let bestSlot = prompt.eligibleSlots[0];
    let oldestTurn = Infinity;
    for (const slot of prompt.eligibleSlots) {
      const st = opp.strategyZones[slot];
      if (st && st.setTurn < oldestTurn) {
        oldestTurn = st.setTurn;
        bestSlot = slot;
      }
    }
    return {
      type: 'RESOLVE_PROMPT',
      playerId: aiId,
      selectedSlot: bestSlot,
    };
  }

  if (prompt.type === 'SELECT_RESERVE_CARD') {
    // Riptide Stalker: pick highest-ATK Lv <= 4 Water unit (preferring Tideguard Pikeman if Fusion material)
    const reserve = me.searchableReserveCards ?? [];
    const eligible = reserve.filter((c) =>
      prompt.eligibleInstanceIds.includes(c.instanceId),
    );
    const sorted = [...eligible].sort((a, b) => {
      const ca = requireCardById(a.cardId);
      const cb = requireCardById(b.cardId);
      const atkA = isUnitCard(ca) ? ca.atk : 0;
      const atkB = isUnitCard(cb) ? cb.atk : 0;
      return atkB - atkA;
    });
    return {
      type: 'RESOLVE_PROMPT',
      playerId: aiId,
      selectedInstanceIds: [
        sorted[0]?.instanceId ?? prompt.eligibleInstanceIds[0],
      ],
    };
  }

  if (prompt.type === 'SELECT_FALLEN_CARD') {
    const fallenPool = view.players[prompt.targetPlayerId].fallenZone.filter((c) =>
      prompt.eligibleInstanceIds.includes(c.instanceId),
    );
    const sorted = [...fallenPool].sort((a, b) => {
      const scoreA = scoreCardValue(view, a.cardId, prompt.targetPlayerId);
      const scoreB = scoreCardValue(view, b.cardId, prompt.targetPlayerId);
      return scoreB - scoreA;
    });
    const reqCount = Math.min(prompt.count ?? 1, prompt.eligibleInstanceIds.length);
    const picked = sorted.slice(0, reqCount).map((c) => c.instanceId);
    while (picked.length < reqCount) {
      const fallback = prompt.eligibleInstanceIds.find((id) => !picked.includes(id));
      if (!fallback) break;
      picked.push(fallback);
    }
    return {
      type: 'RESOLVE_PROMPT',
      playerId: aiId,
      selectedInstanceIds: picked,
    };
  }

  if (prompt.type === 'SELECT_HAND_CARD') {
    const eligible = me.hand.filter(
      (c) => c.cardId !== null && prompt.eligibleInstanceIds.includes(c.instanceId),
    );
    const sorted = [...eligible].sort((a, b) => {
      const ca = a.cardId ? requireCardById(a.cardId) : null;
      const cb = b.cardId ? requireCardById(b.cardId) : null;
      const atkA = ca && isUnitCard(ca) ? ca.atk : 0;
      const atkB = cb && isUnitCard(cb) ? cb.atk : 0;
      return atkB - atkA;
    });
    return {
      type: 'RESOLVE_PROMPT',
      playerId: aiId,
      selectedInstanceIds: [
        sorted[0]?.instanceId ?? prompt.eligibleInstanceIds[0],
      ],
    };
  }

  if (prompt.type === 'SELECT_MODAL_CHOICE') {
    const opt0 = prompt.options[0];
    const shouldPickSecond =
      opt0?.step.action === 'DISCARD' &&
      (opt0.step.discardMode === 'OPPONENT_BLIND' ||
        opt0.step.discardMode === 'OPPONENT_REVEALED') &&
      opp.hand.length === 0;
    return {
      type: 'RESOLVE_PROMPT',
      playerId: aiId,
      choiceIndex: shouldPickSecond ? 1 : 0,
    };
  }

  return { type: 'END_TURN', playerId: aiId };
}

function chooseBestCombatAction(
  view: SanitizedGameState,
  aiId: PlayerId,
): GameAction | null {
  const me = view.players[aiId];
  const opp = view.players[oppOf(aiId)];
  const oppUnits = getAllEnemyUnits(view, aiId);

  const readyAttackers: Array<{
    slot: ZoneSlotIndex;
    unit: SanitizedDeployedUnit;
  }> = [];
  for (const s of [0, 1, 2] as const) {
    const u = me.deploymentZones[s];
    if (
      u &&
      u.faceUp &&
      u.stance === 'ATTACK' &&
      !u.hasAttackedThisTurn &&
      u.stats &&
      !hasVisibleAuraLock(view, 'LOCK_ATTACK', u.stats.atk)
    ) {
      readyAttackers.push({ slot: s, unit: u });
    }
  }

  if (readyAttackers.length === 0) return null;

  // Direct Attack if opponent controls 0 units (or a unit has CAN_ATTACK_DIRECTLY and can pressure/finish)
  // Attack with lowest-ATK attacker first (smartly plays around Blazing Ambush / Quagmire Pit)
  if (oppUnits.length === 0) {
    readyAttackers.sort((a, b) => a.unit.stats!.atk - b.unit.stats!.atk);
    return {
      type: 'DECLARE_ATTACK',
      playerId: aiId,
      attackerSlot: readyAttackers[0].slot,
      targetSlot: null,
    };
  }

  // ER-29: Units with CAN_ATTACK_DIRECTLY can bypass blockers for clean damage
  const directAttacker = readyAttackers.find((a) => canVisibleUnitAttackDirectly(a.unit));
  if (directAttacker && directAttacker.unit.stats!.atk >= opp.hp) {
    return {
      type: 'DECLARE_ATTACK',
      playerId: aiId,
      attackerSlot: directAttacker.slot,
      targetSlot: null,
    };
  }

  let bestMove: {
    attackerSlot: ZoneSlotIndex;
    targetSlot: ZoneSlotIndex;
    score: number;
  } | null = null;

  for (const { slot: atkSlot, unit: atkUnit } of readyAttackers) {
    const atkStats = atkUnit.stats!;
    const atkCard = requireCardById(atkUnit.instance.cardId!);
    const combatDestroyBurn = !view.usedEffectNamesThisTurn[aiId].includes(
      atkCard.name,
    )
      ? getCombatDestroyAliveBurn(atkCard)
      : 0;
    const hasColossusBurn = combatDestroyBurn > 0;
    const hasOwnFallenBonus = hasPlayableOnFallen(atkCard);

    for (const { slot: defSlot, unit: defUnit } of oppUnits) {
      if (defUnit.faceUp && defUnit.stats) {
        const sim = simulateVisibleCombat(
          atkStats.atk,
          atkStats.affinityIndex,
          atkStats.hasOngoingPiercing,
          defUnit,
        );
        if (!sim) continue;

        const extraBurn = sim.defenderDefeated ? combatDestroyBurn : 0;
        const totalOppDmg = sim.defenderDamage + extraBurn;

        // 1. Immediate Lethal!
        if (totalOppDmg >= opp.hp) {
          const lethalScore = 100_000 + totalOppDmg;
          if (!bestMove || lethalScore > bestMove.score) {
            bestMove = {
              attackerSlot: atkSlot,
              targetSlot: defSlot,
              score: lethalScore,
            };
          }
          continue;
        }

        // 2. Clean win (defender defeated, attacker survives)
        if (sim.defenderDefeated && !sim.attackerDefeated) {
          const threatCleared = Math.max(defUnit.stats.atk, defUnit.stats.def);
          const breakBonus = sim.outcome === 'BREAK' ? 600 : 0;
          const openFlankBonus = sim.outcome === 'OPEN_FLANK' ? 350 : 0;
          const score =
            5000 +
            totalOppDmg * 2 +
            threatCleared +
            breakBonus +
            openFlankBonus;
          if (!bestMove || score > bestMove.score) {
            bestMove = { attackerSlot: atkSlot, targetSlot: defSlot, score };
          }
          continue;
        }

        // 3. Mutual destruction (equal ATK): favorable if clearing a high-value threat or gaining On Fallen / Colossus value
        if (sim.defenderDefeated && sim.attackerDefeated) {
          const defThreat = defUnit.stats.atk + defUnit.stats.equippedRelicIds.length * 400;
          const myLoss = atkStats.atk + atkStats.equippedRelicIds.length * 400;
          const isLethalThreat = defUnit.stats.atk >= me.hp;
          if (
            isLethalThreat ||
            defThreat > myLoss ||
            hasOwnFallenBonus ||
            hasColossusBurn
          ) {
            const score =
              1500 +
              (defThreat - myLoss) +
              (isLethalThreat ? 2000 : 0) +
              (hasOwnFallenBonus ? 500 : 0) +
              extraBurn;
            if (!bestMove || score > bestMove.score) {
              bestMove = { attackerSlot: atkSlot, targetSlot: defSlot, score };
            }
          }
          continue;
        }

        // 4. Suicidal / recoil-only attack -> NEVER take (protects against Fortify +500 DEF traps!)
        continue;
      }

      // Face-down Concealed unit (identity unknown to AI!)
      // Attack cautiously: prefer higher-ATK attackers (>= 1600) or Piercing/Colossus or On Fallen units
      const cautiousThreshold = atkStats.hasOngoingPiercing ? 1500 : 1600;
      const canProbeSafely =
        atkStats.atk >= cautiousThreshold ||
        (atkStats.atk >= 1400 && me.hp > 1800) ||
        (hasOwnFallenBonus && atkStats.atk >= 1100 && me.hp > 1500);

      if (canProbeSafely) {
        const probeScore =
          800 +
          atkStats.atk +
          (atkStats.hasOngoingPiercing ? 400 : 0) +
          (hasColossusBurn ? 300 : 0);
        if (!bestMove || probeScore > bestMove.score) {
          bestMove = {
            attackerSlot: atkSlot,
            targetSlot: defSlot,
            score: probeScore,
          };
        }
      }
    }
  }

  if (!bestMove) {
    // Fallback to safe direct attack for CAN_ATTACK_DIRECTLY units when no favorable unit trade exists
    if (directAttacker) {
      return {
        type: 'DECLARE_ATTACK',
        playerId: aiId,
        attackerSlot: directAttacker.slot,
        targetSlot: null,
      };
    }
    return null;
  }
  return {
    type: 'DECLARE_ATTACK',
    playerId: aiId,
    attackerSlot: bestMove.attackerSlot,
    targetSlot: bestMove.targetSlot,
  };
}

function decideActionPhaseAction(
  view: SanitizedGameState,
  aiId: PlayerId,
): GameAction {
  const me = view.players[aiId];
  const opp = view.players[oppOf(aiId)];
  const emptyDeploySlots = getSanitizedEmptyDeploymentSlots(view, aiId);
  const emptyStratSlots = getSanitizedEmptyStrategySlots(view, aiId);
  const visibleEnemies = getVisibleEnemyUnits(view, aiId);
  const ownUnits = getOwnUnits(view, aiId);

  const spellsDisabled = isVisibleStrategyDisabled(view, aiId, 'SPELL');
  const concealLocked = hasVisibleAuraLock(view, 'NO_CONCEAL');

  // 1. Play beneficial Divine Intervention (Field) & Aura Spells first
  if (!spellsDisabled) {
    for (const h of me.hand) {
      if (!h.cardId) continue;
      const card = requireCardById(h.cardId);
      const eff = getEffectById(card.effectId);
      if (eff && eff.mode !== 'BLOCK') continue;
      if (card.category === 'Divine Intervention') {
        const currentFieldId = view.divineIntervention?.instance.cardId ?? null;
        if (currentFieldId !== card.id) {
          return {
            type: 'ACTIVATE_DIVINE_INTERVENTION',
            playerId: aiId,
            handInstanceId: h.instanceId,
          };
        }
      }
    }
  }
  if (!spellsDisabled && emptyStratSlots.length > 0) {
    const auraCards = me.hand
      .filter((h) => {
        if (!h.cardId) return false;
        const c = requireCardById(h.cardId);
        if (c.category !== 'Spell Card' || c.subtype !== 'Aura') return false;
        const eff = getEffectById(c.effectId);
        if (!eff || eff.mode !== 'BLOCK') return false;
        if (eff.cost?.kind === 'PAY_HP' && me.hp <= eff.cost.amount + 500) return false;
        return true;
      })
      .sort((a, b) => {
        const pa = getEffectById(requireCardById(a.cardId!).effectId)?.aiMeta.priority ?? 50;
        const pb = getEffectById(requireCardById(b.cardId!).effectId)?.aiMeta.priority ?? 50;
        return pb - pa;
      });
    if (auraCards.length > 0) {
      return {
        type: 'ACTIVATE_SPELL',
        playerId: aiId,
        handInstanceId: auraCards[0].instanceId,
        strategySlot: emptyStratSlots[0],
      };
    }
  }

  // 2. Evolve via any EVOLVE_SUMMON Spell when materials are available and Evolution pressures/beats board
  if (!spellsDisabled && emptyStratSlots.length > 0 && me.evolutionZone.length > 0) {
    const rite = me.hand.find(
      (c) => c.cardId !== null && isEvolveSpell(requireCardById(c.cardId)),
    );
    if (rite) {
      for (const evo of me.evolutionZone) {
        if (!evo.cardId) continue;
        const evoCard = requireCardById(evo.cardId);
        if (evoCard.category !== 'Evolved Unit') continue;

        const chosenMats: Array<{ instanceId: string; vacatedSlot?: ZoneSlotIndex }> = [];
        const usedIds = new Set<string>();
        let allFound = true;
        const boardFull = emptyDeploySlots.length === 0;
        let hasVacatedSlot = false;

        for (const matId of evoCard.materials) {
          const findHandMat = () =>
            me.hand.find(
              (c) =>
                c.cardId &&
                !usedIds.has(c.instanceId) &&
                requireCardById(c.cardId).id === matId,
            );
          const findFieldMat = (): { instanceId: string; slot: ZoneSlotIndex } | null => {
            for (const s of [0, 1, 2] as const) {
              const u = me.deploymentZones[s];
              if (
                u?.instance.cardId &&
                !usedIds.has(u.instance.instanceId) &&
                requireCardById(u.instance.cardId).id === matId
              ) {
                return { instanceId: u.instance.instanceId, slot: s };
              }
            }
            return null;
          };

          // When all 3 Deployment Zones are full and no slot is vacated yet, pick a field material first!
          if (boardFull && !hasVacatedSlot) {
            const fieldMatch = findFieldMat();
            if (fieldMatch) {
              usedIds.add(fieldMatch.instanceId);
              chosenMats.push({
                instanceId: fieldMatch.instanceId,
                vacatedSlot: fieldMatch.slot,
              });
              hasVacatedSlot = true;
              continue;
            }
            const handMat = findHandMat();
            if (handMat) {
              usedIds.add(handMat.instanceId);
              chosenMats.push({ instanceId: handMat.instanceId });
              continue;
            }
            allFound = false;
            break;
          }

          // Otherwise prefer hand material first to preserve field presence
          const handMat = findHandMat();
          if (handMat) {
            usedIds.add(handMat.instanceId);
            chosenMats.push({ instanceId: handMat.instanceId });
            continue;
          }
          const fieldMatch = findFieldMat();
          if (fieldMatch) {
            usedIds.add(fieldMatch.instanceId);
            chosenMats.push({
              instanceId: fieldMatch.instanceId,
              vacatedSlot: fieldMatch.slot,
            });
            hasVacatedSlot = true;
            continue;
          }
          allFound = false;
          break;
        }

        if (allFound) {
          const vacated = chosenMats
            .map((m) => m.vacatedSlot)
            .filter((s): s is ZoneSlotIndex => s !== undefined);
          const targetDeploySlot = emptyDeploySlots[0] ?? vacated[0];
          if (targetDeploySlot !== undefined) {
            const est = estimateCardFieldStats(view, evoCard);
            const enemyMaxAtk = visibleEnemies.reduce(
              (m, e) => Math.max(m, e.unit.stats?.atk ?? 0),
              0,
            );
            // Evolve if boss beats or matches/pressures the enemy board (2700-2800 almost always does!)
            if (est.atk >= enemyMaxAtk - 200 || visibleEnemies.length === 0) {
              return {
                type: 'ACTIVATE_SPELL',
                playerId: aiId,
                handInstanceId: rite.instanceId,
                strategySlot: emptyStratSlots[0],
                evolutionInstanceId: evo.instanceId,
                materialInstanceIds: chosenMats.map((m) => m.instanceId),
                targetDeploymentSlot: targetDeploySlot,
                evolveStance: 'ATTACK',
              };
            }
          }
        }
      }
    }
  }

  // 3. Use 1-per-turn Standard Deployment smartly (Promote vs Deploy vs Conceal)
  if (!view.standardDeploymentUsedThisTurn) {
    // 3a. Evaluate Promotion into Lv 5-8 bosses
    const promoCandidates: Array<{
      handInstanceId: string;
      card: UnitCard;
      required: number;
      estAtk: number;
    }> = [];
    for (const h of me.hand) {
      if (!h.cardId) continue;
      const card = requireCardById(h.cardId);
      if (isUnitCard(card) && card.deckZone === 'Reserve Zone') {
        const req = getRequiredSacrifices(card.level);
        if (req > 0 && ownUnits.length >= req) {
          const est = estimateCardFieldStats(view, card);
          promoCandidates.push({
            handInstanceId: h.instanceId,
            card,
            required: req,
            estAtk: est.atk,
          });
        }
      }
    }

    if (promoCandidates.length > 0) {
      promoCandidates.sort((a, b) => b.estAtk - a.estAtk);
      const bestBoss = promoCandidates[0];

      // Rank our own units from weakest/best sacrifice to strongest
      const rankedSacrifices = [...ownUnits].sort((a, b) => {
        const atkA = a.unit.stats?.atk ?? 0;
        const atkB = b.unit.stats?.atk ?? 0;
        const relicPenaltyA = (a.unit.stats?.equippedRelicIds.length ?? 0) * 600;
        const relicPenaltyB = (b.unit.stats?.equippedRelicIds.length ?? 0) * 600;
        const fallenBonusA =
          a.unit.instance.cardId &&
          hasPlayableOnFallen(requireCardById(a.unit.instance.cardId))
            ? -500
            : 0;
        const fallenBonusB =
          b.unit.instance.cardId &&
          hasPlayableOnFallen(requireCardById(b.unit.instance.cardId))
            ? -500
            : 0;
        return (
          atkA + relicPenaltyA + fallenBonusA - (atkB + relicPenaltyB + fallenBonusB)
        );
      });

      const chosenSacs = rankedSacrifices.slice(0, bestBoss.required);
      const maxSacAtk = chosenSacs.reduce(
        (m, s) => Math.max(m, s.unit.stats?.atk ?? 0),
        0,
      );
      const sumSacAtk = chosenSacs.reduce(
        (sum, s) => sum + (s.unit.stats?.atk ?? 0),
        0,
      );
      const enemyThreat = highestVisibleEnemyAtkAgainst(
        view,
        aiId,
        bestBoss.card.affinityIndex,
      );
      const safeUpgrade =
        bestBoss.estAtk >= maxSacAtk + 300 &&
        (bestBoss.required === 1 || bestBoss.estAtk >= enemyThreat || sumSacAtk < bestBoss.estAtk + 400);

      if (safeUpgrade) {
        const sacSlots = chosenSacs.map((s) => s.slot);
        const targetSlot = emptyDeploySlots[0] ?? sacSlots[0];
        return {
          type: 'PROMOTE_UNIT',
          playerId: aiId,
          handInstanceId: bestBoss.handInstanceId,
          sacrificeSlots: sacSlots,
          targetSlot,
          stance: 'ATTACK',
        };
      }
    }

    // 3b. Lv 1-4 Deploy vs Conceal
    if (emptyDeploySlots.length > 0) {
      const lv4Units: Array<{
        handInstanceId: string;
        card: UnitCard;
        estAtk: number;
        estDef: number;
      }> = [];
      for (const h of me.hand) {
        if (!h.cardId) continue;
        const card = requireCardById(h.cardId);
        if (
          isUnitCard(card) &&
          card.deckZone === 'Reserve Zone' &&
          card.level <= 4
        ) {
          const est = estimateCardFieldStats(view, card);
          lv4Units.push({
            handInstanceId: h.instanceId,
            card,
            estAtk: est.atk,
            estDef: est.def,
          });
        }
      }

      if (lv4Units.length > 0) {
        const targetSlot = emptyDeploySlots[0];
        const oppHasSetBackrow = opp.strategyZones.some((s) => s && !s.faceUp);
        const oppHasAttackUnit = visibleEnemies.some(
          (e) => e.unit.stance === 'ATTACK',
        );

        // Score each candidate for face-up Attack Deploy
        const scoredDeploy = lv4Units.map((u) => {
          let bestBreakBonus = 0;
          for (const e of visibleEnemies) {
            if (
              e.unit.stats &&
              hasElementalAdvantage(u.card.affinityIndex, e.unit.stats.affinityIndex)
            ) {
              bestBreakBonus = 300;
              break;
            }
          }
          let effectBonus = 0;
          const uEff = getEffectById(u.card.effectId);
          if (uEff && uEff.mode === 'BLOCK' && u.card.subtype === 'On Deploy') {
            if (
              oppHasSetBackrow &&
              uEff.steps.some(
                (st) =>
                  (st.action === 'RETURN_TO_HAND' ||
                    st.action === 'DESTROY_BACKROW') &&
                  st.target === 'ENEMY_SET_STRATEGY',
              )
            ) {
              effectBonus += 450;
            }
            if (
              oppHasAttackUnit &&
              uEff.steps.some(
                (st) =>
                  st.action === 'SWITCH_STANCE' && st.target === 'ENEMY_UNIT',
              )
            ) {
              effectBonus += 350;
            }
          }
          if (u.card.subtype === 'On Reveal') {
            effectBonus -= 900; // Prefer concealing On Reveal units!
          }
          const enemyThreat = highestVisibleEnemyAtkAgainst(
            view,
            aiId,
            u.card.affinityIndex,
          );
          const effectiveOffense = u.estAtk + bestBreakBonus;
          return {
            ...u,
            effectiveOffense,
            enemyThreat,
            deployScore: effectiveOffense + effectBonus,
          };
        });
        scoredDeploy.sort((a, b) => b.deployScore - a.deployScore);
        const bestAttacker = scoredDeploy[0];

        // Best Conceal candidate: On Reveal unit or high-DEF wall (DEF >= 1500 & DEF > ATK)
        const concealCandidates = [...lv4Units].sort((a, b) => {
          const scoreA =
            a.estDef +
            (a.card.subtype === 'On Reveal' ? 500 : 0) +
            (hasPlayableOnFallen(a.card) ? 200 : 0);
          const scoreB =
            b.estDef +
            (b.card.subtype === 'On Reveal' ? 500 : 0) +
            (hasPlayableOnFallen(b.card) ? 200 : 0);
          return scoreB - scoreA;
        });
        const bestConceal = concealCandidates[0];

        // Decide Conceal vs Deploy:
        // 1. On Turn 1 going first: Conceal On Reveal unit or high-DEF wall (DEF >= 1900)
        const isTurn1Defensive =
          view.turnNumber === 1 &&
          (bestConceal.card.subtype === 'On Reveal' ||
            (bestConceal.estDef >= 1900 && bestConceal.estDef > bestConceal.estAtk));

        // 2. Player controls a stronger attacker than our best deployable Lv 1-4 unit
        const threatenedByStrongerEnemy =
          visibleEnemies.length > 0 &&
          bestAttacker.effectiveOffense < bestAttacker.enemyThreat;

        // 3. Best available card is an On Reveal / low-ATK wall (ATK <= 1000) and not lethal direct
        const onlyWallOrReveal =
          bestAttacker.estAtk <= 1000 &&
          !(getAllEnemyUnits(view, aiId).length === 0 && bestAttacker.estAtk >= opp.hp);

        if (
          !concealLocked &&
          (isTurn1Defensive || threatenedByStrongerEnemy || onlyWallOrReveal)
        ) {
          return {
            type: 'CONCEAL_UNIT',
            playerId: aiId,
            handInstanceId: bestConceal.handInstanceId,
            slot: targetSlot,
          };
        }

        return {
          type: 'DEPLOY_UNIT',
          playerId: aiId,
          handInstanceId: bestAttacker.handInstanceId,
          slot: targetSlot,
        };
      }
    }
  }

  // 4. Instant Spells — unified generic block + aiMeta pipeline (removal, burn + backrow break, draw, heal, discard, etc.)
  if (!spellsDisabled && emptyStratSlots.length > 0) {
    const instantSpells = me.hand
      .map((h) => {
        if (!h.cardId) return null;
        const c = requireCardById(h.cardId);
        if (c.category !== 'Spell Card' || c.subtype !== 'Instant') return null;
        const eff = getEffectById(c.effectId);
        if (!eff || eff.mode !== 'BLOCK' || eff.trigger !== 'INSTANT') return null;
        if (eff.steps.some((s) => s.action === 'EVOLVE_SUMMON')) return null;
        if (eff.cost?.kind === 'PAY_HP' && me.hp <= eff.cost.amount + 500) return null;
        if (eff.cost?.kind === 'DISCARD_SELF' && me.hand.length - 1 < eff.cost.count) {
          return null;
        }
        return { inst: h, card: c, eff };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.eff.aiMeta.priority - a.eff.aiMeta.priority);

    for (const { inst, eff } of instantSpells) {
      const first = eff.steps[0];
      if (!first) continue;

      // Check if any step (Step 1 or Step 2) requires/supports DESTROY_BACKROW
      const backrowStep = eff.steps.find((s) => s.action === 'DESTROY_BACKROW');
      if (backrowStep && backrowStep.action === 'DESTROY_BACKROW') {
        const burnStep = eff.steps.find(
          (s) => s.action === 'DEAL_EFFECT_DAMAGE' && s.target === 'OPPONENT',
        );
        const burnAmt =
          burnStep && burnStep.action === 'DEAL_EFFECT_DAMAGE' ? burnStep.amount : 0;

        const oppBackrow: ZoneSlotIndex[] = [];
        const ownBackrow: ZoneSlotIndex[] = [];
        for (const s of [0, 1, 2] as const) {
          const oSt = opp.strategyZones[s];
          if (oSt) {
            if (backrowStep.target === 'ENEMY_SET_STRATEGY') {
              if (!oSt.faceUp) oppBackrow.push(s);
            } else if (oSt.faceUp && oSt.instance.cardId) {
              const oc = requireCardById(oSt.instance.cardId);
              if (
                oc.category === 'Spell Card' &&
                (oc.subtype === 'Aura' || oc.subtype === 'Relic / Gear')
              ) {
                oppBackrow.push(s);
              }
            }
          }
          if (backrowStep.target === 'ANY_FACEUP_AURA_OR_RELIC') {
            const mSt = me.strategyZones[s];
            if (mSt && mSt.faceUp && mSt.instance.cardId) {
              const mc = requireCardById(mSt.instance.cardId);
              if (
                mc.category === 'Spell Card' &&
                (mc.subtype === 'Aura' || mc.subtype === 'Relic / Gear')
              ) {
                ownBackrow.push(s);
              }
            }
          }
        }

        if (oppBackrow.length > 0) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
            targetStrategyOwner: oppOf(aiId),
            targetStrategySlot: oppBackrow[0],
          };
        }
        if (ownBackrow.length === 0 && backrowStep.skipIfNoTarget && burnAmt > 0) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
          };
        }
        // Even if only own Relic/Aura exists, cast if burn is lethal!
        if (ownBackrow.length > 0 && burnAmt > 0 && opp.hp <= burnAmt) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
            targetStrategyOwner: aiId,
            targetStrategySlot: ownBackrow[0],
          };
        }
        continue;
      }

      if (first.action === 'DEAL_EFFECT_DAMAGE' && first.target === 'OPPONENT') {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
      if (first.action === 'HEAL_HP' && first.target === 'SELF') {
        if (me.hp <= 3600 || eff.aiMeta.priority >= 70) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
          };
        }
        continue;
      }
      if (first.action === 'DRAW_CARDS' && first.target === 'SELF') {
        if (me.reserveCount >= first.count + 1) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
          };
        }
        continue;
      }
      if (first.action === 'DISCARD') {
        if (
          (first.discardMode === 'OPPONENT_BLIND' ||
            first.discardMode === 'OPPONENT_REVEALED') &&
          opp.hand.length > 0
        ) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
          };
        }
        continue;
      }
      if (first.action === 'DESTROY_UNIT') {
        const scope = first.targetScope ?? 'SINGLE';
        if (first.cost?.type === 'SACRIFICE_OWN_X') {
          continue;
        }
        if (scope === 'ALL_ENEMY' || scope === 'LOWEST_ATK') {
          if (getAllEnemyUnits(view, aiId).length > 0) {
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
            };
          }
          continue;
        }
        if (scope === 'ALL') {
          if (getAllEnemyUnits(view, aiId).length > ownUnits.length) {
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
            };
          }
          continue;
        }
        if (first.filter === 'CONCEALED') {
          const concealedTargets = getAllEnemyUnits(view, aiId).filter(
            (e) => !e.unit.faceUp,
          );
          if (concealedTargets.length > 0) {
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
              targetPlayer: oppOf(aiId),
              targetSlot: concealedTargets[0].slot,
            };
          }
          continue;
        }
        const targets = visibleEnemies
          .filter((e) => {
            if (!e.unit.stats) return false;
            if (first.maxDef !== undefined && e.unit.stats.def > first.maxDef) return false;
            if (first.minAtk !== undefined && e.unit.stats.atk < first.minAtk) return false;
            if (first.maxAtk !== undefined && e.unit.stats.atk > first.maxAtk) return false;
            if (
              first.affinityIndices &&
              first.affinityIndices.length > 0 &&
              !first.affinityIndices.includes(e.unit.stats.affinityIndex)
            ) {
              return false;
            }
            return true;
          })
          .sort((a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0));
        if (targets.length > 0) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
            targetPlayer: oppOf(aiId),
            targetSlot: targets[0].slot,
          };
        }
        continue;
      }
      if (first.action === 'FORCE_CONCEAL' && first.target !== 'SELF') {
        if (visibleEnemies.length > 0) {
          const biggest = [...visibleEnemies].sort(
            (a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0),
          )[0];
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
            targetPlayer: oppOf(aiId),
            targetSlot: biggest.slot,
          };
        }
        continue;
      }
      if (first.action === 'TAKE_CONTROL') {
        if (
          me.deploymentZones.some((u) => u === null) &&
          visibleEnemies.length > 0
        ) {
          const biggest = [...visibleEnemies].sort(
            (a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0),
          )[0];
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
            targetPlayer: oppOf(aiId),
            targetSlot: biggest.slot,
          };
        }
        continue;
      }
      if (first.action === 'REVEAL_ALL' && getAllEnemyUnits(view, aiId).some((e) => !e.unit.faceUp)) {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
      if (first.action === 'MILL_RESERVE' && first.target === 'OPPONENT' && opp.reserveCount > 0) {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
      if (first.action === 'DRAW_TO_COUNT' && first.target === 'SELF' && me.hand.length - 1 < first.targetHandSize && me.reserveCount >= first.targetHandSize) {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
      if (first.action === 'MODAL_CHOICE') {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
      if (
        (first.action === 'RETURN_TO_HAND' || first.action === 'EXILE_TO_VOID') &&
        first.target === 'ENEMY_UNIT'
      ) {
        const pool = first.faceUpOnly ? visibleEnemies : getAllEnemyUnits(view, aiId);
        if (pool.length > 0) {
          const sorted = [...pool].sort(
            (a, b) => (b.unit.stats?.atk ?? 1000) - (a.unit.stats?.atk ?? 1000),
          );
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
            targetPlayer: oppOf(aiId),
            targetSlot: sorted[0].slot,
          };
        }
        continue;
      }
      if (
        first.action === 'MODIFY_STATS' &&
        first.duration === 'UNTIL_END_OF_TURN'
      ) {
        if (first.target === 'OWN_UNITS' && ownUnits.some((u) => u.unit.faceUp)) {
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
          };
        }
        if (first.target === 'ALLY_UNIT') {
          const allies = ownUnits
            .filter((u) => u.unit.faceUp && u.unit.stats)
            .sort((a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0));
          if (allies.length > 0) {
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
              targetPlayer: aiId,
              targetSlot: allies[0].slot,
            };
          }
        }
        if (first.target === 'ENEMY_UNIT' && visibleEnemies.length > 0) {
          const biggest = [...visibleEnemies].sort(
            (a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0),
          )[0];
          return {
            type: 'ACTIVATE_SPELL',
            playerId: aiId,
            handInstanceId: inst.instanceId,
            strategySlot: emptyStratSlots[0],
            targetPlayer: oppOf(aiId),
            targetSlot: biggest.slot,
          };
        }
        continue;
      }
      if (first.action === 'RECOVER_FROM_FALLEN' && me.fallenZone.length > 0) {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
      if (first.action === 'SEARCH_RESERVE' && me.reserveCount > 0) {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
      if (
        first.action === 'SHUFFLE_HAND_REDRAW' &&
        me.hand.length >= 2 &&
        me.reserveCount >= 4 &&
        ownUnits.length === 0
      ) {
        return {
          type: 'ACTIVATE_SPELL',
          playerId: aiId,
          handInstanceId: inst.instanceId,
          strategySlot: emptyStratSlots[0],
        };
      }
    }

    // 5. Equip Relic / Gear Spells via generic stat-delta + aiMeta inspection
    const faceUpAllies = ownUnits.filter((u) => u.unit.faceUp && u.unit.stats);
    if (faceUpAllies.length > 0 || visibleEnemies.length > 0) {
      const relicSpells = me.hand
        .map((c) => {
          if (!c.cardId) return null;
          const card = requireCardById(c.cardId);
          if (card.category !== 'Spell Card' || card.subtype !== 'Relic / Gear') {
            return null;
          }
          const eff = getEffectById(card.effectId);
          if (!eff || eff.mode !== 'BLOCK' || eff.trigger !== 'RELIC') return null;
          if (eff.cost?.kind === 'PAY_HP' && me.hp <= eff.cost.amount + 500) {
            return null;
          }
          return { inst: c, eff };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.eff.aiMeta.priority - a.eff.aiMeta.priority);

      for (const { inst, eff } of relicSpells) {
        const isRelicSteal = eff.steps.some((s) => s.action === 'RELIC_STEAL');
        if (isRelicSteal) {
          if (emptyDeploySlots.length > 0 && visibleEnemies.length > 0) {
            const bestEnemy = [...visibleEnemies].sort(
              (a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0),
            )[0];
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
              targetPlayer: oppOf(aiId),
              targetSlot: bestEnemy.slot,
            };
          }
          continue;
        }

        const modStep = eff.steps.find((s) => s.action === 'MODIFY_STATS');
        const atkDelta =
          modStep && modStep.action === 'MODIFY_STATS' ? modStep.atkDelta : 0;
        const defDelta =
          modStep && modStep.action === 'MODIFY_STATS' ? modStep.defDelta : 0;

        // ER-45: Hostile debuff Relics equip to strongest visible enemy unit
        if (atkDelta < 0 && defDelta <= 0) {
          if (visibleEnemies.length > 0) {
            const bestEnemy = [...visibleEnemies].sort(
              (a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0),
            )[0];
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
              targetPlayer: oppOf(aiId),
              targetSlot: bestEnemy.slot,
            };
          }
          continue;
        }

        if (faceUpAllies.length === 0) continue;

        if (atkDelta > defDelta) {
          // Aggressive Relic: equip to highest-ATK unit currently in Attack Stance
          const bestAtkAlly = [...faceUpAllies].sort(
            (a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0),
          )[0];
          if (bestAtkAlly && bestAtkAlly.unit.stance === 'ATTACK') {
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
              targetPlayer: aiId,
              targetSlot: bestAtkAlly.slot,
            };
          }
        } else {
          // Defensive/balanced Relic: equip to strongest frontline combat unit or high-DEF wall
          const bestTarget = [...faceUpAllies].sort((a, b) => {
            const sa = a.unit.stats!;
            const sb = b.unit.stats!;
            const valA = a.unit.stance === 'ATTACK' ? sa.atk : sa.def + 200;
            const valB = b.unit.stance === 'ATTACK' ? sb.atk : sb.def + 200;
            return valB - valA;
          })[0];
          if (bestTarget) {
            return {
              type: 'ACTIVATE_SPELL',
              playerId: aiId,
              handInstanceId: inst.instanceId,
              strategySlot: emptyStratSlots[0],
              targetPlayer: aiId,
              targetSlot: bestTarget.slot,
            };
          }
        }
      }
    }
  }

  // 6. Activate `Active (Once per turn)` Unit Effects via generic block + aiMeta pipeline
  for (const { slot, unit } of ownUnits) {
    if (!unit.faceUp || !unit.instance.cardId) continue;
    const card = requireCardById(unit.instance.cardId);
    if (view.usedEffectNamesThisTurn[aiId].includes(card.name)) continue;

    const eff = getEffectById(card.effectId);
    if (
      eff &&
      eff.mode === 'BLOCK' &&
      eff.trigger === 'ACTIVE_OPT' &&
      card.subtype === 'Active (Once per turn)'
    ) {
      if (eff.cost?.kind === 'PAY_HP' && me.hp <= eff.cost.amount + 500) continue;
      if (eff.cost?.kind === 'DISCARD_SELF' && me.hand.length < eff.cost.count) continue;
      const first = eff.steps[0];
      if (!first) continue;

      if (
        first.action === 'DEAL_EFFECT_DAMAGE' ||
        (first.action === 'HEAL_HP' && me.hp <= 3600) ||
        (first.action === 'DRAW_CARDS' && me.reserveCount >= first.count + 1)
      ) {
        return { type: 'ACTIVATE_UNIT_EFFECT', playerId: aiId, slot };
      }
      if (
        first.action === 'MODIFY_STATS' &&
        first.duration === 'UNTIL_END_OF_TURN'
      ) {
        if (first.target === 'ENEMY_UNIT' && visibleEnemies.length > 0) {
          const biggest = [...visibleEnemies].sort(
            (a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0),
          )[0];
          return {
            type: 'ACTIVATE_UNIT_EFFECT',
            playerId: aiId,
            slot,
            targetPlayer: oppOf(aiId),
            targetSlot: biggest.slot,
          };
        }
        if (first.target === 'ALLY_UNIT' || first.target === 'OTHER_ALLY_UNIT') {
          const allies = ownUnits
            .filter(
              (a) =>
                a.unit.faceUp &&
                a.unit.stats &&
                (first.target !== 'OTHER_ALLY_UNIT' || a.slot !== slot) &&
                (!first.affinityIndices ||
                  first.affinityIndices.length === 0 ||
                  first.affinityIndices.includes(a.unit.stats.affinityIndex)),
            )
            .sort((a, b) => {
              const aAtk =
                a.unit.stance === 'ATTACK'
                  ? a.unit.stats!.atk + 500
                  : a.unit.stats!.atk;
              const bAtk =
                b.unit.stance === 'ATTACK'
                  ? b.unit.stats!.atk + 500
                  : b.unit.stats!.atk;
              return bAtk - aAtk;
            });
          if (allies.length > 0) {
            return {
              type: 'ACTIVATE_UNIT_EFFECT',
              playerId: aiId,
              slot,
              targetPlayer: aiId,
              targetSlot: allies[0].slot,
            };
          }
        }
      }
      if (first.action === 'DESTROY_UNIT') {
        if (first.filter === 'CONCEALED') {
          const concealedTargets = getAllEnemyUnits(view, aiId).filter(
            (e) => !e.unit.faceUp,
          );
          if (concealedTargets.length > 0) {
            return {
              type: 'ACTIVATE_UNIT_EFFECT',
              playerId: aiId,
              slot,
              targetPlayer: oppOf(aiId),
              targetSlot: concealedTargets[0].slot,
            };
          }
          continue;
        }
        if (visibleEnemies.length === 0) continue;
        const targets = visibleEnemies
          .filter((e) => {
            if (!e.unit.stats) return false;
            if (first.maxDef !== undefined && e.unit.stats.def > first.maxDef) return false;
            if (first.minAtk !== undefined && e.unit.stats.atk < first.minAtk) return false;
            return true;
          })
          .sort((a, b) => (b.unit.stats?.atk ?? 0) - (a.unit.stats?.atk ?? 0));
        if (targets.length > 0) {
          return {
            type: 'ACTIVATE_UNIT_EFFECT',
            playerId: aiId,
            slot,
            targetPlayer: oppOf(aiId),
            targetSlot: targets[0].slot,
          };
        }
      }
    }
  }

  // 7. Manual Stance Switching (Fortify-aware & safe Concealed flips)
  for (const { slot, unit } of ownUnits) {
    if (
      unit.enteredTurn === view.turnNumber ||
      unit.stanceChangedThisTurn ||
      unit.hasAttackedThisTurn
    ) {
      continue;
    }
    if (!unit.stats || !unit.instance.cardId) continue;
    const card = requireCardById(unit.instance.cardId);
    const enemyThreat = highestVisibleEnemyAtkAgainst(
      view,
      aiId,
      unit.stats.affinityIndex,
    );

    // 7a. Flip Concealed unit face-up when safe or to trigger an On Reveal draw unit
    if (!unit.faceUp) {
      const postFlipAtk = unit.revealedStats?.atk ?? unit.stats.atk;
      const isRevealDraw = isRevealDrawUnit(card);
      const coastClearForFlip =
        (isRevealDraw && me.reserveCount >= 2 && enemyThreat <= 1500) ||
        (postFlipAtk >= 1400 &&
          (visibleEnemies.length === 0 || postFlipAtk >= enemyThreat));
      if (coastClearForFlip) {
        return { type: 'SWITCH_STANCE', playerId: aiId, slot };
      }
      continue;
    }

    // 7b. Switch face-up DEFENSE -> ATTACK when safe to attack & deal damage
    if (unit.stance === 'DEFENSE') {
      const canBeatVisibleEnemy = visibleEnemies.some((e) => {
        const sim = simulateVisibleCombat(
          unit.stats!.atk,
          unit.stats!.affinityIndex,
          unit.stats!.hasOngoingPiercing,
          e.unit,
        );
        return sim !== null && sim.defenderDefeated && !sim.attackerDefeated;
      });
      const safeToAttackDirect =
        getAllEnemyUnits(view, aiId).length === 0 && unit.stats.atk >= 1200;
      if (
        view.turnNumber > 1 &&
        (safeToAttackDirect || (canBeatVisibleEnemy && unit.stats.atk >= enemyThreat))
      ) {
        return { type: 'SWITCH_STANCE', playerId: aiId, slot };
      }
      continue;
    }

    // 7c. Switch face-up ATTACK -> DEFENSE to trigger Fortify (+500 DEF) or protect a weaker unit!
    if (unit.stance === 'ATTACK' && visibleEnemies.length > 0) {
      // Check if an enemy Attack unit threatens this unit AND we can Fortify or survive better in Defense
      const threateningEnemy = visibleEnemies.find((e) => {
        if (!e.unit.stats) return false;
        const simAtk = simulateVisibleCombat(
          e.unit.stats.atk,
          e.unit.stats.affinityIndex,
          e.unit.stats.hasOngoingPiercing,
          unit,
        );
        return simAtk !== null && simAtk.defenderDefeated;
      });

      if (threateningEnemy && threateningEnemy.unit.stats) {
        // Compute our DEF if switched to Defense (including Fortify +500 if we beat enemy affinity!)
        const fortifyBonus = hasElementalAdvantage(
          unit.stats.affinityIndex,
          threateningEnemy.unit.stats.affinityIndex,
        )
          ? 500
          : 0;
        const effectiveDefInDefense = unit.stats.def + fortifyBonus;
        const canWeBeatAnyEnemy = visibleEnemies.some((e) => {
          const sim = simulateVisibleCombat(
            unit.stats!.atk,
            unit.stats!.affinityIndex,
            unit.stats!.hasOngoingPiercing,
            e.unit,
          );
          return sim !== null && sim.defenderDefeated && !sim.attackerDefeated;
        });

        if (
          !canWeBeatAnyEnemy &&
          (effectiveDefInDefense >= threateningEnemy.unit.stats.atk ||
            fortifyBonus > 0 ||
            unit.stats.def > unit.stats.atk)
        ) {
          return { type: 'SWITCH_STANCE', playerId: aiId, slot };
        }
      }
    }
  }

  // 8. Set Trap Cards face-down in empty Strategy Zones before Combat
  if (emptyStratSlots.length > 0) {
    const trapInHand = me.hand.find(
      (c) => c.cardId && requireCardById(c.cardId).category === 'Trap Card',
    );
    if (trapInHand) {
      return {
        type: 'SET_TRAP',
        playerId: aiId,
        handInstanceId: trapInHand.instanceId,
        strategySlot: emptyStratSlots[0],
      };
    }
  }

  // 9. Enter Combat Phase if Turn > 1 and at least one favorable attack exists
  if (view.turnNumber > 1 && chooseBestCombatAction(view, aiId) !== null) {
    return { type: 'ENTER_COMBAT', playerId: aiId };
  }

  return { type: 'END_TURN', playerId: aiId };
}

/**
 * Pure deterministic AI entry point consuming ONLY a sanitized player view.
 * Guaranteed to never read hidden opponent hand cards, Concealed units, or Set Traps.
 */
export function decideBotActionFromView(
  view: SanitizedGameState,
): GameAction {
  const aiId = view.viewerId;

  if (view.pendingPrompt && view.pendingPrompt.playerId === aiId) {
    return decidePromptAction(view, aiId);
  }

  if (view.phase === 'DRAW') {
    return { type: 'DRAW_CARD', playerId: aiId };
  }

  if (view.phase === 'ACTION') {
    return decideActionPhaseAction(view, aiId);
  }

  if (view.phase === 'COMBAT') {
    const attack = chooseBestCombatAction(view, aiId);
    if (attack) return attack;
    return { type: 'END_TURN', playerId: aiId };
  }

  return { type: 'END_TURN', playerId: aiId };
}

/**
 * Top-level headless AI controller: immediately sanitizes `state` for `aiPlayerId`
 * before running any decision logic, guaranteeing strict anti-cheat isolation.
 */
export function chooseBotAction(
  state: GameState,
  aiPlayerId: PlayerId,
): GameAction {
  const sanitized = sanitizeGameStateForPlayer(state, aiPlayerId);
  return decideBotActionFromView(sanitized);
}

/**
 * Formats a concise human-readable toast description for an AI action on portrait screens.
 */
export function describeBotAction(
  stateBefore: GameState,
  action: GameAction,
): string {
  const ai = stateBefore.players[action.playerId];
  switch (action.type) {
    case 'DRAW_CARD':
      return `${ai.name} drew a card`;
    case 'DEPLOY_UNIT': {
      const inst = ai.hand.find((c) => c.instanceId === action.handInstanceId);
      const name = inst ? requireCardById(inst.cardId).name : 'a unit';
      return `${ai.name} Deployed ${name}`;
    }
    case 'CONCEAL_UNIT':
      return `${ai.name} Concealed a unit face-down`;
    case 'PROMOTE_UNIT': {
      const inst = ai.hand.find((c) => c.instanceId === action.handInstanceId);
      const name = inst ? requireCardById(inst.cardId).name : 'a boss';
      return `${ai.name} Promoted ${name}!`;
    }
    case 'SPECIAL_DEPLOY_TO_OPPONENT': {
      const inst = ai.hand.find((c) => c.instanceId === action.handInstanceId);
      const name = inst ? requireCardById(inst.cardId).name : 'a boss';
      return `${ai.name} Special Deployed ${name} to opponent's Unit Zone!`;
    }
    case 'SWITCH_STANCE': {
      const u = ai.deploymentZones[action.slot];
      const name = u ? requireCardById(u.instance.cardId).name : 'a unit';
      return u && !u.faceUp
        ? `${ai.name} flipped ${name} face-up!`
        : `${ai.name} switched ${name}'s stance`;
    }
    case 'SET_TRAP':
      return `${ai.name} Set a card in Strategy Zone`;
    case 'ACTIVATE_SPELL': {
      const inst = ai.hand.find((c) => c.instanceId === action.handInstanceId);
      const name = inst ? requireCardById(inst.cardId).name : 'a Spell';
      return `${ai.name} activated ${name}!`;
    }
    case 'ACTIVATE_DIVINE_INTERVENTION': {
      const inst = ai.hand.find((c) => c.instanceId === action.handInstanceId);
      const name = inst ? requireCardById(inst.cardId).name : 'a Field';
      return `${ai.name} invoked ${name}!`;
    }
    case 'ACTIVATE_UNIT_EFFECT': {
      const u = ai.deploymentZones[action.slot];
      const name = u ? requireCardById(u.instance.cardId).name : 'Unit';
      return `${ai.name} activated ${name}'s effect!`;
    }
    case 'ENTER_COMBAT':
      return `${ai.name} entered Combat Phase`;
    case 'DECLARE_ATTACK': {
      const u = ai.deploymentZones[action.attackerSlot];
      const name = u ? requireCardById(u.instance.cardId).name : 'Unit';
      return action.targetSlot === null
        ? `${ai.name}'s ${name} attacks directly!`
        : `${ai.name}'s ${name} declares an attack!`;
    }
    case 'ACTIVATE_TRAP': {
      const st = ai.strategyZones[action.strategySlot];
      const name = st ? requireCardById(st.instance.cardId).name : 'a Trap';
      return `${ai.name} triggered ${name}!`;
    }
    case 'PASS_CLASH':
      return `${ai.name} passed priority`;
    case 'RESOLVE_PROMPT':
      return `${ai.name} resolved effect choice`;
    case 'END_TURN':
      return `${ai.name} ended their turn`;
  }
}

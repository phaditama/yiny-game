import { getEffectById, isUnitCard, requireCardById } from '../data';
import type {
  AffinityIndex,
  CardDefinition,
  EffectDefinition,
  EffectStep,
  TagIndex,
} from '../data/types';
import {
  findFirstOpenUnitSlot,
  hasActiveAuraLock,
  isUnitFragileIfTargeted,
  tryConsumeDestructionProtection,
} from './auraRules';
import {
  allocateId,
  applyDamage,
  applyHeal,
  applySimultaneousEffectDamage,
  drawOneCard,
  findUnitByInstanceId,
  forceConcealDeployedUnit,
  hasUsedEffectThisTurn,
  markEffectUsedThisTurn,
  opponentOf,
  payHpCost,
  pushEvent,
  returnDeployedUnitToHand,
  returnUnitStolenByRelic,
  sendDeployedUnitToFallen,
  sendDeployedUnitToVoid,
  shuffleReserveZone,
} from './helpers';
import { computeUnitStats } from './stats';
import type {
  ClashLink,
  DeployedUnit,
  DiscardEffectSpec,
  GameAction,
  GameState,
  PlayerId,
  ZoneSlotIndex,
} from './types';
import { EngineError } from './types';

export interface SpellTargetCandidate {
  playerId: PlayerId;
  slot: ZoneSlotIndex;
}

export interface SpellTargetSpec {
  kind:
    | 'NONE'
    | 'EVOLVE'
    | 'UNIT'
    | 'BACKROW'
    | 'UNIMPLEMENTED';
  required: boolean;
  unitTargets: SpellTargetCandidate[];
  backrowTargets: Array<{ owner: PlayerId; slot: ZoneSlotIndex }>;
  reason?: string;
}

export interface ActiveUnitTargetSpec {
  canActivate: boolean;
  requiresTarget: boolean;
  targets: SpellTargetCandidate[];
  reason?: string;
}

/**
 * Checks whether a deployed unit satisfies optional card/stat filters.
 */
export function matchesUnitStepFilter(
  state: GameState,
  owner: PlayerId,
  unit: DeployedUnit,
  filter: {
    faceUpOnly?: boolean;
    filter?: 'ANY' | 'CONCEALED' | 'FACE_UP';
    affinityIndices?: AffinityIndex[];
    tagIndices?: TagIndex[];
    stanceFilter?: 'ATTACK' | 'DEFENSE' | 'ANY';
    maxDef?: number;
    minAtk?: number;
    maxAtk?: number;
  },
): boolean {
  if (filter.filter === 'CONCEALED' && unit.faceUp) return false;
  if ((filter.filter === 'FACE_UP' || filter.faceUpOnly) && !unit.faceUp) return false;
  const card = requireCardById(unit.instance.cardId);
  if (!isUnitCard(card)) return false;

  if (
    filter.affinityIndices &&
    filter.affinityIndices.length > 0 &&
    !filter.affinityIndices.includes(card.affinityIndex)
  ) {
    return false;
  }
  if (
    filter.tagIndices &&
    filter.tagIndices.length > 0 &&
    !filter.tagIndices.includes(card.tagIndex)
  ) {
    return false;
  }
  if (
    filter.stanceFilter &&
    filter.stanceFilter !== 'ANY' &&
    unit.stance !== filter.stanceFilter
  ) {
    return false;
  }
  if (
    filter.maxDef !== undefined ||
    filter.minAtk !== undefined ||
    filter.maxAtk !== undefined
  ) {
    const stats = computeUnitStats(state, owner, unit);
    if (filter.maxDef !== undefined && stats.def > filter.maxDef) return false;
    if (filter.minAtk !== undefined && stats.atk < filter.minAtk) return false;
    if (filter.maxAtk !== undefined && stats.atk > filter.maxAtk) return false;
  }
  return true;
}

/**
 * Checks whether a card instance in Reserve/Fallen matches search/recovery filters.
 */
export function matchesCardSearchFilter(
  card: CardDefinition,
  filter: {
    affinityIndices?: AffinityIndex[];
    tagIndices?: TagIndex[];
    maxLevel?: number;
    maxAtk?: number;
    unitOnly?: boolean;
  },
): boolean {
  if (filter.unitOnly && !isUnitCard(card)) return false;
  if (isUnitCard(card)) {
    if (
      filter.affinityIndices &&
      filter.affinityIndices.length > 0 &&
      !filter.affinityIndices.includes(card.affinityIndex)
    ) {
      return false;
    }
    if (
      filter.tagIndices &&
      filter.tagIndices.length > 0 &&
      !filter.tagIndices.includes(card.tagIndex)
    ) {
      return false;
    }
    if (filter.maxLevel !== undefined && card.level > filter.maxLevel) {
      return false;
    }
    if (filter.maxAtk !== undefined && card.atk > filter.maxAtk) {
      return false;
    }
  } else {
    if (filter.affinityIndices && filter.affinityIndices.length > 0) return false;
    if (filter.tagIndices && filter.tagIndices.length > 0) return false;
    if (filter.maxLevel !== undefined) return false;
    if (filter.maxAtk !== undefined) return false;
  }
  return true;
}

export function getEligibleBackrowTargets(
  state: GameState,
  controller: PlayerId,
  target: 'ANY_FACEUP_AURA_OR_RELIC' | 'ENEMY_FACEUP_AURA_OR_RELIC' | 'ENEMY_SET_STRATEGY',
): Array<{ owner: PlayerId; slot: ZoneSlotIndex }> {
  const opp = opponentOf(controller);
  const owners: PlayerId[] = target === 'ANY_FACEUP_AURA_OR_RELIC' ? [0, 1] : [opp];
  const results: Array<{ owner: PlayerId; slot: ZoneSlotIndex }> = [];

  for (const owner of owners) {
    for (const slot of [0, 1, 2] as const) {
      const strat = state.players[owner].strategyZones[slot];
      if (!strat) continue;
      if (target === 'ENEMY_SET_STRATEGY') {
        if (!strat.faceUp) results.push({ owner, slot });
      } else if (strat.faceUp) {
        const stCard = requireCardById(strat.instance.cardId);
        if (
          stCard.category === 'Spell Card' &&
          (stCard.subtype === 'Aura' || stCard.subtype === 'Relic / Gear')
        ) {
          results.push({ owner, slot });
        }
      }
    }
  }
  return results;
}

function logUnimplementedEffect(
  state: GameState,
  controller: PlayerId,
  cardName: string,
  effectId: string | null,
): void {
  pushEvent(
    state,
    'EFFECT_UNIMPLEMENTED',
    `${cardName} (${effectId ?? 'unknown'}) is marked Needs Engine Code (CUSTOM_CODE) and resolved as a safe no-op.`,
    controller,
    { cardName, effectId },
  );
}

/**
 * Checks if a face-down Trap's block effect is live and eligible in the current Clash window.
 */
export function isBlockTrapEligible(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
): boolean {
  if (!state.clash || state.winner !== null) return false;
  if (card.category !== 'Trap Card') return false;

  const effect = getEffectById(card.effectId);
  if (!effect || effect.mode !== 'BLOCK') return false;

  const player = state.players[playerId];
  const stack = state.clash.stack;
  const topLink = stack.length > 0 ? stack[stack.length - 1] : null;

  // Cost check: PAY_HP requires strictly greater HP so paying cost does not self-KO
  if (effect.cost?.kind === 'PAY_HP' && player.hp <= effect.cost.amount) {
    return false;
  }
  if (effect.cost?.kind === 'DISCARD_SELF' && player.hand.length < effect.cost.count) {
    return false;
  }

  if (effect.trigger === 'COUNTER' || card.subtype === 'Counter') {
    if (!topLink || topLink.controller === playerId) return false;
    const negateStep = effect.steps.find(
      (s) => s.action === 'NEGATE_ACTIVATION' || s.action === 'COUNTER_NEGATE_PAY',
    );
    if (negateStep?.action === 'COUNTER_NEGATE_PAY') {
      if (
        negateStep.costType === 'PAY_HP' &&
        player.hp <= (negateStep.hpAmount ?? 500)
      ) {
        return false;
      }
      if (negateStep.costType === 'DISCARD_OWN_1' && player.hand.length < 1) {
        return false;
      }
      const topCard = requireCardById(topLink.instance.cardId);
      const allowed = negateStep.targetCategories as string[];
      if (!allowed.includes(topCard.category)) return false;
    } else if (negateStep?.action === 'NEGATE_ACTIVATION') {
      const topCard = requireCardById(topLink.instance.cardId);
      const allowed = negateStep.targetCategories as string[];
      if (!allowed.includes(topCard.category)) return false;
    }
    return true;
  }

  if (effect.trigger === 'SNARE' || card.subtype === 'Snare') {
    // ER-48: ON_DEPLOY_OR_PROMOTE Snare Traps (e.g., Torrential Tribute style)
    if (effect.condition?.kind === 'ON_DEPLOY_OR_PROMOTE') {
      return state.clash.trigger === 'UNIT_DEPLOYED_OR_PROMOTED';
    }
    if (state.clash.trigger !== 'ATTACK_DECLARED') return false;
    if (!state.combat || state.combat.defenderPlayer !== playerId) return false;

    if (effect.condition?.kind === 'ATTACKER_ATK_AT_LEAST') {
      const attackerInfo = findUnitByInstanceId(state, state.combat.attackerInstanceId);
      if (!attackerInfo) return false;
      const stats = computeUnitStats(state, attackerInfo.playerId, attackerInfo.unit);
      if (stats.atk < effect.condition.amount) return false;
    }
    return true;
  }

  return false;
}

export function getBlockEffectHpCost(effect: EffectDefinition | undefined): number {
  if (!effect || effect.mode !== 'BLOCK') return 0;
  if (effect.cost?.kind === 'PAY_HP') return effect.cost.amount;
  const counterPay = effect.steps.find((s) => s.action === 'COUNTER_NEGATE_PAY');
  if (counterPay?.action === 'COUNTER_NEGATE_PAY' && counterPay.costType === 'PAY_HP') {
    return counterPay.hpAmount ?? 500;
  }
  return 0;
}

/**
 * Pays immediate activation costs for a Trap (e.g., PAY_HP) and returns `cancelsLinkId` for Counter Traps.
 */
export function prepareTrapActivation(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
): { cancelsLinkId: string | null } {
  const effect = getEffectById(card.effectId);
  let cancelsLinkId: string | null = null;

  if (effect && effect.mode === 'BLOCK') {
    const hpCost = getBlockEffectHpCost(effect);
    if (hpCost > 0) {
      payHpCost(state, playerId, hpCost, card.name);
    }
    if (
      (effect.trigger === 'COUNTER' || card.subtype === 'Counter') &&
      state.clash &&
      state.clash.stack.length > 0
    ) {
      const topLink = state.clash.stack[state.clash.stack.length - 1];
      if (
        effect.steps.some(
          (s) =>
            s.action === 'NEGATE_ACTIVATION' || s.action === 'COUNTER_NEGATE_PAY',
        )
      ) {
        cancelsLinkId = topLink ? topLink.id : null;
      }
    }
  }

  return { cancelsLinkId };
}

/**
 * Inspects a Spell Card's block definition to report required targets for Engine, AI, and UI.
 */
export function getSpellTargetSpec(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
): SpellTargetSpec {
  if (card.category !== 'Spell Card') {
    return { kind: 'NONE', required: false, unitTargets: [], backrowTargets: [] };
  }
  const effect = getEffectById(card.effectId);
  if (!effect || effect.mode !== 'BLOCK') {
    return {
      kind: 'UNIMPLEMENTED',
      required: false,
      unitTargets: [],
      backrowTargets: [],
      reason: 'Needs Engine Code',
    };
  }

  const opp = opponentOf(playerId);

  if (card.subtype === 'Relic / Gear' || effect.trigger === 'RELIC') {
    const isRelicSteal = effect.steps.some((s) => s.action === 'RELIC_STEAL');
    const owners: PlayerId[] = isRelicSteal ? [opp] : [0, 1];
    const unitTargets: SpellTargetCandidate[] = [];
    if (!isRelicSteal || findFirstOpenUnitSlot(state, playerId) !== null) {
      for (const pId of owners) {
        for (const slot of [0, 1, 2] as const) {
          const u = state.players[pId].deploymentZones[slot];
          if (u && u.faceUp) unitTargets.push({ playerId: pId, slot });
        }
      }
    }
    return {
      kind: 'UNIT',
      required: true,
      unitTargets,
      backrowTargets: [],
      reason:
        isRelicSteal && findFirstOpenUnitSlot(state, playerId) === null
          ? 'Requires an open Unit Zone slot'
          : unitTargets.length === 0
            ? 'No face-up unit to equip'
            : undefined,
    };
  }

  if (card.subtype === 'Aura' || effect.trigger === 'AURA') {
    return { kind: 'NONE', required: false, unitTargets: [], backrowTargets: [] };
  }

  for (const step of effect.steps) {
    if (step.action === 'EVOLVE_SUMMON') {
      return { kind: 'EVOLVE', required: true, unitTargets: [], backrowTargets: [] };
    }
    if (step.action === 'DESTROY_UNIT') {
      const scope = step.targetScope ?? 'SINGLE';
      if (scope !== 'SINGLE') {
        return { kind: 'NONE', required: false, unitTargets: [], backrowTargets: [] };
      }
      const owners: PlayerId[] = step.target === 'ANY_UNIT' ? [0, 1] : [opp];
      const unitTargets: SpellTargetCandidate[] = [];
      for (const owner of owners) {
        for (const slot of [0, 1, 2] as const) {
          const u = state.players[owner].deploymentZones[slot];
          if (u && matchesUnitStepFilter(state, owner, u, step)) {
            unitTargets.push({ playerId: owner, slot });
          }
        }
      }
      return {
        kind: 'UNIT',
        required: !step.skipIfNoTarget,
        unitTargets,
        backrowTargets: [],
        reason:
          unitTargets.length === 0 && !step.skipIfNoTarget
            ? 'No eligible unit target'
            : undefined,
      };
    }
    if (step.action === 'DESTROY_BACKROW') {
      const backrowTargets = getEligibleBackrowTargets(state, playerId, step.target);
      return {
        kind: 'BACKROW',
        required: !step.skipIfNoTarget || backrowTargets.length > 0,
        unitTargets: [],
        backrowTargets,
        reason:
          backrowTargets.length === 0 && !step.skipIfNoTarget
            ? 'No eligible backrow target'
            : undefined,
      };
    }
    if (
      step.action === 'RETURN_TO_HAND' &&
      (step.target === 'ENEMY_UNIT' || step.target === 'ANY_UNIT')
    ) {
      const owners: PlayerId[] = step.target === 'ANY_UNIT' ? [0, 1] : [opp];
      const unitTargets: SpellTargetCandidate[] = [];
      for (const owner of owners) {
        for (const slot of [0, 1, 2] as const) {
          const u = state.players[owner].deploymentZones[slot];
          if (u && (!step.faceUpOnly || u.faceUp)) {
            unitTargets.push({ playerId: owner, slot });
          }
        }
      }
      return {
        kind: 'UNIT',
        required: !step.skipIfNoTarget,
        unitTargets,
        backrowTargets: [],
        reason:
          unitTargets.length === 0 && !step.skipIfNoTarget
            ? 'No eligible unit target'
            : undefined,
      };
    }
    if (step.action === 'RETURN_TO_HAND' && step.target === 'ENEMY_SET_STRATEGY') {
      const backrowTargets = getEligibleBackrowTargets(
        state,
        playerId,
        'ENEMY_SET_STRATEGY',
      );
      return {
        kind: 'BACKROW',
        required: !step.skipIfNoTarget,
        unitTargets: [],
        backrowTargets,
        reason:
          backrowTargets.length === 0 && !step.skipIfNoTarget
            ? 'No set enemy Strategy cards'
            : undefined,
      };
    }
    if (step.action === 'FORCE_CONCEAL' && step.target !== 'SELF') {
      const owners: PlayerId[] = step.target === 'ANY_FACE_UP_UNIT' ? [0, 1] : [opp];
      const unitTargets: SpellTargetCandidate[] = [];
      for (const owner of owners) {
        for (const slot of [0, 1, 2] as const) {
          const u = state.players[owner].deploymentZones[slot];
          if (u && u.faceUp) unitTargets.push({ playerId: owner, slot });
        }
      }
      return {
        kind: 'UNIT',
        required: !step.skipIfNoTarget,
        unitTargets,
        backrowTargets: [],
        reason:
          unitTargets.length === 0 && !step.skipIfNoTarget
            ? 'No face-up unit to conceal'
            : undefined,
      };
    }
    if (step.action === 'TAKE_CONTROL') {
      const unitTargets: SpellTargetCandidate[] = [];
      if (findFirstOpenUnitSlot(state, playerId) !== null) {
        for (const slot of [0, 1, 2] as const) {
          const u = state.players[opp].deploymentZones[slot];
          if (u && (!step.faceUpOnly || u.faceUp)) {
            unitTargets.push({ playerId: opp, slot });
          }
        }
      }
      return {
        kind: 'UNIT',
        required: !step.skipIfNoTarget,
        unitTargets,
        backrowTargets: [],
        reason:
          findFirstOpenUnitSlot(state, playerId) === null
            ? 'Requires an open Unit Zone slot'
            : unitTargets.length === 0
              ? 'No eligible enemy unit'
              : undefined,
      };
    }
    if (step.action === 'EXILE_TO_VOID' && step.target === 'ENEMY_UNIT') {
      const unitTargets: SpellTargetCandidate[] = [];
      for (const slot of [0, 1, 2] as const) {
        const u = state.players[opp].deploymentZones[slot];
        if (u && (!step.faceUpOnly || u.faceUp)) {
          unitTargets.push({ playerId: opp, slot });
        }
      }
      return {
        kind: 'UNIT',
        required: !step.skipIfNoTarget,
        unitTargets,
        backrowTargets: [],
        reason:
          unitTargets.length === 0 && !step.skipIfNoTarget
            ? 'No eligible enemy unit'
            : undefined,
      };
    }
    if (step.action === 'SWITCH_STANCE' || step.action === 'CHANGE_STANCE') {
      const owners: PlayerId[] =
        step.target === 'OWN_UNIT'
          ? [playerId]
          : step.target === 'ANY_UNIT'
            ? [0, 1]
            : [opp];
      const unitTargets: SpellTargetCandidate[] = [];
      for (const owner of owners) {
        for (const slot of [0, 1, 2] as const) {
          const u = state.players[owner].deploymentZones[slot];
          if (u && matchesUnitStepFilter(state, owner, u, step)) {
            unitTargets.push({ playerId: owner, slot });
          }
        }
      }
      return {
        kind: 'UNIT',
        required: !step.skipIfNoTarget,
        unitTargets,
        backrowTargets: [],
        reason:
          unitTargets.length === 0 && !step.skipIfNoTarget
            ? 'No eligible unit target'
            : undefined,
      };
    }
    if (
      step.action === 'MODIFY_STATS' &&
      step.duration === 'UNTIL_END_OF_TURN' &&
      (step.target === 'ALLY_UNIT' ||
        step.target === 'OTHER_ALLY_UNIT' ||
        step.target === 'ENEMY_UNIT')
    ) {
      const owner = step.target === 'ENEMY_UNIT' ? opp : playerId;
      const unitTargets: SpellTargetCandidate[] = [];
      for (const slot of [0, 1, 2] as const) {
        const u = state.players[owner].deploymentZones[slot];
        if (u && matchesUnitStepFilter(state, owner, u, step)) {
          unitTargets.push({ playerId: owner, slot });
        }
      }
      return {
        kind: 'UNIT',
        required: true,
        unitTargets,
        backrowTargets: [],
        reason: unitTargets.length === 0 ? 'No eligible unit target' : undefined,
      };
    }
  }

  return { kind: 'NONE', required: false, unitTargets: [], backrowTargets: [] };
}

/**
 * Validates Spell activation costs and targets before placing the Spell on the Clash stack.
 */
export function validateBlockSpellActivation(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
  action: Extract<GameAction, { type: 'ACTIVATE_SPELL' }>,
): void {
  const effect = getEffectById(card.effectId);
  if (!effect || effect.mode !== 'BLOCK') {
    throw new EngineError(
      'EFFECT_UNIMPLEMENTED',
      `${card.name} requires custom engine code (Needs Engine Code) and cannot be activated yet.`,
    );
  }

  const player = state.players[playerId];
  const opp = opponentOf(playerId);

  if (effect.cost?.kind === 'PAY_HP' && player.hp <= effect.cost.amount) {
    throw new EngineError(
      'INSUFFICIENT_HP',
      `${card.name} requires paying ${effect.cost.amount} HP (current HP: ${player.hp}).`,
    );
  }
  if (effect.cost?.kind === 'DISCARD_SELF' && player.hand.length - 1 < effect.cost.count) {
    throw new EngineError(
      'INSUFFICIENT_HAND',
      `${card.name} requires discarding ${effect.cost.count} other card(s) from hand.`,
    );
  }

  // Relic / Gear validation
  if (card.subtype === 'Relic / Gear' || effect.trigger === 'RELIC') {
    const isRelicSteal = effect.steps.some((s) => s.action === 'RELIC_STEAL');
    if (isRelicSteal && findFirstOpenUnitSlot(state, playerId) === null) {
      throw new EngineError(
        'NO_UNIT_ZONE',
        `${card.name} requires an open Unit Zone slot to take control.`,
      );
    }
    if (action.targetPlayer === undefined || action.targetSlot === undefined) {
      throw new EngineError('MISSING_TARGET', `${card.name} requires a target unit to equip.`);
    }
    if (isRelicSteal && action.targetPlayer !== opp) {
      throw new EngineError('INVALID_TARGET', `${card.name} must target an opponent's face-up unit.`);
    }
    const targetUnit =
      state.players[action.targetPlayer].deploymentZones[action.targetSlot];
    if (!targetUnit || !targetUnit.faceUp) {
      throw new EngineError('INVALID_TARGET', `${card.name} must equip to a face-up unit.`);
    }
    return;
  }

  // Aura validation
  if (card.subtype === 'Aura' || effect.trigger === 'AURA') {
    return;
  }

  // Step-level target validation
  for (const step of effect.steps) {
    if (step.action === 'EVOLVE_SUMMON') {
      if (
        !action.evolutionInstanceId ||
        !action.materialInstanceIds ||
        action.targetDeploymentSlot === undefined
      ) {
        throw new EngineError(
          'MISSING_TARGET',
          `${card.name} requires evolutionInstanceId, materialInstanceIds, and targetDeploymentSlot.`,
        );
      }
      const evoInst = player.evolutionZone.find(
        (c) => c.instanceId === action.evolutionInstanceId,
      );
      if (!evoInst) {
        throw new EngineError(
          'INVALID_EVOLUTION',
          'Selected Evolved Unit is not in your Evolution Zone.',
        );
      }
      const evoCard = requireCardById(evoInst.cardId);
      if (evoCard.category !== 'Evolved Unit') {
        throw new EngineError('INVALID_EVOLUTION', 'Selected card is not an Evolved Unit.');
      }
      const expectedMaterialNames = evoCard.materials.map((matId) => {
        try {
          return requireCardById(matId).name;
        } catch {
          return matId;
        }
      });

      const uniqueMats = new Set(action.materialInstanceIds);
      if (
        action.materialInstanceIds.length !== evoCard.materials.length ||
        uniqueMats.size !== evoCard.materials.length
      ) {
        throw new EngineError(
          'INVALID_MATERIALS',
          `${evoCard.name} requires exact distinct materials: ${expectedMaterialNames.join(' + ')}.`,
        );
      }

      const providedCanonicalIds: string[] = [];
      const providedNames: string[] = [];
      const vacatedSlots = new Set<ZoneSlotIndex>();
      for (const mId of action.materialInstanceIds) {
        const inHand = player.hand.find((c) => c.instanceId === mId);
        if (inHand) {
          const matCard = requireCardById(inHand.cardId);
          providedCanonicalIds.push(matCard.id);
          providedNames.push(matCard.name);
          continue;
        }
        let foundSlot: ZoneSlotIndex | null = null;
        for (const s of [0, 1, 2] as const) {
          const u = player.deploymentZones[s];
          if (u && u.instance.instanceId === mId) {
            foundSlot = s;
            const matCard = requireCardById(u.instance.cardId);
            providedCanonicalIds.push(matCard.id);
            providedNames.push(matCard.name);
            break;
          }
        }
        if (foundSlot !== null) {
          vacatedSlots.add(foundSlot);
          continue;
        }
        throw new EngineError(
          'INVALID_MATERIALS',
          `Material ${mId} was not found in your hand or Deployment Zone.`,
        );
      }

      const expectedSorted = [...evoCard.materials]
        .map((matId) => {
          try {
            return requireCardById(matId).id;
          } catch {
            return matId;
          }
        })
        .sort();
      const providedSorted = [...providedCanonicalIds].sort();
      if (expectedSorted.some((id, idx) => id !== providedSorted[idx])) {
        throw new EngineError(
          'INVALID_MATERIALS',
          `Provided materials (${providedNames.join(', ')}) do not match required (${expectedMaterialNames.join(', ')}).`,
        );
      }

      if (
        player.deploymentZones[action.targetDeploymentSlot] !== null &&
        !vacatedSlots.has(action.targetDeploymentSlot)
      ) {
        throw new EngineError(
          'ZONE_OCCUPIED',
          'Target Deployment Zone for Evolution must be empty or vacated by a material.',
        );
      }
      continue;
    }

    if (step.action === 'DESTROY_UNIT') {
      const scope = step.targetScope ?? 'SINGLE';
      if (step.cost?.type === 'SACRIFICE_OWN_X') {
        const sac = action.sacrificeSlots ?? [];
        const uniqueSac = new Set(sac);
        if (sac.length !== step.cost.count || uniqueSac.size !== step.cost.count) {
          throw new EngineError(
            'INVALID_SACRIFICES',
            `${card.name} requires sacrificing ${step.cost.count} own unit(s).`,
          );
        }
        for (const s of sac) {
          if (!player.deploymentZones[s]) {
            throw new EngineError('INVALID_SACRIFICES', `Unit Zone ${s + 1} has no unit to sacrifice.`);
          }
        }
      }
      if (scope !== 'SINGLE') {
        continue;
      }
      const targetPlayer =
        step.target === 'ANY_UNIT' ? (action.targetPlayer ?? opp) : opp;
      const spec = getSpellTargetSpec(state, playerId, card);
      if (spec.unitTargets.length === 0 && step.skipIfNoTarget) continue;
      if (action.targetSlot === undefined) {
        throw new EngineError('MISSING_TARGET', `${card.name} requires a target unit slot.`);
      }
      const targetUnit = state.players[targetPlayer].deploymentZones[action.targetSlot];
      if (!targetUnit || !matchesUnitStepFilter(state, targetPlayer, targetUnit, step)) {
        throw new EngineError(
          'INVALID_TARGET',
          `${card.name} target does not match effect requirements.`,
        );
      }
      continue;
    }

    if (step.action === 'DESTROY_BACKROW') {
      const validBackrow = getEligibleBackrowTargets(state, playerId, step.target);
      if (validBackrow.length > 0) {
        if (
          action.targetStrategyOwner === undefined ||
          action.targetStrategySlot === undefined
        ) {
          throw new EngineError(
            'MISSING_TARGET',
            `${card.name} must select a valid backrow target when one exists.`,
          );
        }
        const matches = validBackrow.some(
          (t) =>
            t.owner === action.targetStrategyOwner &&
            t.slot === action.targetStrategySlot,
        );
        if (!matches) {
          throw new EngineError(
            'INVALID_TARGET',
            `${card.name} selected card is not an eligible backrow target.`,
          );
        }
      } else if (!step.skipIfNoTarget) {
        throw new EngineError(
          'MISSING_TARGET',
          `${card.name} requires a valid backrow target.`,
        );
      }
      continue;
    }

    if (
      step.action === 'RETURN_TO_HAND' &&
      (step.target === 'ENEMY_UNIT' || step.target === 'ANY_UNIT')
    ) {
      const spec = getSpellTargetSpec(state, playerId, card);
      if (spec.unitTargets.length === 0 && step.skipIfNoTarget) continue;
      if (action.targetSlot === undefined) {
        throw new EngineError('MISSING_TARGET', `${card.name} requires a target unit.`);
      }
      const owner = step.target === 'ANY_UNIT' ? (action.targetPlayer ?? opp) : opp;
      const u = state.players[owner].deploymentZones[action.targetSlot];
      if (!u || (step.faceUpOnly && !u.faceUp)) {
        throw new EngineError('INVALID_TARGET', `${card.name} target is invalid.`);
      }
      continue;
    }

    if (step.action === 'FORCE_CONCEAL' && step.target !== 'SELF') {
      const spec = getSpellTargetSpec(state, playerId, card);
      if (spec.unitTargets.length === 0 && step.skipIfNoTarget) continue;
      if (action.targetSlot === undefined) {
        throw new EngineError('MISSING_TARGET', `${card.name} requires a face-up target unit.`);
      }
      const owner =
        step.target === 'ANY_FACE_UP_UNIT' ? (action.targetPlayer ?? opp) : opp;
      const u = state.players[owner].deploymentZones[action.targetSlot];
      if (!u || !u.faceUp) {
        throw new EngineError('INVALID_TARGET', `${card.name} must target a face-up unit.`);
      }
      continue;
    }

    if (step.action === 'TAKE_CONTROL') {
      if (findFirstOpenUnitSlot(state, playerId) === null) {
        throw new EngineError(
          'NO_UNIT_ZONE',
          `${card.name} requires an open Unit Zone slot.`,
        );
      }
      const spec = getSpellTargetSpec(state, playerId, card);
      if (spec.unitTargets.length === 0 && step.skipIfNoTarget) continue;
      if (action.targetSlot === undefined) {
        throw new EngineError('MISSING_TARGET', `${card.name} requires a target enemy unit.`);
      }
      const u = state.players[opp].deploymentZones[action.targetSlot];
      if (!u || (step.faceUpOnly && !u.faceUp)) {
        throw new EngineError('INVALID_TARGET', `${card.name} target is invalid.`);
      }
      continue;
    }

    if (step.action === 'RANK_UP_FROM_DISCARD') {
      if (hasActiveAuraLock(state, 'LOCK_DISCARD')) {
        throw new EngineError(
          'DISCARD_LOCKED',
          `Cannot Rank Up from the Discard Zone while an active Field/Aura lock is in effect.`,
        );
      }
      if (step.hpCost && player.hp <= step.hpCost) {
        throw new EngineError(
          'INSUFFICIENT_HP',
          `${card.name} requires paying ${step.hpCost} HP.`,
        );
      }
      if (findFirstOpenUnitSlot(state, playerId) === null) {
        throw new EngineError(
          'NO_UNIT_ZONE',
          `${card.name} requires an open Unit Zone slot.`,
        );
      }
      continue;
    }

    if (step.action === 'EXILE_FROM_DISCARD') {
      if (hasActiveAuraLock(state, 'LOCK_DISCARD')) {
        throw new EngineError(
          'DISCARD_LOCKED',
          `Cannot exile from the Discard Zone while an active Field/Aura lock is in effect.`,
        );
      }
      continue;
    }

    if (step.action === 'RETURN_TO_HAND' && step.target === 'ENEMY_SET_STRATEGY') {
      const valid = getEligibleBackrowTargets(state, playerId, 'ENEMY_SET_STRATEGY');
      if (valid.length === 0 && step.skipIfNoTarget) continue;
      if (
        action.targetStrategyOwner === undefined ||
        action.targetStrategySlot === undefined
      ) {
        throw new EngineError(
          'MISSING_TARGET',
          `${card.name} requires a set enemy Strategy target.`,
        );
      }
      const ok = valid.some(
        (t) =>
          t.owner === action.targetStrategyOwner &&
          t.slot === action.targetStrategySlot,
      );
      if (!ok) {
        throw new EngineError('INVALID_TARGET', 'Selected card is not a set enemy Strategy card.');
      }
      continue;
    }

    if (step.action === 'EXILE_TO_VOID' && step.target === 'ENEMY_UNIT') {
      const spec = getSpellTargetSpec(state, playerId, card);
      if (spec.unitTargets.length === 0 && step.skipIfNoTarget) continue;
      if (action.targetSlot === undefined) {
        throw new EngineError('MISSING_TARGET', `${card.name} requires a target enemy unit.`);
      }
      const u = state.players[opp].deploymentZones[action.targetSlot];
      if (!u || (step.faceUpOnly && !u.faceUp)) {
        throw new EngineError('INVALID_TARGET', `${card.name} target is invalid.`);
      }
      continue;
    }

    if (step.action === 'SWITCH_STANCE' || step.action === 'CHANGE_STANCE') {
      const owner =
        step.target === 'OWN_UNIT'
          ? playerId
          : step.target === 'ANY_UNIT'
            ? (action.targetPlayer ?? opp)
            : opp;
      const spec = getSpellTargetSpec(state, playerId, card);
      if (spec.unitTargets.length === 0 && step.skipIfNoTarget) continue;
      if (action.targetSlot === undefined) {
        throw new EngineError('MISSING_TARGET', `${card.name} requires a target unit.`);
      }
      const u = state.players[owner].deploymentZones[action.targetSlot];
      if (!u || !matchesUnitStepFilter(state, owner, u, step)) {
        throw new EngineError('INVALID_TARGET', `${card.name} target is invalid.`);
      }
      continue;
    }

    if (
      step.action === 'MODIFY_STATS' &&
      step.duration === 'UNTIL_END_OF_TURN' &&
      (step.target === 'ALLY_UNIT' ||
        step.target === 'OTHER_ALLY_UNIT' ||
        step.target === 'ENEMY_UNIT')
    ) {
      const owner = step.target === 'ENEMY_UNIT' ? opp : playerId;
      if (action.targetSlot === undefined) {
        throw new EngineError('MISSING_TARGET', `${card.name} requires a target unit.`);
      }
      const u = state.players[owner].deploymentZones[action.targetSlot];
      if (!u || !matchesUnitStepFilter(state, owner, u, step)) {
        throw new EngineError('INVALID_TARGET', `${card.name} target is invalid.`);
      }
    }
  }
}

/**
 * Pays immediate activation costs for a Spell Card (e.g., PAY_HP) right as it enters the Clash stack.
 */
export function paySpellActivationCost(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
): void {
  const effect = getEffectById(card.effectId);
  if (effect && effect.mode === 'BLOCK' && effect.cost?.kind === 'PAY_HP' && effect.cost.amount > 0) {
    payHpCost(state, playerId, effect.cost.amount, card.name);
  }
}

export interface StepExecutionContext {
  controller: PlayerId;
  sourceCardName: string;
  sourceEffectId: string;
  link?: ClashLink;
  /** For ACTIVE_OPT unit activations */
  sourceUnitSlot?: ZoneSlotIndex;
  targetPlayer?: PlayerId;
  targetSlot?: ZoneSlotIndex;
  sacrificeSlots?: ZoneSlotIndex[];
  /** Optional discard prompt callback injected to avoid circular import */
  initiateDiscard: (state: GameState, spec: DiscardEffectSpec, remainingSteps?: EffectStep[]) => boolean;
  /** Optional Clash link discard callback */
  discardLink?: (state: GameState, link: ClashLink) => void;
}

/**
 * Executes an ordered list of atomic EffectStep blocks (1 or 2 steps).
 * If a step opens a PendingPrompt, remaining steps are attached to the prompt and resumed upon resolution.
 * Returns `true` if a PendingPrompt was opened and execution paused.
 */
export function executeBlockSteps(
  state: GameState,
  steps: EffectStep[],
  ctx: StepExecutionContext,
): boolean {
  const opp = opponentOf(ctx.controller);

  for (let i = 0; i < steps.length; i += 1) {
    if (state.winner !== null) return false;
    const step = steps[i];
    const rest = steps.slice(i + 1);

    switch (step.action) {
      case 'DEAL_EFFECT_DAMAGE': {
        const scaling = step.scaling ?? 'FLAT';
        let computedAmount = step.amount;

        if (scaling === 'PER_FACE_UP_SPECIAL') {
          let specialCount = 0;
          for (const p of state.players) {
            for (const u of p.deploymentZones) {
              if (!u || !u.faceUp) continue;
              const uCard = requireCardById(u.instance.cardId);
              if (
                uCard.category === 'Special Unit' ||
                uCard.category === 'Evolved Unit'
              ) {
                specialCount += 1;
              }
            }
          }
          computedAmount = step.amount * specialCount;
        } else if (scaling === 'ATTACKER_ATK' && state.combat) {
          const att = findUnitByInstanceId(state, state.combat.attackerInstanceId);
          computedAmount = att
            ? computeUnitStats(state, att.playerId, att.unit).atk
            : 0;
        } else if (scaling === 'TARGET_ATK') {
          const tOwner = ctx.targetPlayer ?? ctx.link?.payload.targetPlayer ?? opp;
          const tSlot = ctx.targetSlot ?? ctx.link?.payload.targetSlot;
          const tUnit =
            tSlot !== undefined
              ? state.players[tOwner].deploymentZones[tSlot]
              : null;
          computedAmount = tUnit
            ? computeUnitStats(state, tOwner, tUnit).atk
            : 0;
        }

        if (computedAmount > 0) {
          if (step.target === 'BOTH') {
            applySimultaneousEffectDamage(
              state,
              computedAmount,
              computedAmount,
              ctx.sourceCardName,
            );
          } else if (step.target === 'OPPONENT') {
            applyDamage(state, opp, computedAmount, 'EFFECT', ctx.sourceCardName);
          } else {
            applyDamage(
              state,
              ctx.controller,
              computedAmount,
              'EFFECT',
              ctx.sourceCardName,
            );
          }
        }
        break;
      }

      case 'REFLECT_ATTACK_DAMAGE': {
        if (state.combat && !state.combat.negated) {
          state.combat.negated = true;
          const attackerInfo = findUnitByInstanceId(
            state,
            state.combat.attackerInstanceId,
          );
          if (attackerInfo) {
            const stats = computeUnitStats(
              state,
              attackerInfo.playerId,
              attackerInfo.unit,
            );
            pushEvent(
              state,
              'EFFECT_RESOLVED',
              `${ctx.sourceCardName} negated ${stats.card.name}'s attack and reflected ${stats.atk} Effect Damage!`,
              ctx.controller,
            );
            applyDamage(
              state,
              attackerInfo.playerId,
              stats.atk,
              'EFFECT',
              ctx.sourceCardName,
            );
          }
        }
        break;
      }

      case 'HEAL_HP': {
        const target = step.target === 'SELF' ? ctx.controller : opp;
        applyHeal(state, target, step.amount, ctx.sourceCardName);
        break;
      }

      case 'DRAW_CARDS': {
        const target = step.target === 'SELF' ? ctx.controller : opp;
        for (let c = 0; c < step.count; c += 1) {
          drawOneCard(state, target, ctx.sourceCardName);
          if (state.winner !== null) return false;
        }
        break;
      }

      case 'DRAW_TO_COUNT': {
        const targets: PlayerId[] =
          step.target === 'SELF'
            ? [ctx.controller]
            : step.target === 'OPPONENT'
              ? [opp]
              : [ctx.controller, opp];
        for (const pId of targets) {
          while (
            state.players[pId].hand.length < step.targetHandSize &&
            state.winner === null
          ) {
            drawOneCard(state, pId, ctx.sourceCardName);
          }
        }
        break;
      }

      case 'COST_SKIP_NEXT_DRAW': {
        if (!state.skipNextDrawPhase) {
          state.skipNextDrawPhase = [false, false];
        }
        state.skipNextDrawPhase[ctx.controller] = true;
        pushEvent(
          state,
          'SKIP_NEXT_DRAW_SET',
          `${state.players[ctx.controller].name} will skip their next Draw Phase (${ctx.sourceCardName}).`,
          ctx.controller,
        );
        break;
      }

      case 'DISCARD': {
        const target: 'self' | 'opponent' =
          step.discardMode === 'OWN_HAND' ? 'self' : 'opponent';
        const revealHandBeforePick = step.discardMode === 'OPPONENT_REVEALED';
        const reason =
          ctx.sourceEffectId === 'SUNKEN_ORACLE_REVEAL'
            ? 'SUNKEN_ORACLE_REVEAL'
            : 'CARD_EFFECT';
        const opened = ctx.initiateDiscard(
          state,
          {
            actorPlayerId: ctx.controller,
            target,
            count: step.count,
            revealHandBeforePick,
            reason,
            sourceCardName: ctx.sourceCardName,
          },
          rest.length > 0 ? rest : undefined,
        );
        if (opened) return true;
        break;
      }

      case 'SWITCH_STANCE':
      case 'CHANGE_STANCE': {
        const targetOwner =
          step.target === 'OWN_UNIT'
            ? ctx.controller
            : step.target === 'ANY_UNIT'
              ? (ctx.link?.payload.targetPlayer ?? ctx.targetPlayer ?? opp)
              : opp;
        const preTargetSlot = ctx.link?.payload.targetSlot ?? ctx.targetSlot;
        if (preTargetSlot !== undefined) {
          const targetUnit = state.players[targetOwner].deploymentZones[preTargetSlot];
          if (targetUnit && matchesUnitStepFilter(state, targetOwner, targetUnit, step)) {
            if (isUnitFragileIfTargeted(targetUnit)) {
              sendDeployedUnitToFallen(
                state,
                targetOwner,
                preTargetSlot,
                `Fragile when targeted by ${ctx.sourceCardName}`,
              );
              break;
            }
            const nextStance =
              step.toStance === 'TOGGLE'
                ? targetUnit.stance === 'ATTACK'
                  ? 'DEFENSE'
                  : 'ATTACK'
                : step.toStance;
            targetUnit.stance = nextStance;
            const tCard = requireCardById(targetUnit.instance.cardId);
            pushEvent(
              state,
              'EFFECT_RESOLVED',
              `${ctx.sourceCardName} switched ${tCard.name} to ${nextStance === 'DEFENSE' ? 'Defense' : 'Attack'} Stance.`,
              ctx.controller,
            );
          }
          break;
        }

        // Prompt-driven selection (e.g., On Deploy / On Reveal)
        const eligibleSlots: ZoneSlotIndex[] = [];
        for (const s of [0, 1, 2] as const) {
          const u = state.players[targetOwner].deploymentZones[s];
          if (u && matchesUnitStepFilter(state, targetOwner, u, step)) {
            eligibleSlots.push(s);
          }
        }
        if (eligibleSlots.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no eligible unit to switch stance.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_ENEMY_UNIT',
          playerId: ctx.controller,
          eligibleSlots,
          reason: ctx.sourceEffectId,
          ...(step.toStance !== 'DEFENSE' ? { toStance: step.toStance } : {}),
          ...(ctx.sourceEffectId !== 'STONECALL_SHAMAN_DEPLOY'
            ? { actionKind: 'SWITCH_STANCE' as const, sourceCardName: ctx.sourceCardName }
            : {}),
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        pushEvent(
          state,
          'EFFECT_TRIGGERED',
          `${ctx.sourceCardName} triggered: select 1 enemy unit to switch stance.`,
          ctx.controller,
        );
        return true;
      }

      case 'FORCE_CONCEAL': {
        if (step.target === 'SELF' && ctx.sourceUnitSlot !== undefined) {
          forceConcealDeployedUnit(
            state,
            ctx.controller,
            ctx.sourceUnitSlot,
            ctx.sourceCardName,
          );
          break;
        }
        const preOwner =
          step.target === 'ANY_FACE_UP_UNIT'
            ? (ctx.link?.payload.targetPlayer ?? ctx.targetPlayer ?? opp)
            : opp;
        const preSlot = ctx.link?.payload.targetSlot ?? ctx.targetSlot;
        if (preSlot !== undefined) {
          const targetUnit = state.players[preOwner].deploymentZones[preSlot];
          if (targetUnit && targetUnit.faceUp) {
            if (isUnitFragileIfTargeted(targetUnit)) {
              sendDeployedUnitToFallen(
                state,
                preOwner,
                preSlot,
                `Fragile when targeted by ${ctx.sourceCardName}`,
              );
              break;
            }
            forceConcealDeployedUnit(state, preOwner, preSlot, ctx.sourceCardName);
          }
          break;
        }

        const eligibleSlots: ZoneSlotIndex[] = [];
        for (const s of [0, 1, 2] as const) {
          const u = state.players[opp].deploymentZones[s];
          if (u && u.faceUp) eligibleSlots.push(s);
        }
        if (eligibleSlots.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no face-up unit to flip Concealed.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_ENEMY_UNIT',
          playerId: ctx.controller,
          eligibleSlots,
          reason: ctx.sourceEffectId,
          actionKind: 'FORCE_CONCEAL',
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'DESTROY_UNIT': {
        // Optional ER-16 sacrifice cost
        if (step.cost?.type === 'SACRIFICE_OWN_X') {
          const sacSlots = ctx.link?.payload.sacrificeSlots ?? ctx.sacrificeSlots ?? [];
          for (const s of sacSlots.slice(0, step.cost.count)) {
            sendDeployedUnitToFallen(
              state,
              ctx.controller,
              s,
              `sacrificed for ${ctx.sourceCardName}`,
            );
          }
        }

        const scope = step.targetScope ?? 'SINGLE';
        const dest = step.destination ?? 'DISCARD';

        const destroySlot = (owner: PlayerId, slot: ZoneSlotIndex): number | null => {
          const u = state.players[owner].deploymentZones[slot];
          if (!u) return null;
          const stats = computeUnitStats(state, owner, u);
          if (tryConsumeDestructionProtection(state, owner, slot, 'EFFECT')) {
            return null;
          }
          if (dest === 'VOID') {
            sendDeployedUnitToVoid(state, owner, slot, ctx.sourceCardName);
          } else {
            sendDeployedUnitToFallen(state, owner, slot, ctx.sourceCardName);
            pushEvent(
              state,
              'EFFECT_RESOLVED',
              `${ctx.sourceCardName} destroyed ${stats.card.name} (DEF ${stats.def}).`,
              ctx.controller,
            );
          }
          return stats.atk;
        };

        if (scope === 'ALL' || scope === 'ALL_ENEMY') {
          const owners: PlayerId[] = scope === 'ALL' ? [0, 1] : [opp];
          let count = 0;
          for (const owner of owners) {
            for (const slot of [0, 1, 2] as const) {
              const u = state.players[owner].deploymentZones[slot];
              if (u && matchesUnitStepFilter(state, owner, u, step)) {
                if (destroySlot(owner, slot) !== null) count += 1;
              }
            }
          }
          if (count === 0) {
            pushEvent(
              state,
              'EFFECT_NO_TARGET',
              `${ctx.sourceCardName} found no matching units to destroy.`,
              ctx.controller,
            );
          }
          break;
        }

        if (scope === 'LOWEST_ATK') {
          const owners: PlayerId[] = step.target === 'ANY_UNIT' ? [0, 1] : [opp];
          let lowest: { owner: PlayerId; slot: ZoneSlotIndex; atk: number } | null = null;
          for (const owner of owners) {
            for (const slot of [0, 1, 2] as const) {
              const u = state.players[owner].deploymentZones[slot];
              if (u && matchesUnitStepFilter(state, owner, u, step)) {
                const stats = computeUnitStats(state, owner, u);
                if (!lowest || stats.atk < lowest.atk) {
                  lowest = { owner, slot, atk: stats.atk };
                }
              }
            }
          }
          if (lowest) {
            const destroyedAtk = destroySlot(lowest.owner, lowest.slot);
            if (destroyedAtk !== null && step.dealTargetAtkToBoth) {
              applySimultaneousEffectDamage(
                state,
                destroyedAtk,
                destroyedAtk,
                ctx.sourceCardName,
              );
            }
          } else {
            pushEvent(
              state,
              'EFFECT_NO_TARGET',
              `${ctx.sourceCardName} found no matching unit to destroy.`,
              ctx.controller,
            );
          }
          break;
        }

        // SINGLE target
        const targetOwner =
          step.target === 'ANY_UNIT'
            ? (ctx.link?.payload.targetPlayer ?? ctx.targetPlayer ?? opp)
            : opp;
        const preTargetSlot = ctx.link?.payload.targetSlot ?? ctx.targetSlot;

        if (preTargetSlot !== undefined) {
          const targetUnit = state.players[targetOwner].deploymentZones[preTargetSlot];
          if (targetUnit) {
            if (matchesUnitStepFilter(state, targetOwner, targetUnit, step)) {
              const destroyedAtk = destroySlot(targetOwner, preTargetSlot);
              if (destroyedAtk !== null && step.dealTargetAtkToBoth) {
                applySimultaneousEffectDamage(
                  state,
                  destroyedAtk,
                  destroyedAtk,
                  ctx.sourceCardName,
                );
              }
            } else {
              const stats = computeUnitStats(state, targetOwner, targetUnit);
              pushEvent(
                state,
                'EFFECT_FIZZLED',
                `${ctx.sourceCardName} fizzled (${stats.card.name} no longer meets target requirements).`,
                ctx.controller,
              );
            }
          }
          break;
        }

        // Prompt-driven selection for Triggered unit effects
        const eligibleSlots: ZoneSlotIndex[] = [];
        for (const s of [0, 1, 2] as const) {
          const u = state.players[opp].deploymentZones[s];
          if (u && matchesUnitStepFilter(state, opp, u, step)) {
            eligibleSlots.push(s);
          }
        }
        if (eligibleSlots.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no eligible enemy unit to destroy.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_ENEMY_UNIT',
          playerId: ctx.controller,
          eligibleSlots,
          reason: ctx.sourceEffectId,
          actionKind: step.dealTargetAtkToBoth
            ? 'DESTROY_AND_BURN_BOTH'
            : dest === 'VOID'
              ? 'DESTROY_TO_VOID'
              : 'DESTROY_UNIT',
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        pushEvent(
          state,
          'EFFECT_TRIGGERED',
          `${ctx.sourceCardName} triggered: select 1 enemy unit to destroy.`,
          ctx.controller,
        );
        return true;
      }

      case 'DESTROY_BACKROW': {
        const tOwner = ctx.link?.payload.targetStrategyOwner;
        const tSlot = ctx.link?.payload.targetStrategySlot;
        if (tOwner !== undefined && tSlot !== undefined) {
          const targetStrat = state.players[tOwner].strategyZones[tSlot];
          if (targetStrat) {
            const targetCard = requireCardById(targetStrat.instance.cardId);
            const isMatch =
              step.target === 'ENEMY_SET_STRATEGY'
                ? !targetStrat.faceUp
                : targetStrat.faceUp &&
                  targetCard.category === 'Spell Card' &&
                  (targetCard.subtype === 'Aura' || targetCard.subtype === 'Relic / Gear');
            if (isMatch) {
              state.players[tOwner].strategyZones[tSlot] = null;
              state.players[targetStrat.instance.owner].fallenZone.push(
                targetStrat.instance,
              );
              returnUnitStolenByRelic(state, targetStrat.instance.instanceId);
              pushEvent(
                state,
                'EFFECT_RESOLVED',
                `${ctx.sourceCardName} destroyed ${targetStrat.faceUp ? `face-up ${targetCard.name}` : 'a set Strategy card'}.`,
                ctx.controller,
              );
            }
          }
          break;
        }

        // Prompt-driven for triggered units targeting enemy set Strategy
        if (step.target === 'ENEMY_SET_STRATEGY') {
          const eligibleSlots = getEligibleBackrowTargets(
            state,
            ctx.controller,
            'ENEMY_SET_STRATEGY',
          ).map((t) => t.slot);
          if (eligibleSlots.length === 0) {
            pushEvent(
              state,
              'EFFECT_NO_TARGET',
              `${ctx.sourceCardName} found no set enemy Strategy cards.`,
              ctx.controller,
            );
            break;
          }
          state.pendingPrompt = {
            type: 'SELECT_ENEMY_SET_STRATEGY',
            playerId: ctx.controller,
            eligibleSlots,
            reason: ctx.sourceEffectId,
            actionKind: 'DESTROY_BACKROW',
            sourceCardName: ctx.sourceCardName,
            ...(rest.length > 0 ? { remainingSteps: rest } : {}),
          };
          return true;
        }
        break;
      }

      case 'RETURN_TO_HAND': {
        if (step.target === 'ENEMY_SET_STRATEGY') {
          const tOwner = ctx.link?.payload.targetStrategyOwner;
          const tSlot = ctx.link?.payload.targetStrategySlot;
          if (tOwner !== undefined && tSlot !== undefined) {
            const setCard = state.players[tOwner].strategyZones[tSlot];
            if (setCard && !setCard.faceUp) {
              state.players[tOwner].strategyZones[tSlot] = null;
              state.players[setCard.instance.owner].hand.push(setCard.instance);
              pushEvent(
                state,
                'EFFECT_RESOLVED',
                `${ctx.sourceCardName} returned a set Strategy card to ${state.players[tOwner].name}'s hand.`,
                ctx.controller,
              );
            }
            break;
          }

          const eligibleSlots: ZoneSlotIndex[] = [];
          for (const slot of [0, 1, 2] as const) {
            const setCard = state.players[opp].strategyZones[slot];
            if (setCard && !setCard.faceUp) eligibleSlots.push(slot);
          }
          if (eligibleSlots.length === 0) {
            pushEvent(
              state,
              'EFFECT_NO_TARGET',
              `${ctx.sourceCardName} found no set cards in opponent's Strategy Zone.`,
              ctx.controller,
            );
            break;
          }
          state.pendingPrompt = {
            type: 'SELECT_ENEMY_SET_STRATEGY',
            playerId: ctx.controller,
            eligibleSlots,
            reason: ctx.sourceEffectId,
            ...(ctx.sourceEffectId !== 'TEMPEST_HERALD_DEPLOY'
              ? { actionKind: 'RETURN_TO_HAND' as const, sourceCardName: ctx.sourceCardName }
              : {}),
            ...(rest.length > 0 ? { remainingSteps: rest } : {}),
          };
          pushEvent(
            state,
            'EFFECT_TRIGGERED',
            `${ctx.sourceCardName} triggered: select 1 set enemy Strategy card to return to hand.`,
            ctx.controller,
          );
          return true;
        }

        // SELF / ENEMY_UNIT / ANY_UNIT
        if (step.target === 'SELF' && ctx.sourceUnitSlot !== undefined) {
          returnDeployedUnitToHand(
            state,
            ctx.controller,
            ctx.sourceUnitSlot,
            ctx.sourceCardName,
          );
          break;
        }
        const returnOwner =
          step.target === 'ANY_UNIT'
            ? (ctx.link?.payload.targetPlayer ?? ctx.targetPlayer ?? opp)
            : opp;
        const preTargetSlot = ctx.link?.payload.targetSlot ?? ctx.targetSlot;
        if (preTargetSlot !== undefined) {
          const target = state.players[returnOwner].deploymentZones[preTargetSlot];
          if (target && (!step.faceUpOnly || target.faceUp)) {
            returnDeployedUnitToHand(state, returnOwner, preTargetSlot, ctx.sourceCardName);
          }
          break;
        }

        const eligibleSlots: ZoneSlotIndex[] = [];
        for (const s of [0, 1, 2] as const) {
          const u = state.players[opp].deploymentZones[s];
          if (u && (!step.faceUpOnly || u.faceUp)) eligibleSlots.push(s);
        }
        if (eligibleSlots.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no eligible enemy unit to return to hand.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_ENEMY_UNIT',
          playerId: ctx.controller,
          eligibleSlots,
          reason: ctx.sourceEffectId,
          actionKind: 'RETURN_TO_HAND',
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'EXILE_TO_VOID': {
        if (step.target === 'ENEMY_UNIT') {
          const preTargetSlot = ctx.link?.payload.targetSlot ?? ctx.targetSlot;
          if (preTargetSlot !== undefined) {
            const enemy = state.players[opp].deploymentZones[preTargetSlot];
            if (enemy && (!step.faceUpOnly || enemy.faceUp)) {
              sendDeployedUnitToVoid(state, opp, preTargetSlot, ctx.sourceCardName);
            }
            break;
          }
          const eligibleSlots: ZoneSlotIndex[] = [];
          for (const s of [0, 1, 2] as const) {
            const u = state.players[opp].deploymentZones[s];
            if (u && (!step.faceUpOnly || u.faceUp)) eligibleSlots.push(s);
          }
          if (eligibleSlots.length === 0) {
            pushEvent(
              state,
              'EFFECT_NO_TARGET',
              `${ctx.sourceCardName} found no eligible enemy unit to exile.`,
              ctx.controller,
            );
            break;
          }
          state.pendingPrompt = {
            type: 'SELECT_ENEMY_UNIT',
            playerId: ctx.controller,
            eligibleSlots,
            reason: ctx.sourceEffectId,
            actionKind: 'EXILE_TO_VOID',
            sourceCardName: ctx.sourceCardName,
            ...(rest.length > 0 ? { remainingSteps: rest } : {}),
          };
          return true;
        }

        // ENEMY_FALLEN_CARD
        const eligibleInstanceIds = state.players[opp].fallenZone.map(
          (c) => c.instanceId,
        );
        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no cards in opponent's Discard Zone to exile.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_FALLEN_CARD',
          playerId: ctx.controller,
          targetPlayerId: opp,
          eligibleInstanceIds,
          actionKind: 'EXILE_TO_VOID',
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'MODIFY_STATS': {
        if (step.duration !== 'UNTIL_END_OF_TURN') {
          // CONTINUOUS stat modifiers are handled in stats.ts
          break;
        }
        const applyTemp = (owner: PlayerId, unit: DeployedUnit) => {
          const c = requireCardById(unit.instance.cardId);
          unit.tempModifiers.push({
            id: allocateId(state, 'mod'),
            sourceCardName: ctx.sourceCardName,
            atkDelta: step.atkDelta,
            defDelta: step.defDelta,
            expiresAtEndOfTurn: state.turnNumber,
          });
          const parts: string[] = [];
          if (step.atkDelta !== 0) {
            parts.push(`${step.atkDelta > 0 ? '+' : ''}${step.atkDelta} ATK`);
          }
          if (step.defDelta !== 0) {
            parts.push(`${step.defDelta > 0 ? '+' : ''}${step.defDelta} DEF`);
          }
          pushEvent(
            state,
            'UNIT_EFFECT_RESOLVED',
            `${ctx.sourceCardName} modified ${c.name} (${parts.join(' / ')}) until end of turn.`,
            ctx.controller,
            { targetOwner: owner, atkDelta: step.atkDelta, defDelta: step.defDelta },
          );
        };

        if (
          step.target === 'OWN_UNITS' ||
          step.target === 'ENEMY_UNITS' ||
          step.target === 'ALL_UNITS'
        ) {
          const owners: PlayerId[] =
            step.target === 'OWN_UNITS'
              ? [ctx.controller]
              : step.target === 'ENEMY_UNITS'
                ? [opp]
                : [0, 1];
          for (const owner of owners) {
            for (const u of state.players[owner].deploymentZones) {
              if (u && matchesUnitStepFilter(state, owner, u, step)) {
                applyTemp(owner, u);
              }
            }
          }
          break;
        }

        if (step.target === 'SELF' && ctx.sourceUnitSlot !== undefined) {
          const selfUnit =
            state.players[ctx.controller].deploymentZones[ctx.sourceUnitSlot];
          if (selfUnit && matchesUnitStepFilter(state, ctx.controller, selfUnit, step)) {
            applyTemp(ctx.controller, selfUnit);
          }
          break;
        }

        // Single-target unit buff/debuff
        const owner =
          step.target === 'ENEMY_UNIT'
            ? opp
            : (ctx.targetPlayer ?? ctx.link?.payload.targetPlayer ?? ctx.controller);
        const slot = ctx.targetSlot ?? ctx.link?.payload.targetSlot;
        if (slot !== undefined) {
          const targetUnit = state.players[owner].deploymentZones[slot];
          if (targetUnit && matchesUnitStepFilter(state, owner, targetUnit, step)) {
            applyTemp(owner, targetUnit);
          }
          break;
        }

        // Prompt if triggered unit modifies enemy unit without pre-selection
        if (step.target === 'ENEMY_UNIT') {
          const eligibleSlots: ZoneSlotIndex[] = [];
          for (const s of [0, 1, 2] as const) {
            const u = state.players[opp].deploymentZones[s];
            if (u && matchesUnitStepFilter(state, opp, u, step)) {
              eligibleSlots.push(s);
            }
          }
          if (eligibleSlots.length > 0) {
            state.pendingPrompt = {
              type: 'SELECT_ENEMY_UNIT',
              playerId: ctx.controller,
              eligibleSlots,
              reason: ctx.sourceEffectId,
              actionKind: 'MODIFY_STATS',
              atkDelta: step.atkDelta,
              defDelta: step.defDelta,
              sourceCardName: ctx.sourceCardName,
              ...(rest.length > 0 ? { remainingSteps: rest } : {}),
            };
            return true;
          }
        }
        break;
      }

      case 'SEARCH_RESERVE': {
        const eligibleInstanceIds = state.players[ctx.controller].reserveZone
          .filter((inst) => matchesCardSearchFilter(requireCardById(inst.cardId), step))
          .map((inst) => inst.instanceId);

        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no matching card in Reserve Zone.`,
            ctx.controller,
          );
          break;
        }

        state.pendingPrompt = {
          type: 'SELECT_RESERVE_CARD',
          playerId: ctx.controller,
          eligibleInstanceIds,
          reason: ctx.sourceEffectId,
          ...(ctx.sourceEffectId !== 'RIPTIDE_STALKER_FALLEN'
            ? { sourceCardName: ctx.sourceCardName }
            : {}),
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        pushEvent(
          state,
          'EFFECT_TRIGGERED',
          `${ctx.sourceCardName} triggered: choose 1 matching card from Reserve Zone.`,
          ctx.controller,
        );
        return true;
      }

      case 'RECOVER_FROM_FALLEN': {
        const eligibleInstanceIds = state.players[ctx.controller].fallenZone
          .filter((inst) => matchesCardSearchFilter(requireCardById(inst.cardId), step))
          .map((inst) => inst.instanceId);

        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no matching card in Discard Zone.`,
            ctx.controller,
          );
          break;
        }

        state.pendingPrompt = {
          type: 'SELECT_FALLEN_CARD',
          playerId: ctx.controller,
          targetPlayerId: ctx.controller,
          eligibleInstanceIds,
          actionKind: 'RECOVER_TO_HAND',
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        pushEvent(
          state,
          'EFFECT_TRIGGERED',
          `${ctx.sourceCardName} triggered: choose 1 matching card from Discard Zone to add to hand.`,
          ctx.controller,
        );
        return true;
      }

      case 'EVOLVE_SUMMON': {
        if (!ctx.link) break;
        resolveEvolveSummonStep(state, ctx.link, ctx.sourceCardName);
        break;
      }

      case 'NEGATE_ACTIVATION':
      case 'COUNTER_NEGATE_PAY': {
        if (step.action === 'COUNTER_NEGATE_PAY' && step.costType === 'DISCARD_OWN_1') {
          const ownHand = state.players[ctx.controller].hand;
          if (ownHand.length > 0) {
            const [discarded] = ownHand.splice(ownHand.length - 1, 1);
            state.players[discarded.owner].fallenZone.push(discarded);
          }
        }
        if (state.clash && ctx.link?.cancelsLinkId) {
          const targetLink = state.clash.stack.find(
            (l) => l.id === ctx.link!.cancelsLinkId,
          );
          if (targetLink && !targetLink.canceled) {
            targetLink.canceled = true;
            ctx.discardLink?.(state, targetLink);
            const canceledCard = requireCardById(targetLink.instance.cardId);
            pushEvent(
              state,
              'CLASH_CANCELED',
              `${ctx.sourceCardName} canceled ${canceledCard.name} and sent it to the Discard Zone!`,
              ctx.controller,
              { canceledCardId: canceledCard.id, canceledLinkId: targetLink.id },
            );
          }
        }
        break;
      }

      case 'NEGATE_ATTACK': {
        if (state.combat && !state.combat.negated) {
          state.combat.negated = true;
          const attackerInfo = findUnitByInstanceId(
            state,
            state.combat.attackerInstanceId,
          );
          if (attackerInfo) {
            if (step.switchAttackerToDefense) {
              attackerInfo.unit.stance = 'DEFENSE';
            }
            const attackerCard = requireCardById(attackerInfo.unit.instance.cardId);
            pushEvent(
              state,
              'EFFECT_RESOLVED',
              `${ctx.sourceCardName} negated ${attackerCard.name}'s attack${step.switchAttackerToDefense ? ' and switched it to Defense Stance' : ''}!`,
              ctx.controller,
            );
          }
        }
        break;
      }

      case 'DESTROY_ATTACKER': {
        if (state.combat) {
          const attackerInfo = findUnitByInstanceId(
            state,
            state.combat.attackerInstanceId,
          );
          if (attackerInfo) {
            const effectDef = getEffectById(ctx.sourceEffectId);
            const stats = computeUnitStats(
              state,
              attackerInfo.playerId,
              attackerInfo.unit,
            );
            const minAtk =
              effectDef?.condition?.kind === 'ATTACKER_ATK_AT_LEAST'
                ? effectDef.condition.amount
                : null;
            if (minAtk === null || stats.atk >= minAtk) {
              state.combat.negated = true;
              sendDeployedUnitToFallen(
                state,
                attackerInfo.playerId,
                attackerInfo.slot,
                ctx.sourceCardName,
              );
              pushEvent(
                state,
                'EFFECT_RESOLVED',
                `${ctx.sourceCardName} destroyed attacking ${stats.card.name} (ATK ${stats.atk}${minAtk !== null ? ` >= ${minAtk}` : ''})!`,
                ctx.controller,
              );
            } else {
              pushEvent(
                state,
                'EFFECT_FIZZLED',
                `${ctx.sourceCardName} had no effect (${stats.card.name}'s ATK ${stats.atk} is below ${minAtk}).`,
                ctx.controller,
              );
            }
          }
        }
        break;
      }

      case 'RETURN_STRATEGY_TO_HAND': {
        const owners: PlayerId[] =
          step.target === 'ALL_STRATEGY' ? [0, 1] : [opp];
        let bounced = 0;
        for (const owner of owners) {
          for (const slot of [0, 1, 2] as const) {
            const strat = state.players[owner].strategyZones[slot];
            if (!strat) continue;
            // Do not bounce the activating Instant Spell itself while resolving
            if (ctx.link && strat.instance.instanceId === ctx.link.instance.instanceId) {
              continue;
            }
            state.players[owner].strategyZones[slot] = null;
            state.players[strat.instance.owner].hand.push(strat.instance);
            returnUnitStolenByRelic(state, strat.instance.instanceId);
            bounced += 1;
            if (step.target === 'SINGLE_ENEMY_STRATEGY') break;
          }
        }
        pushEvent(
          state,
          bounced > 0 ? 'EFFECT_RESOLVED' : 'EFFECT_NO_TARGET',
          bounced > 0
            ? `${ctx.sourceCardName} returned ${bounced} Strategy Zone card(s) to their owners' hands.`
            : `${ctx.sourceCardName} found no Strategy Zone cards to return.`,
          ctx.controller,
        );
        break;
      }

      case 'EXILE_FROM_DISCARD': {
        if (hasActiveAuraLock(state, 'LOCK_DISCARD')) {
          pushEvent(
            state,
            'EFFECT_BLOCKED',
            `${ctx.sourceCardName} cannot exile cards while Discard Zone is locked.`,
            ctx.controller,
          );
          break;
        }
        const targetPlayerId: PlayerId =
          step.target === 'OWN_DISCARD'
            ? ctx.controller
            : step.target === 'ENEMY_DISCARD'
              ? opp
              : state.players[opp].fallenZone.length > 0
                ? opp
                : ctx.controller;
        const eligibleInstanceIds = state.players[targetPlayerId].fallenZone.map(
          (c) => c.instanceId,
        );
        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no cards in Discard Zone to exile.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_FALLEN_CARD',
          playerId: ctx.controller,
          targetPlayerId,
          eligibleInstanceIds,
          actionKind: 'EXILE_TO_VOID',
          count: Math.min(2, Math.max(1, step.count)),
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'RANK_UP_FROM_DISCARD': {
        if (hasActiveAuraLock(state, 'LOCK_DISCARD')) {
          pushEvent(
            state,
            'EFFECT_BLOCKED',
            `${ctx.sourceCardName} cannot Rank Up from Discard Zone while locked.`,
            ctx.controller,
          );
          break;
        }
        if (findFirstOpenUnitSlot(state, ctx.controller) === null) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} needs an open Unit Zone slot.`,
            ctx.controller,
          );
          break;
        }
        if (step.hpCost && step.hpCost > 0) {
          if (state.players[ctx.controller].hp <= step.hpCost) break;
          payHpCost(state, ctx.controller, step.hpCost, ctx.sourceCardName);
        }
        const targetPlayerId: PlayerId =
          step.targetPlayer === 'OPPONENT'
            ? opp
            : step.targetPlayer === 'ANY' &&
                state.players[ctx.controller].fallenZone.every(
                  (c) => !isUnitCard(requireCardById(c.cardId)),
                )
              ? opp
              : ctx.controller;
        const eligibleInstanceIds = state.players[targetPlayerId].fallenZone
          .filter((inst) =>
            matchesCardSearchFilter(requireCardById(inst.cardId), {
              unitOnly: true,
              maxLevel: step.maxLevel,
              affinityIndices: step.affinityIndices,
              tagIndices: step.tagIndices,
            }),
          )
          .map((inst) => inst.instanceId);
        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no eligible unit in Discard Zone.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_FALLEN_CARD',
          playerId: ctx.controller,
          targetPlayerId,
          eligibleInstanceIds,
          actionKind: 'RANK_UP_TO_FIELD',
          count: 1,
          deployStance: step.stance ?? 'ATTACK',
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'RANK_UP_FROM_HAND': {
        if (findFirstOpenUnitSlot(state, ctx.controller) === null) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} needs an open Unit Zone slot.`,
            ctx.controller,
          );
          break;
        }
        const eligibleInstanceIds = state.players[ctx.controller].hand
          .filter((inst) =>
            matchesCardSearchFilter(requireCardById(inst.cardId), {
              unitOnly: true,
              maxLevel: step.maxLevel ?? 4,
              affinityIndices: step.affinityIndices,
              tagIndices: step.tagIndices,
            }),
          )
          .map((inst) => inst.instanceId);
        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no eligible unit in hand.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_HAND_CARD',
          playerId: ctx.controller,
          eligibleInstanceIds,
          actionKind: 'RANK_UP_TO_FIELD',
          deployStance: step.stance ?? 'ATTACK',
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'RANK_UP_FROM_RESERVE': {
        if (findFirstOpenUnitSlot(state, ctx.controller) === null) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} needs an open Unit Zone slot.`,
            ctx.controller,
          );
          break;
        }
        const eligibleInstanceIds = state.players[ctx.controller].reserveZone
          .filter((inst) =>
            matchesCardSearchFilter(requireCardById(inst.cardId), {
              unitOnly: true,
              affinityIndices: step.affinityIndices,
              tagIndices: step.tagIndices,
              maxAtk: step.maxAtk,
              maxLevel: step.maxLevel,
            }),
          )
          .map((inst) => inst.instanceId);
        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no matching unit in Reserve Zone.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_RESERVE_CARD',
          playerId: ctx.controller,
          eligibleInstanceIds,
          actionKind: 'RANK_UP_TO_FIELD',
          deployStance: step.stance ?? 'ATTACK',
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'MILL_RESERVE': {
        const clampedCount = Math.min(3, Math.max(1, step.count));
        const targets: PlayerId[] =
          step.target === 'SELF'
            ? [ctx.controller]
            : step.target === 'OPPONENT'
              ? [opp]
              : [ctx.controller, opp];
        for (const pId of targets) {
          let milled = 0;
          for (let c = 0; c < clampedCount; c += 1) {
            const top = state.players[pId].reserveZone.shift();
            if (!top) break;
            state.players[top.owner].fallenZone.push(top);
            milled += 1;
          }
          pushEvent(
            state,
            'RESERVE_MILLED',
            `${ctx.sourceCardName} sent the top ${milled} card(s) of ${state.players[pId].name}'s Reserve Zone to the Discard Zone.`,
            ctx.controller,
            { targetPlayer: pId, count: milled },
          );
        }
        break;
      }

      case 'SHUFFLE_HAND_REDRAW': {
        const targets: PlayerId[] =
          step.target === 'SELF'
            ? [ctx.controller]
            : step.target === 'OPPONENT'
              ? [opp]
              : [ctx.controller, opp];
        for (const pId of targets) {
          const p = state.players[pId];
          const count = p.hand.length;
          if (count === 0) continue;
          p.reserveZone.push(...p.hand.splice(0, count));
          shuffleReserveZone(state, pId);
          for (let d = 0; d < count; d += 1) {
            drawOneCard(state, pId, ctx.sourceCardName);
            if (state.winner !== null) return false;
          }
        }
        break;
      }

      case 'SHUFFLE_DISCARD_TO_RESERVE': {
        const targetPlayerId = step.target === 'SELF' ? ctx.controller : opp;
        const eligibleInstanceIds = state.players[targetPlayerId].fallenZone
          .filter((inst) =>
            step.unitOnly ? isUnitCard(requireCardById(inst.cardId)) : true,
          )
          .map((inst) => inst.instanceId);
        if (eligibleInstanceIds.length === 0) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} found no eligible Discard Zone cards to shuffle back.`,
            ctx.controller,
          );
          break;
        }
        state.pendingPrompt = {
          type: 'SELECT_FALLEN_CARD',
          playerId: ctx.controller,
          targetPlayerId,
          eligibleInstanceIds,
          actionKind: 'SHUFFLE_TO_RESERVE',
          count: Math.min(step.count, eligibleInstanceIds.length),
          drawAfterCount: step.drawCount ?? 0,
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'REVEAL_ALL': {
        const owners: PlayerId[] = step.target === 'ALL' ? [0, 1] : [opp];
        for (const owner of owners) {
          for (const slot of [0, 1, 2] as const) {
            const u = state.players[owner].deploymentZones[slot];
            if (!u || u.faceUp) continue;
            u.faceUp = true;
            u.stance = 'DEFENSE';
            const uCard = requireCardById(u.instance.cardId);
            pushEvent(
              state,
              'CONCEALED_FLIPPED',
              `${ctx.sourceCardName} revealed Concealed ${uCard.name} into Defense Stance!`,
              owner,
              { cardId: uCard.id, slot },
            );
            if (
              (uCard.category === 'Special Unit' ||
                uCard.category === 'Evolved Unit') &&
              uCard.subtype === 'On Reveal'
            ) {
              const paused = triggerBlockUnitEffect(
                state,
                owner,
                uCard,
                'ON_REVEAL',
                ctx.initiateDiscard,
              );
              if (paused) return true;
            }
          }
        }
        break;
      }

      case 'MODIFY_STATS_PAY_HP': {
        if (state.players[ctx.controller].hp <= step.hpCost) break;
        payHpCost(state, ctx.controller, step.hpCost, ctx.sourceCardName);
        const slot =
          step.target === 'SELF'
            ? ctx.sourceUnitSlot
            : (ctx.targetSlot ?? ctx.link?.payload.targetSlot);
        if (slot !== undefined) {
          const u = state.players[ctx.controller].deploymentZones[slot];
          if (u && u.faceUp) {
            u.tempModifiers.push({
              id: allocateId(state, 'mod'),
              sourceCardName: ctx.sourceCardName,
              atkDelta: step.atkDelta,
              defDelta: step.defDelta,
              expiresAtEndOfTurn: state.turnNumber,
            });
          }
        }
        break;
      }

      case 'TRIBUTE_FOR_DAMAGE': {
        const sacSlot =
          ctx.sacrificeSlots?.[0] ??
          ctx.targetSlot ??
          ctx.sourceUnitSlot;
        if (sacSlot !== undefined && state.players[ctx.controller].deploymentZones[sacSlot]) {
          sendDeployedUnitToFallen(
            state,
            ctx.controller,
            sacSlot,
            `tributed for ${ctx.sourceCardName}`,
          );
          applyDamage(state, opp, step.amount, 'EFFECT', ctx.sourceCardName);
        }
        break;
      }

      case 'TAKE_CONTROL': {
        const openSlot = findFirstOpenUnitSlot(state, ctx.controller);
        if (openSlot === null) {
          pushEvent(
            state,
            'EFFECT_NO_TARGET',
            `${ctx.sourceCardName} requires an open Unit Zone slot.`,
            ctx.controller,
          );
          break;
        }
        const preSlot = ctx.link?.payload.targetSlot ?? ctx.targetSlot;
        if (preSlot !== undefined) {
          const enemy = state.players[opp].deploymentZones[preSlot];
          if (enemy && (!step.faceUpOnly || enemy.faceUp)) {
            state.players[opp].deploymentZones[preSlot] = null;
            enemy.controlExpiresAtEndOfTurn =
              step.duration === 'PERMANENT' ? null : state.turnNumber;
            state.players[ctx.controller].deploymentZones[openSlot] = enemy;
            const eCard = requireCardById(enemy.instance.cardId);
            pushEvent(
              state,
              'CONTROL_TAKEN',
              `${ctx.sourceCardName} took control of ${eCard.name} into Unit Zone ${openSlot + 1}!`,
              ctx.controller,
              { cardId: eCard.id, slot: openSlot },
            );
          }
          break;
        }
        const eligibleSlots: ZoneSlotIndex[] = [];
        for (const s of [0, 1, 2] as const) {
          const u = state.players[opp].deploymentZones[s];
          if (u && (!step.faceUpOnly || u.faceUp)) eligibleSlots.push(s);
        }
        if (eligibleSlots.length === 0) break;
        state.pendingPrompt = {
          type: 'SELECT_ENEMY_UNIT',
          playerId: ctx.controller,
          eligibleSlots,
          reason: ctx.sourceEffectId,
          actionKind: 'TAKE_CONTROL',
          takeControlDuration: step.duration,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'RELIC_ABSORB_UNIT': {
        const openStrat = ([0, 1, 2] as const).find(
          (s) => state.players[ctx.controller].strategyZones[s] === null,
        );
        const sourceUnit =
          ctx.sourceUnitSlot !== undefined
            ? state.players[ctx.controller].deploymentZones[ctx.sourceUnitSlot]
            : null;
        if (openStrat === undefined || !sourceUnit) break;

        const preSlot = ctx.targetSlot ?? ctx.link?.payload.targetSlot;
        if (preSlot !== undefined) {
          const enemy = state.players[opp].deploymentZones[preSlot];
          if (enemy) {
            state.players[opp].deploymentZones[preSlot] = null;
            state.players[ctx.controller].strategyZones[openStrat] = {
              instance: enemy.instance,
              faceUp: true,
              setTurn: state.turnNumber,
              equippedToInstanceId: sourceUnit.instance.instanceId,
              absorbedUnitCardId: enemy.instance.cardId,
            };
            const eCard = requireCardById(enemy.instance.cardId);
            pushEvent(
              state,
              'UNIT_ABSORBED_AS_RELIC',
              `${ctx.sourceCardName} absorbed ${eCard.name} as an equipped Relic in Strategy Zone ${openStrat + 1}!`,
              ctx.controller,
            );
          }
          break;
        }
        const eligibleSlots: ZoneSlotIndex[] = [];
        for (const s of [0, 1, 2] as const) {
          if (state.players[opp].deploymentZones[s]) eligibleSlots.push(s);
        }
        if (eligibleSlots.length === 0) break;
        state.pendingPrompt = {
          type: 'SELECT_ENEMY_UNIT',
          playerId: ctx.controller,
          eligibleSlots,
          reason: ctx.sourceEffectId,
          actionKind: 'ABSORB_AS_RELIC',
          sourceUnitSlot: ctx.sourceUnitSlot,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        return true;
      }

      case 'PREVENT_COMBAT_DAMAGE': {
        if (step.scope === 'THIS_ATTACK' && state.combat) {
          state.combat.preventCombatDamage = true;
        } else {
          if (!state.preventCombatDamageUntilTurn) {
            state.preventCombatDamageUntilTurn = [0, 0];
          }
          state.preventCombatDamageUntilTurn[ctx.controller] = state.turnNumber;
        }
        pushEvent(
          state,
          'COMBAT_DAMAGE_PREVENTED',
          `${ctx.sourceCardName} prevents Combat Damage (${step.scope === 'THIS_ATTACK' ? 'this attack' : 'this turn'}).`,
          ctx.controller,
        );
        break;
      }

      case 'PREVENT_ATTACK': {
        if (!state.preventAttackUntilTurn) {
          state.preventAttackUntilTurn = [0, 0];
        }
        const targetTurn =
          step.scope === 'OPPONENT_NEXT_TURN'
            ? state.turnNumber + 1
            : state.turnNumber;
        state.preventAttackUntilTurn[opp] = Math.max(
          state.preventAttackUntilTurn[opp],
          targetTurn,
        );
        if (state.combat && step.scope === 'OPPONENT_THIS_TURN') {
          state.combat.negated = true;
        }
        pushEvent(
          state,
          'ATTACKS_PREVENTED',
          `${ctx.sourceCardName} prevents ${state.players[opp].name} from declaring attacks.`,
          ctx.controller,
        );
        break;
      }

      case 'REDIRECT_ATTACK_TARGET': {
        if (step.mode === 'SNARE_REDIRECT' && state.combat) {
          const defUnits = ([0, 1, 2] as const).filter(
            (s) =>
              s !== state.combat!.targetSlot &&
              state.players[state.combat!.defenderPlayer].deploymentZones[s] !== null,
          );
          if (defUnits.length > 0) {
            const newSlot = defUnits[0];
            const newUnit =
              state.players[state.combat.defenderPlayer].deploymentZones[newSlot]!;
            state.combat.targetSlot = newSlot;
            state.combat.targetInstanceId = newUnit.instance.instanceId;
            pushEvent(
              state,
              'ATTACK_REDIRECTED',
              `${ctx.sourceCardName} redirected the attack to Unit Zone ${newSlot + 1}!`,
              ctx.controller,
            );
          }
        }
        break;
      }

      case 'MODAL_CHOICE': {
        state.pendingPrompt = {
          type: 'SELECT_MODAL_CHOICE',
          playerId: ctx.controller,
          options: step.options,
          reason: ctx.sourceEffectId,
          sourceCardName: ctx.sourceCardName,
          ...(rest.length > 0 ? { remainingSteps: rest } : {}),
        };
        pushEvent(
          state,
          'MODAL_PROMPT_OPENED',
          `${ctx.sourceCardName}: choose 1 of 2 effects.`,
          ctx.controller,
        );
        return true;
      }

      case 'PROTECT_FROM_DESTRUCTION': {
        // When executed as a one-shot Snare/Instant effect, grant once-per-turn protection for this turn
        const slotsToProtect: ZoneSlotIndex[] =
          step.scope === 'OWN_UNITS'
            ? ([0, 1, 2] as const).filter(
                (s) => state.players[ctx.controller].deploymentZones[s] !== null,
              )
            : state.combat &&
                state.combat.defenderPlayer === ctx.controller &&
                state.combat.targetSlot !== null
              ? [state.combat.targetSlot]
              : ctx.sourceUnitSlot !== undefined
                ? [ctx.sourceUnitSlot]
                : [];
        for (const s of slotsToProtect) {
          const u = state.players[ctx.controller].deploymentZones[s];
          if (u) {
            u.tempProtectionUntilTurn = state.turnNumber;
            u.tempProtectionCause = step.protectFrom;
            u.tempProtectionSourceName = ctx.sourceCardName;
          }
        }
        if (slotsToProtect.length > 0) {
          pushEvent(
            state,
            'EFFECT_RESOLVED',
            `${ctx.sourceCardName} protected ${slotsToProtect.length === 1 ? 'a friendly unit' : 'your units'} from destruction once this turn.`,
            ctx.controller,
          );
        }
        break;
      }

      case 'GRANT_KEYWORD':
      case 'AURA_LOCK':
      case 'AUTO_RETURN_TO_HAND_END':
      case 'EXILE_COMBAT_DEFEATED':
      case 'CAN_ATTACK_DIRECTLY':
      case 'MULTI_ATTACK':
      case 'FRAGILE_IF_TARGETED':
      case 'RELIC_STEAL':
      case 'DISABLE_STRATEGY_TYPE':
      case 'SPECIAL_DEPLOY_TO_OPPONENT':
      case 'FREE_PROMOTE_CONDITION':
        // Continuous/ongoing/trigger-handled mechanics evaluated in auraRules.ts / stats.ts / combat.ts / engine.ts
        break;
    }
  }

  return false;
}

function resolveEvolveSummonStep(
  state: GameState,
  link: ClashLink,
  sourceCardName: string,
): void {
  const controller = link.controller;
  const evoId = link.payload.evolutionInstanceId;
  const matIds = link.payload.materialInstanceIds;
  const deploySlot = link.payload.targetDeploymentSlot;
  const evolveStance = link.payload.evolveStance ?? 'ATTACK';

  if (!evoId || !matIds || deploySlot === undefined) return;

  const player = state.players[controller];
  const evoIdx = player.evolutionZone.findIndex((c) => c.instanceId === evoId);
  if (evoIdx === -1) return;

  const evoInstance = player.evolutionZone[evoIdx];
  const evoCard = requireCardById(evoInstance.cardId);
  if (evoCard.category !== 'Evolved Unit') return;

  // Verify all materials still exist in hand or controller's Deployment Zone
  const matLocations: Array<
    | { zone: 'HAND'; handIndex: number }
    | { zone: 'FIELD'; slot: ZoneSlotIndex }
  > = [];
  for (const mId of matIds) {
    const hIdx = player.hand.findIndex((c) => c.instanceId === mId);
    if (hIdx !== -1) {
      matLocations.push({ zone: 'HAND', handIndex: hIdx });
      continue;
    }
    let foundSlot: ZoneSlotIndex | null = null;
    for (const s of [0, 1, 2] as const) {
      if (player.deploymentZones[s]?.instance.instanceId === mId) {
        foundSlot = s;
        break;
      }
    }
    if (foundSlot !== null) {
      matLocations.push({ zone: 'FIELD', slot: foundSlot });
      continue;
    }
    pushEvent(
      state,
      'EFFECT_FIZZLED',
      `${sourceCardName} fizzled because a required Evolution material was no longer available.`,
      controller,
    );
    return;
  }

  // Validate target Deployment Zone will be open (empty now OR vacated by a field material)
  // BEFORE moving any materials to the Fallen Zone!
  const willVacateSlots = new Set<ZoneSlotIndex>();
  for (const loc of matLocations) {
    if (loc.zone === 'FIELD') willVacateSlots.add(loc.slot);
  }
  if (
    player.deploymentZones[deploySlot] !== null &&
    !willVacateSlots.has(deploySlot)
  ) {
    pushEvent(
      state,
      'EFFECT_FIZZLED',
      `${sourceCardName} fizzled because Deployment Zone ${deploySlot + 1} was occupied.`,
      controller,
    );
    return;
  }

  // Send field materials to Fallen Zone (cleans up Relics & queues On Fallen)
  for (const loc of matLocations) {
    if (loc.zone === 'FIELD') {
      sendDeployedUnitToFallen(
        state,
        controller,
        loc.slot,
        `Evolution material for ${evoCard.name}`,
      );
    }
  }
  // Send hand materials to Fallen Zone
  for (const mId of matIds) {
    const idx = player.hand.findIndex((c) => c.instanceId === mId);
    if (idx !== -1) {
      const [removed] = player.hand.splice(idx, 1);
      state.players[removed.owner].fallenZone.push(removed);
    }
  }

  // Remove from Evolution Zone and place into Deployment Zone
  player.evolutionZone.splice(evoIdx, 1);
  player.deploymentZones[deploySlot] = {
    instance: evoInstance,
    stance: evolveStance,
    faceUp: true,
    enteredTurn: state.turnNumber,
    stanceChangedThisTurn: false,
    hasAttackedThisTurn: false,
    tempModifiers: [],
  };

  pushEvent(
    state,
    'UNIT_EVOLVED',
    `${player.name} Evolved ${evoCard.name} into Deployment Zone ${deploySlot + 1}!`,
    controller,
    { cardId: evoCard.id, instanceId: evoInstance.instanceId, slot: deploySlot },
  );
}

/**
 * Resolves any non-canceled Clash link using `effects.json`.
 */
export function resolveBlockClashLink(
  state: GameState,
  link: ClashLink,
  initiateDiscard: (state: GameState, spec: DiscardEffectSpec, remainingSteps?: EffectStep[]) => boolean,
  discardLink: (state: GameState, link: ClashLink) => void,
): void {
  const card = requireCardById(link.instance.cardId);
  const controller = link.controller;
  const effect = getEffectById(card.effectId);

  if (!effect || effect.mode !== 'BLOCK') {
    logUnimplementedEffect(state, controller, card.name, card.effectId);
    discardLink(state, link);
    return;
  }

  // 1. Divine Intervention (Field)
  if (card.category === 'Divine Intervention' || effect.trigger === 'DIVINE_INTERVENTION') {
    if (state.divineIntervention) {
      const prev = state.divineIntervention.instance;
      state.players[prev.owner].fallenZone.push(prev);
      const prevCard = requireCardById(prev.cardId);
      pushEvent(
        state,
        'DIVINE_INTERVENTION_REPLACED',
        `${prevCard.name} was replaced and sent to ${state.players[prev.owner].name}'s Discard Zone.`,
        controller,
      );
    }
    state.divineIntervention = {
      instance: link.instance,
      controller,
    };
    pushEvent(
      state,
      'DIVINE_INTERVENTION_ACTIVE',
      `${card.name} is now active in the Divine Intervention Zone!`,
      controller,
    );
    return;
  }

  // 2. Relic / Gear Spell
  if (card.category === 'Spell Card' && (card.subtype === 'Relic / Gear' || effect.trigger === 'RELIC')) {
    const targetPlayer = link.payload.targetPlayer;
    const targetSlot = link.payload.targetSlot;
    const strategySlot = link.strategySlot;
    if (
      targetPlayer !== undefined &&
      targetSlot !== undefined &&
      strategySlot !== null
    ) {
      const targetUnit = state.players[targetPlayer].deploymentZones[targetSlot];
      const stratSlotCard = state.players[controller].strategyZones[strategySlot];
      if (targetUnit && targetUnit.faceUp && stratSlotCard) {
        const isRelicSteal = effect.steps.some((s) => s.action === 'RELIC_STEAL');
        if (isRelicSteal && targetPlayer !== controller) {
          const openSlot = findFirstOpenUnitSlot(state, controller);
          if (openSlot === null) {
            pushEvent(
              state,
              'EFFECT_FIZZLED',
              `${card.name} fizzled because no open Unit Zone slot was available.`,
              controller,
            );
            discardLink(state, link);
            return;
          }
          state.players[targetPlayer].deploymentZones[targetSlot] = null;
          targetUnit.stolenByRelicInstanceId = link.instance.instanceId;
          state.players[controller].deploymentZones[openSlot] = targetUnit;
        }
        stratSlotCard.equippedToInstanceId = targetUnit.instance.instanceId;
        const unitCard = requireCardById(targetUnit.instance.cardId);
        pushEvent(
          state,
          'RELIC_EQUIPPED',
          `${card.name} equipped to ${unitCard.name}${isRelicSteal ? ' and took control of it' : ''}.`,
          controller,
          {
            relicInstanceId: link.instance.instanceId,
            unitInstanceId: targetUnit.instance.instanceId,
          },
        );
        return;
      }
    }
    pushEvent(
      state,
      'EFFECT_FIZZLED',
      `${card.name} had no valid target and was sent to the Discard Zone.`,
      controller,
    );
    discardLink(state, link);
    return;
  }

  // 3. Aura Spell — remains face-up in Strategy Zone!
  if (card.category === 'Spell Card' && (card.subtype === 'Aura' || effect.trigger === 'AURA')) {
    pushEvent(
      state,
      'AURA_ACTIVE',
      `${card.name} is now active in ${state.players[controller].name}'s Strategy Zone!`,
      controller,
      { cardId: card.id, strategySlot: link.strategySlot },
    );
    return;
  }

  // 4. Instant Spell / Snare Trap / Counter Trap
  if (effect.cost?.kind === 'SKIP_NEXT_DRAW') {
    if (!state.skipNextDrawPhase) state.skipNextDrawPhase = [false, false];
    state.skipNextDrawPhase[controller] = true;
  }
  const stepsToRun: EffectStep[] =
    effect.cost?.kind === 'DISCARD_SELF' && effect.cost.count > 0
      ? [
          {
            action: 'DISCARD',
            count: effect.cost.count,
            discardMode: 'OWN_HAND',
          },
          ...effect.steps,
        ]
      : effect.steps;

  executeBlockSteps(state, stepsToRun, {
    controller,
    sourceCardName: card.name,
    sourceEffectId: effect.id,
    link,
    sacrificeSlots: link.payload.sacrificeSlots,
    initiateDiscard,
    discardLink,
  });

  discardLink(state, link);
}

/**
 * Checks if a triggered unit effect (`ON_DEPLOY` / `ON_REVEAL` / `ON_FALLEN`) has at least one
 * valid target before marking Hard Once Per Turn used (matching starter unit behavior).
 */
function hasPreTriggerTarget(
  state: GameState,
  playerId: PlayerId,
  effect: EffectDefinition,
): boolean {
  if (effect.steps.length === 0) return false;
  const first = effect.steps[0];
  const opp = opponentOf(playerId);

  if (first.action === 'SWITCH_STANCE' || first.action === 'CHANGE_STANCE') {
    const owners: PlayerId[] =
      first.target === 'OWN_UNIT'
        ? [playerId]
        : first.target === 'ANY_UNIT'
          ? [0, 1]
          : [opp];
    return owners.some((owner) =>
      [0, 1, 2].some((s) => {
        const u = state.players[owner].deploymentZones[s];
        return u !== null && matchesUnitStepFilter(state, owner, u, first);
      }),
    );
  }
  if (first.action === 'FORCE_CONCEAL' && first.target !== 'SELF') {
    const owners: PlayerId[] = first.target === 'ANY_FACE_UP_UNIT' ? [0, 1] : [opp];
    return owners.some((owner) =>
      state.players[owner].deploymentZones.some((u) => u !== null && u.faceUp),
    );
  }
  if (first.action === 'RETURN_TO_HAND' && first.target === 'ENEMY_SET_STRATEGY') {
    return state.players[opp].strategyZones.some((st) => st !== null && !st.faceUp);
  }
  if (first.action === 'RETURN_TO_HAND' && first.target === 'ENEMY_UNIT') {
    return state.players[opp].deploymentZones.some(
      (u) => u !== null && (!first.faceUpOnly || u.faceUp),
    );
  }
  if (first.action === 'DESTROY_UNIT') {
    const scope = first.targetScope ?? 'SINGLE';
    const owners: PlayerId[] = scope === 'ALL' ? [0, 1] : [opp];
    return owners.some((owner) =>
      [0, 1, 2].some((s) => {
        const u = state.players[owner].deploymentZones[s];
        return u !== null && matchesUnitStepFilter(state, owner, u, first);
      }),
    );
  }
  if (first.action === 'RANK_UP_FROM_DISCARD') {
    if (hasActiveAuraLock(state, 'LOCK_DISCARD')) return false;
    if (findFirstOpenUnitSlot(state, playerId) === null) return false;
    const tId = first.targetPlayer === 'OPPONENT' ? opp : playerId;
    return state.players[tId].fallenZone.some((inst) =>
      matchesCardSearchFilter(requireCardById(inst.cardId), {
        unitOnly: true,
        maxLevel: first.maxLevel,
        affinityIndices: first.affinityIndices,
        tagIndices: first.tagIndices,
      }),
    );
  }
  if (first.action === 'RANK_UP_FROM_HAND') {
    if (findFirstOpenUnitSlot(state, playerId) === null) return false;
    return state.players[playerId].hand.some((inst) =>
      matchesCardSearchFilter(requireCardById(inst.cardId), {
        unitOnly: true,
        maxLevel: first.maxLevel ?? 4,
        affinityIndices: first.affinityIndices,
        tagIndices: first.tagIndices,
      }),
    );
  }
  if (first.action === 'RANK_UP_FROM_RESERVE') {
    if (findFirstOpenUnitSlot(state, playerId) === null) return false;
    return state.players[playerId].reserveZone.some((inst) =>
      matchesCardSearchFilter(requireCardById(inst.cardId), {
        unitOnly: true,
        affinityIndices: first.affinityIndices,
        tagIndices: first.tagIndices,
        maxAtk: first.maxAtk,
        maxLevel: first.maxLevel,
      }),
    );
  }
  if (first.action === 'EXILE_FROM_DISCARD') {
    if (hasActiveAuraLock(state, 'LOCK_DISCARD')) return false;
    if (first.target === 'ANY_DISCARD') {
      return (
        state.players[opp].fallenZone.length > 0 ||
        state.players[playerId].fallenZone.length > 0
      );
    }
    const tId = first.target === 'OWN_DISCARD' ? playerId : opp;
    return state.players[tId].fallenZone.length > 0;
  }
  if (first.action === 'DESTROY_BACKROW' && first.target === 'ENEMY_SET_STRATEGY') {
    return state.players[opp].strategyZones.some((st) => st !== null && !st.faceUp);
  }
  if (first.action === 'EXILE_TO_VOID') {
    if (first.target === 'ENEMY_UNIT') {
      return state.players[opp].deploymentZones.some(
        (u) => u !== null && (!first.faceUpOnly || u.faceUp),
      );
    }
    return state.players[opp].fallenZone.length > 0;
  }
  if (first.action === 'SEARCH_RESERVE') {
    return state.players[playerId].reserveZone.some((inst) =>
      matchesCardSearchFilter(requireCardById(inst.cardId), first),
    );
  }
  if (first.action === 'RECOVER_FROM_FALLEN') {
    return state.players[playerId].fallenZone.some((inst) =>
      matchesCardSearchFilter(requireCardById(inst.cardId), first),
    );
  }
  return true;
}

/**
 * Triggers a unit's block effect for `ON_DEPLOY`, `ON_REVEAL`, or `ON_FALLEN`.
 * Returns `true` if a PendingPrompt was opened.
 */
export function triggerBlockUnitEffect(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
  expectedTrigger: 'ON_DEPLOY' | 'ON_REVEAL' | 'ON_FALLEN',
  initiateDiscard: (state: GameState, spec: DiscardEffectSpec, remainingSteps?: EffectStep[]) => boolean,
): boolean {
  if (state.winner !== null) return false;
  const effect = getEffectById(card.effectId);
  if (!effect || effect.mode !== 'BLOCK') {
    logUnimplementedEffect(state, playerId, card.name, card.effectId);
    return false;
  }
  if (effect.trigger !== expectedTrigger) return false;

  if (effect.hardOncePerTurn && hasUsedEffectThisTurn(state, playerId, card.name)) {
    if (expectedTrigger === 'ON_FALLEN') {
      pushEvent(
        state,
        'EFFECT_HOPT_SKIPPED',
        `${card.name}'s On Fallen skipped (Hard Once Per Turn already used).`,
        playerId,
      );
    }
    return false;
  }

  // If the first step requires a target and none exists, log EFFECT_NO_TARGET without burning HOPT
  if (!hasPreTriggerTarget(state, playerId, effect)) {
    pushEvent(
      state,
      'EFFECT_NO_TARGET',
      `${card.name}'s ${card.subtype ?? expectedTrigger} found no valid target.`,
      playerId,
    );
    return false;
  }

  if (effect.hardOncePerTurn) {
    markEffectUsedThisTurn(state, playerId, card.name);
  }

  if (expectedTrigger === 'ON_REVEAL' || expectedTrigger === 'ON_FALLEN') {
    pushEvent(
      state,
      'EFFECT_TRIGGERED',
      `${card.name}'s ${expectedTrigger === 'ON_REVEAL' ? 'On Reveal' : 'On Fallen'} triggered!`,
      playerId,
    );
  }

  return executeBlockSteps(state, effect.steps, {
    controller: playerId,
    sourceCardName: card.name,
    sourceEffectId: effect.id,
    initiateDiscard,
  });
}

/**
 * Combat Step 6 Ongoing combat-destruction trigger (e.g., Tidebreaker Colossus).
 * Enforces the on-field guardrail (unit must still remain on the field after combat).
 */
export function triggerBlockCombatDestroyOngoing(
  state: GameState,
  controller: PlayerId,
  slot: ZoneSlotIndex,
  card: CardDefinition,
  initiateDiscard: (state: GameState, spec: DiscardEffectSpec, remainingSteps?: EffectStep[]) => boolean,
): void {
  if (state.winner !== null) return;
  const stillOnField = state.players[controller].deploymentZones[slot] !== null;
  if (!stillOnField) return;

  const effect = getEffectById(card.effectId);
  if (
    !effect ||
    effect.mode !== 'BLOCK' ||
    effect.trigger !== 'ONGOING' ||
    effect.condition?.kind !== 'ON_COMBAT_DESTROY_ALIVE'
  ) {
    return;
  }

  if (effect.hardOncePerTurn && hasUsedEffectThisTurn(state, controller, card.name)) {
    return;
  }

  if (effect.hardOncePerTurn) {
    markEffectUsedThisTurn(state, controller, card.name);
  }

  pushEvent(
    state,
    'EFFECT_TRIGGERED',
    `${card.name}'s Ongoing effect triggered after destroying an enemy unit in combat!`,
    controller,
  );

  executeBlockSteps(state, effect.steps, {
    controller,
    sourceCardName: card.name,
    sourceEffectId: effect.id,
    sourceUnitSlot: slot,
    initiateDiscard,
  });
}

/**
 * ER-30 / ER-31: Combat Step 6 Ongoing Combat Damage trigger (e.g., Blind/Revealed Opponent Discard on hit).
 */
export function triggerBlockCombatDamageOngoing(
  state: GameState,
  controller: PlayerId,
  slot: ZoneSlotIndex,
  card: CardDefinition,
  initiateDiscard: (state: GameState, spec: DiscardEffectSpec, remainingSteps?: EffectStep[]) => boolean,
): void {
  if (state.winner !== null) return;
  const stillOnField = state.players[controller].deploymentZones[slot] !== null;
  if (!stillOnField) return;

  const effect = getEffectById(card.effectId);
  if (
    !effect ||
    effect.mode !== 'BLOCK' ||
    effect.trigger !== 'ONGOING' ||
    effect.condition?.kind !== 'ON_COMBAT_DAMAGE'
  ) {
    return;
  }

  if (effect.hardOncePerTurn && hasUsedEffectThisTurn(state, controller, card.name)) {
    return;
  }

  if (effect.hardOncePerTurn) {
    markEffectUsedThisTurn(state, controller, card.name);
  }

  pushEvent(
    state,
    'EFFECT_TRIGGERED',
    `${card.name}'s Ongoing effect triggered on dealing Combat Damage!`,
    controller,
  );

  executeBlockSteps(state, effect.steps, {
    controller,
    sourceCardName: card.name,
    sourceEffectId: effect.id,
    sourceUnitSlot: slot,
    initiateDiscard,
  });
}

/**
 * Inspects an `Active (Once per turn)` unit on the field to report legality & targets for Engine, AI, and UI.
 */
export function getBlockActiveUnitTargets(
  state: GameState,
  playerId: PlayerId,
  slot: ZoneSlotIndex,
): ActiveUnitTargetSpec {
  const unit = state.players[playerId].deploymentZones[slot];
  if (!unit || !unit.faceUp) {
    return { canActivate: false, requiresTarget: false, targets: [], reason: 'Unit not face-up' };
  }
  const card = requireCardById(unit.instance.cardId);
  if (
    (card.category !== 'Special Unit' && card.category !== 'Evolved Unit') ||
    card.subtype !== 'Active (Once per turn)'
  ) {
    return { canActivate: false, requiresTarget: false, targets: [], reason: 'No Active effect' };
  }
  const effect = getEffectById(card.effectId);
  if (!effect || effect.mode !== 'BLOCK' || effect.trigger !== 'ACTIVE_OPT') {
    return {
      canActivate: false,
      requiresTarget: false,
      targets: [],
      reason: 'Needs Engine Code',
    };
  }
  if (effect.hardOncePerTurn && hasUsedEffectThisTurn(state, playerId, card.name)) {
    return {
      canActivate: false,
      requiresTarget: false,
      targets: [],
      reason: 'Already used this turn',
    };
  }
  const player = state.players[playerId];
  if (effect.cost?.kind === 'PAY_HP' && player.hp <= effect.cost.amount) {
    return {
      canActivate: false,
      requiresTarget: false,
      targets: [],
      reason: `Needs > ${effect.cost.amount} HP`,
    };
  }
  if (effect.cost?.kind === 'DISCARD_SELF' && player.hand.length < effect.cost.count) {
    return {
      canActivate: false,
      requiresTarget: false,
      targets: [],
      reason: `Needs ${effect.cost.count} card(s) in hand`,
    };
  }

  const opp = opponentOf(playerId);
  for (const step of effect.steps) {
    if (
      step.action === 'MODIFY_STATS' &&
      step.duration === 'UNTIL_END_OF_TURN' &&
      (step.target === 'OTHER_ALLY_UNIT' ||
        step.target === 'ALLY_UNIT' ||
        step.target === 'ENEMY_UNIT')
    ) {
      const owner = step.target === 'ENEMY_UNIT' ? opp : playerId;
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        if (step.target === 'OTHER_ALLY_UNIT' && owner === playerId && s === slot) {
          continue;
        }
        const u = state.players[owner].deploymentZones[s];
        if (u && matchesUnitStepFilter(state, owner, u, step)) {
          targets.push({ playerId: owner, slot: s });
        }
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No valid target' : undefined,
      };
    }

    if (step.action === 'DESTROY_UNIT') {
      const owners: PlayerId[] = step.target === 'ANY_UNIT' ? [0, 1] : [opp];
      const targets: SpellTargetCandidate[] = [];
      for (const owner of owners) {
        for (const s of [0, 1, 2] as const) {
          const u = state.players[owner].deploymentZones[s];
          if (u && matchesUnitStepFilter(state, owner, u, step)) {
            targets.push({ playerId: owner, slot: s });
          }
        }
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No valid target' : undefined,
      };
    }

    if (step.action === 'RETURN_TO_HAND' && step.target === 'ENEMY_UNIT') {
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        const u = state.players[opp].deploymentZones[s];
        if (u && (!step.faceUpOnly || u.faceUp)) {
          targets.push({ playerId: opp, slot: s });
        }
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No valid target' : undefined,
      };
    }

    if (step.action === 'EXILE_TO_VOID' && step.target === 'ENEMY_UNIT') {
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        const u = state.players[opp].deploymentZones[s];
        if (u && (!step.faceUpOnly || u.faceUp)) {
          targets.push({ playerId: opp, slot: s });
        }
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No valid target' : undefined,
      };
    }

    if (step.action === 'SWITCH_STANCE' || step.action === 'CHANGE_STANCE') {
      const owner = step.target === 'OWN_UNIT' ? playerId : opp;
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        const u = state.players[owner].deploymentZones[s];
        if (u && matchesUnitStepFilter(state, owner, u, step)) {
          targets.push({ playerId: owner, slot: s });
        }
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No valid target' : undefined,
      };
    }

    if (step.action === 'FORCE_CONCEAL' && step.target !== 'SELF') {
      const owners: PlayerId[] = step.target === 'ANY_FACE_UP_UNIT' ? [0, 1] : [opp];
      const targets: SpellTargetCandidate[] = [];
      for (const owner of owners) {
        for (const s of [0, 1, 2] as const) {
          const u = state.players[owner].deploymentZones[s];
          if (u && u.faceUp) targets.push({ playerId: owner, slot: s });
        }
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No face-up unit to conceal' : undefined,
      };
    }

    if (step.action === 'TAKE_CONTROL') {
      if (findFirstOpenUnitSlot(state, playerId) === null) {
        return {
          canActivate: false,
          requiresTarget: true,
          targets: [],
          reason: 'No open Unit Zone slot',
        };
      }
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        const u = state.players[opp].deploymentZones[s];
        if (u && (!step.faceUpOnly || u.faceUp)) targets.push({ playerId: opp, slot: s });
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No valid target' : undefined,
      };
    }

    if (step.action === 'RELIC_ABSORB_UNIT') {
      const hasOpenStrat = state.players[playerId].strategyZones.some((s) => s === null);
      if (!hasOpenStrat) {
        return {
          canActivate: false,
          requiresTarget: true,
          targets: [],
          reason: 'No open Strategy Zone slot',
        };
      }
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        if (state.players[opp].deploymentZones[s]) targets.push({ playerId: opp, slot: s });
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No enemy unit to absorb' : undefined,
      };
    }

    if (step.action === 'MODIFY_STATS_PAY_HP') {
      if (player.hp <= step.hpCost) {
        return {
          canActivate: false,
          requiresTarget: false,
          targets: [],
          reason: `Needs > ${step.hpCost} HP`,
        };
      }
      if (step.target === 'SELF') {
        return { canActivate: true, requiresTarget: false, targets: [] };
      }
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        const u = state.players[playerId].deploymentZones[s];
        if (u && u.faceUp) targets.push({ playerId, slot: s });
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: true,
        targets,
        reason: targets.length === 0 ? 'No valid ally unit' : undefined,
      };
    }

    if (step.action === 'TRIBUTE_FOR_DAMAGE') {
      const targets: SpellTargetCandidate[] = [];
      for (const s of [0, 1, 2] as const) {
        if (state.players[playerId].deploymentZones[s]) {
          targets.push({ playerId, slot: s });
        }
      }
      return {
        canActivate: targets.length > 0,
        requiresTarget: false,
        targets,
        reason: targets.length === 0 ? 'No unit to tribute' : undefined,
      };
    }
    if (step.action === 'SHUFFLE_DISCARD_TO_RESERVE') {
      const targetPlayerId = step.target === 'SELF' ? playerId : opp;
      const eligible = state.players[targetPlayerId].fallenZone.filter((inst) =>
        step.unitOnly ? isUnitCard(requireCardById(inst.cardId)) : true,
      );
      return {
        canActivate: eligible.length > 0,
        requiresTarget: false,
        targets: [],
        reason: eligible.length === 0 ? 'No eligible cards in Discard Zone' : undefined,
      };
    }
  }

  return { canActivate: true, requiresTarget: false, targets: [] };
}

/**
 * Executes a face-up unit's `Active (Once per turn)` block effect during Action Phase.
 */
export function executeBlockActiveUnitEffect(
  state: GameState,
  playerId: PlayerId,
  slot: ZoneSlotIndex,
  targetPlayer: PlayerId | undefined,
  targetSlot: ZoneSlotIndex | undefined,
  initiateDiscard: (state: GameState, spec: DiscardEffectSpec, remainingSteps?: EffectStep[]) => boolean,
  sacrificeSlots?: ZoneSlotIndex[],
): void {
  const unit = state.players[playerId].deploymentZones[slot];
  if (!unit || !unit.faceUp) {
    throw new EngineError('INVALID_UNIT', 'No face-up unit in that Deployment Zone.');
  }

  const card = requireCardById(unit.instance.cardId);
  if (
    (card.category !== 'Special Unit' && card.category !== 'Evolved Unit') ||
    card.subtype !== 'Active (Once per turn)'
  ) {
    throw new EngineError(
      'NO_ACTIVE_EFFECT',
      `${card.name} does not have an Active (Once per turn) effect.`,
    );
  }

  const effect = getEffectById(card.effectId);
  if (!effect || effect.mode !== 'BLOCK' || effect.trigger !== 'ACTIVE_OPT') {
    throw new EngineError(
      'EFFECT_UNIMPLEMENTED',
      `${card.name} requires custom engine code (Needs Engine Code).`,
    );
  }

  if (effect.hardOncePerTurn && hasUsedEffectThisTurn(state, playerId, card.name)) {
    throw new EngineError(
      'HOPT_USED',
      `${card.name}'s effect can only be used once per turn.`,
    );
  }

  const spec = getBlockActiveUnitTargets(state, playerId, slot);
  if (!spec.canActivate) {
    throw new EngineError(
      'INVALID_TARGET',
      spec.reason ?? `${card.name} cannot activate right now.`,
    );
  }

  if (spec.requiresTarget) {
    if (targetPlayer === undefined || targetSlot === undefined) {
      throw new EngineError(
        'INVALID_TARGET',
        `${card.name} requires a valid target unit.`,
      );
    }
    const valid = spec.targets.some(
      (t) => t.playerId === targetPlayer && t.slot === targetSlot,
    );
    if (!valid) {
      throw new EngineError(
        'INVALID_TARGET',
        `Selected target is not valid for ${card.name}.`,
      );
    }
  }

  if (effect.hardOncePerTurn) {
    markEffectUsedThisTurn(state, playerId, card.name);
  }

  if (effect.cost?.kind === 'PAY_HP' && effect.cost.amount > 0) {
    payHpCost(state, playerId, effect.cost.amount, card.name);
    if (state.winner !== null) return;
  }

  const stepsToRun: EffectStep[] =
    effect.cost?.kind === 'DISCARD_SELF' && effect.cost.count > 0
      ? [
          { action: 'DISCARD', count: effect.cost.count, discardMode: 'OWN_HAND' },
          ...effect.steps,
        ]
      : effect.steps;

  executeBlockSteps(state, stepsToRun, {
    controller: playerId,
    sourceCardName: card.name,
    sourceEffectId: effect.id,
    sourceUnitSlot: slot,
    targetPlayer,
    targetSlot,
    sacrificeSlots,
    initiateDiscard,
  });
}

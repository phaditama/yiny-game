import { isUnitCard, requireCardById } from '../data';
import {
  getBlockActiveUnitTargets,
  getRequiredSacrifices,
  type CardInstance,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '../engine';
import type { ActiveRelicTether } from './types';

export function opponentId(p: PlayerId): PlayerId {
  return p === 0 ? 1 : 0;
}

export function getEmptyDeploymentSlots(
  state: GameState,
  playerId: PlayerId,
): ZoneSlotIndex[] {
  const slots: ZoneSlotIndex[] = [];
  for (const s of [0, 1, 2] as const) {
    if (state.players[playerId].deploymentZones[s] === null) slots.push(s);
  }
  return slots;
}

export function getOccupiedDeploymentSlots(
  state: GameState,
  playerId: PlayerId,
): ZoneSlotIndex[] {
  const slots: ZoneSlotIndex[] = [];
  for (const s of [0, 1, 2] as const) {
    if (state.players[playerId].deploymentZones[s] !== null) slots.push(s);
  }
  return slots;
}

export function getEmptyStrategySlots(
  state: GameState,
  playerId: PlayerId,
): ZoneSlotIndex[] {
  const slots: ZoneSlotIndex[] = [];
  for (const s of [0, 1, 2] as const) {
    if (state.players[playerId].strategyZones[s] === null) slots.push(s);
  }
  return slots;
}

export function getActiveUnitEffectTargets(
  state: GameState,
  playerId: PlayerId,
  slot: ZoneSlotIndex,
): {
  eligible: Array<{ playerId: PlayerId; slot: ZoneSlotIndex }>;
  requiresTarget?: boolean;
  canActivate?: boolean;
  reason?: string;
} {
  const spec = getBlockActiveUnitTargets(state, playerId, slot);
  return {
    eligible: spec.targets,
    requiresTarget: spec.requiresTarget,
    canActivate: spec.canActivate,
    reason: spec.reason,
  };
}

export interface LegalEvolutionOption {
  evoInstance: CardInstance;
  evoName: string;
  materialChoices: Array<{
    materialName: string;
    candidates: Array<{
      instance: CardInstance;
      source: 'HAND' | 'FIELD';
      slot?: ZoneSlotIndex;
    }>;
  }>;
  canEvolve: boolean;
}

export function getLegalEvolutionOptions(
  state: GameState,
  playerId: PlayerId,
): LegalEvolutionOption[] {
  const player = state.players[playerId];
  const results: LegalEvolutionOption[] = [];

  for (const evoInstance of player.evolutionZone) {
    const evoCard = requireCardById(evoInstance.cardId);
    if (evoCard.category !== 'Evolved Unit') continue;

    const materialChoices = evoCard.materials.map((materialId) => {
      const matDef = requireCardById(materialId);
      const candidates: Array<{
        instance: CardInstance;
        source: 'HAND' | 'FIELD';
        slot?: ZoneSlotIndex;
      }> = [];
      for (const h of player.hand) {
        if (requireCardById(h.cardId).id === matDef.id) {
          candidates.push({ instance: h, source: 'HAND' });
        }
      }
      for (const s of [0, 1, 2] as const) {
        const u = player.deploymentZones[s];
        if (u && requireCardById(u.instance.cardId).id === matDef.id) {
          candidates.push({ instance: u.instance, source: 'FIELD', slot: s });
        }
      }
      return { materialName: matDef.name, candidates };
    });

    const hasAllMaterials = materialChoices.every((m) => m.candidates.length > 0);
    const hasOpenOrVacatableSlot =
      getEmptyDeploymentSlots(state, playerId).length > 0 ||
      materialChoices.some((m) => m.candidates.some((c) => c.source === 'FIELD'));

    results.push({
      evoInstance,
      evoName: evoCard.name,
      materialChoices,
      canEvolve: hasAllMaterials && hasOpenOrVacatableSlot,
    });
  }

  return results;
}

export function canPromoteFromHand(
  state: GameState,
  playerId: PlayerId,
  cardId: string,
): { allowed: boolean; required: number; reason?: string } {
  const card = requireCardById(cardId);
  if (!isUnitCard(card)) return { allowed: false, required: 0 };
  const required = getRequiredSacrifices(card.level);
  if (required === 0) return { allowed: false, required: 0 };
  if (state.standardDeploymentUsedThisTurn) {
    return {
      allowed: false,
      required,
      reason: 'Standard Deployment already used this turn.',
    };
  }
  const unitsOnBoard = getOccupiedDeploymentSlots(state, playerId).length;
  if (unitsOnBoard < required) {
    return {
      allowed: false,
      required,
      reason: `Requires ${required} sacrifice(s) on field (have ${unitsOnBoard}).`,
    };
  }
  return { allowed: true, required };
}

export function findRelicTethersForUnit(
  state: GameState,
  unitPlayerId: PlayerId,
  unitSlot: ZoneSlotIndex,
): ActiveRelicTether[] {
  const unit = state.players[unitPlayerId].deploymentZones[unitSlot];
  if (!unit) return [];
  const tethers: ActiveRelicTether[] = [];
  for (const relicOwner of [0, 1] as const) {
    for (const relicSlot of [0, 1, 2] as const) {
      const strat = state.players[relicOwner].strategyZones[relicSlot];
      if (
        strat &&
        strat.faceUp &&
        strat.equippedToInstanceId === unit.instance.instanceId
      ) {
        tethers.push({
          unitPlayerId,
          unitSlot,
          relicOwner,
          relicSlot,
        });
      }
    }
  }
  return tethers;
}

export function findRelicTetherForStrategy(
  state: GameState,
  relicOwner: PlayerId,
  relicSlot: ZoneSlotIndex,
): ActiveRelicTether[] {
  const strat = state.players[relicOwner].strategyZones[relicSlot];
  if (!strat || !strat.faceUp || !strat.equippedToInstanceId) return [];
  for (const unitPlayerId of [0, 1] as const) {
    for (const unitSlot of [0, 1, 2] as const) {
      const u = state.players[unitPlayerId].deploymentZones[unitSlot];
      if (u && u.instance.instanceId === strat.equippedToInstanceId) {
        return [{ unitPlayerId, unitSlot, relicOwner, relicSlot }];
      }
    }
  }
  return [];
}

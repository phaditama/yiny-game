import type { CardInstance, PlayerId, ZoneSlotIndex } from '../engine';

export type InspectedLocation =
  | { kind: 'HAND'; playerId: PlayerId; instance: CardInstance }
  | { kind: 'DEPLOYMENT'; playerId: PlayerId; slot: ZoneSlotIndex }
  | { kind: 'STRATEGY'; playerId: PlayerId; slot: ZoneSlotIndex }
  | { kind: 'DIVINE_INTERVENTION' }
  | { kind: 'FALLEN'; playerId: PlayerId; instance: CardInstance }
  | { kind: 'EVOLUTION'; playerId: PlayerId; instance: CardInstance }
  | { kind: 'VOID'; playerId: PlayerId; instance: CardInstance };

export type TargetingMode =
  | null
  | {
      kind: 'DEPLOY_SLOT';
      playerId: PlayerId;
      handInstanceId: string;
      mode: 'DEPLOY' | 'CONCEAL';
    }
  | {
      kind: 'PROMOTE_SACRIFICES';
      playerId: PlayerId;
      handInstanceId: string;
      requiredCount: number;
      selectedSacrifices: ZoneSlotIndex[];
    }
  | {
      kind: 'PROMOTE_TARGET_SLOT';
      playerId: PlayerId;
      handInstanceId: string;
      sacrificeSlots: ZoneSlotIndex[];
    }
  | {
      kind: 'SET_TRAP_SLOT';
      playerId: PlayerId;
      handInstanceId: string;
    }
  | {
      kind: 'RELIC_TARGET_UNIT';
      playerId: PlayerId;
      handInstanceId: string;
      eligibleTargets: Array<{ playerId: PlayerId; slot: ZoneSlotIndex }>;
      label: string;
    }
  | {
      kind: 'SPELL_TARGET_BACKROW';
      playerId: PlayerId;
      handInstanceId: string;
      eligibleTargets: Array<{ owner: PlayerId; slot: ZoneSlotIndex }>;
      label: string;
    }
  | {
      kind: 'UNIT_EFFECT_TARGET';
      playerId: PlayerId;
      sourceSlot: ZoneSlotIndex;
      eligibleTargets: Array<{ playerId: PlayerId; slot: ZoneSlotIndex }>;
      label: string;
    }
  | {
      kind: 'ATTACK_TARGET';
      playerId: PlayerId;
      attackerSlot: ZoneSlotIndex;
      eligibleEnemySlots: ZoneSlotIndex[];
    }
  | {
      kind: 'EVOLVE_SELECT';
      playerId: PlayerId;
      handInstanceId: string;
    };

export interface ZoneBrowserState {
  zone: 'FALLEN' | 'EVOLUTION' | 'VOID';
  playerId: PlayerId;
}

export interface PendingAttackConfirmation {
  playerId: PlayerId;
  attackerSlot: ZoneSlotIndex;
  targetSlot: ZoneSlotIndex | null;
}

export interface ActiveRelicTether {
  unitPlayerId: PlayerId;
  unitSlot: ZoneSlotIndex;
  relicOwner: PlayerId;
  relicSlot: ZoneSlotIndex;
}

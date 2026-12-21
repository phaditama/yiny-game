import type {
  AffinityIndex,
  CardDefinition,
  EffectStep,
  ModalChoiceOption,
} from '../data/types';

export type PlayerId = 0 | 1;

export type Phase = 'DRAW' | 'ACTION' | 'COMBAT' | 'END';

export type Stance = 'ATTACK' | 'DEFENSE';

export type ZoneSlotIndex = 0 | 1 | 2;

export type ClashSpeed = 'NORMAL' | 'COUNTER';

export type ElementalOutcome = 'BREAK' | 'FORTIFY' | 'OPEN_FLANK' | 'NEUTRAL';

export type DiscardTarget = 'self' | 'opponent';

export type DiscardReason =
  | 'END_PHASE_HAND_LIMIT'
  | 'SUNKEN_ORACLE_REVEAL'
  | 'CARD_EFFECT';

export interface DiscardEffectSpec {
  actorPlayerId: PlayerId;
  target: DiscardTarget;
  count: number;
  /** Defaults to false. When target is 'opponent', false = blind face-down pick, true = revealed face-up pick. */
  revealHandBeforePick?: boolean;
  reason?: DiscardReason;
  sourceCardName?: string;
}

export interface DiscardPromptCardView {
  instanceId: string;
  faceUp: boolean;
  /** Hidden (null) when target is 'opponent' and revealHandBeforePick is false. */
  cardId: string | null;
}

export interface CardInstance {
  instanceId: string;
  cardId: string;
  owner: PlayerId;
}

export interface TempStatModifier {
  id: string;
  sourceCardName: string;
  atkDelta: number;
  defDelta: number;
  expiresAtEndOfTurn: number;
}

export interface DeployedUnit {
  instance: CardInstance;
  stance: Stance;
  faceUp: boolean;
  enteredTurn: number;
  stanceChangedThisTurn: boolean;
  hasAttackedThisTurn: boolean;
  attacksDeclaredThisTurn?: number;
  protectionUsedThisTurn?: boolean;
  /** ER-26: Temporary once-per-turn protection granted by an activated Snare Trap. */
  tempProtectionUntilTurn?: number;
  tempProtectionCause?: 'COMBAT' | 'EFFECT' | 'ANY';
  tempProtectionSourceName?: string;
  controlExpiresAtEndOfTurn?: number | null;
  stolenByRelicInstanceId?: string | null;
  tempModifiers: TempStatModifier[];
}

export interface StrategyCardOnField {
  instance: CardInstance;
  faceUp: boolean;
  setTurn: number;
  /** For Relic / Gear spells: the unit instanceId this card is equipped to. */
  equippedToInstanceId: string | null;
  /** For ER-35 RELIC_ABSORB_UNIT: cardId of absorbed enemy unit granting ATK/DEF. */
  absorbedUnitCardId?: string | null;
}

export interface DivineInterventionOnField {
  instance: CardInstance;
  controller: PlayerId;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  hp: number;
  reserveZone: CardInstance[];
  evolutionZone: CardInstance[];
  hand: CardInstance[];
  deploymentZones: [DeployedUnit | null, DeployedUnit | null, DeployedUnit | null];
  strategyZones: [
    StrategyCardOnField | null,
    StrategyCardOnField | null,
    StrategyCardOnField | null,
  ];
  fallenZone: CardInstance[];
  voidZone: CardInstance[];
}

export interface ClashActivationPayload {
  strategySlot?: ZoneSlotIndex;
  targetPlayer?: PlayerId;
  targetSlot?: ZoneSlotIndex;
  targetStrategyOwner?: PlayerId;
  targetStrategySlot?: ZoneSlotIndex;
  evolutionInstanceId?: string;
  materialInstanceIds?: string[];
  targetDeploymentSlot?: ZoneSlotIndex;
  evolveStance?: Stance;
  sacrificeSlots?: ZoneSlotIndex[];
}

export interface ClashLink {
  id: string;
  controller: PlayerId;
  instance: CardInstance;
  speed: ClashSpeed;
  /** Strategy slot on controller's board if card came from Strategy Zone or is placed there. */
  strategySlot: ZoneSlotIndex | null;
  payload: ClashActivationPayload;
  /** If Counter Trap, the ID of the link it targets to cancel. */
  cancelsLinkId: string | null;
  canceled: boolean;
}

export type ClashTrigger =
  | 'SPELL_OR_FIELD_ACTIVATION'
  | 'ATTACK_DECLARED'
  | 'UNIT_DEPLOYED_OR_PROMOTED';

export interface ClashState {
  trigger: ClashTrigger;
  stack: ClashLink[];
  /** Player currently holding priority to respond, or null if resolving. */
  priorityPlayer: PlayerId | null;
  consecutivePasses: number;
}

export type CombatStep =
  | 'DECLARE'
  | 'TRAP_CLASH'
  | 'FLIP_CONCEALED'
  | 'ON_REVEAL'
  | 'CALCULATE_DAMAGE'
  | 'ON_FALLEN';

export interface CombatState {
  step: CombatStep;
  attackerPlayer: PlayerId;
  attackerSlot: ZoneSlotIndex;
  attackerInstanceId: string;
  defenderPlayer: PlayerId;
  targetSlot: ZoneSlotIndex | null;
  targetInstanceId: string | null;
  negated: boolean;
  preventCombatDamage?: boolean;
  flippedDefender: boolean;
  defeatedAttacker: boolean;
  defeatedDefender: boolean;
}

export type PendingPrompt =
  | {
      type: 'CLASH_RESPONSE';
      playerId: PlayerId;
      eligibleStrategySlots: ZoneSlotIndex[];
    }
  | {
      type: 'SELECT_DISCARD';
      /** Acting Commander making the selection. */
      playerId: PlayerId;
      /** Whether discarding from own hand or opponent's hand. */
      target: DiscardTarget;
      /** Owner of the hand being discarded from. */
      targetPlayerId: PlayerId;
      /** For opponent discards: true displays full hand face-up; false (default) hides cards face-down for blind pick. */
      revealHandBeforePick: boolean;
      count: number;
      reason: DiscardReason;
      sourceCardName?: string;
      remainingSteps?: EffectStep[];
    }
  | {
      type: 'SELECT_ENEMY_UNIT';
      playerId: PlayerId;
      eligibleSlots: ZoneSlotIndex[];
      reason: 'STONECALL_SHAMAN_DEPLOY' | (string & {});
      actionKind?:
        | 'SWITCH_STANCE'
        | 'DESTROY_UNIT'
        | 'DESTROY_TO_VOID'
        | 'DESTROY_AND_BURN_BOTH'
        | 'RETURN_TO_HAND'
        | 'EXILE_TO_VOID'
        | 'FORCE_CONCEAL'
        | 'TAKE_CONTROL'
        | 'ABSORB_AS_RELIC'
        | 'MODIFY_STATS';
      toStance?: Stance | 'TOGGLE';
      takeControlDuration?: 'UNTIL_END_OF_TURN' | 'PERMANENT';
      sourceUnitSlot?: ZoneSlotIndex;
      atkDelta?: number;
      defDelta?: number;
      sourceCardName?: string;
      remainingSteps?: EffectStep[];
    }
  | {
      type: 'SELECT_ENEMY_SET_STRATEGY';
      playerId: PlayerId;
      eligibleSlots: ZoneSlotIndex[];
      reason: 'TEMPEST_HERALD_DEPLOY' | (string & {});
      actionKind?: 'RETURN_TO_HAND' | 'DESTROY_BACKROW';
      sourceCardName?: string;
      remainingSteps?: EffectStep[];
    }
  | {
      type: 'SELECT_RESERVE_CARD';
      playerId: PlayerId;
      eligibleInstanceIds: string[];
      reason: 'RIPTIDE_STALKER_FALLEN' | (string & {});
      actionKind?: 'ADD_TO_HAND' | 'RANK_UP_TO_FIELD';
      deployStance?: Stance;
      sourceCardName?: string;
      remainingSteps?: EffectStep[];
    }
  | {
      type: 'SELECT_FALLEN_CARD';
      playerId: PlayerId;
      targetPlayerId: PlayerId;
      eligibleInstanceIds: string[];
      actionKind:
        | 'RECOVER_TO_HAND'
        | 'EXILE_TO_VOID'
        | 'RANK_UP_TO_FIELD'
        | 'SHUFFLE_TO_RESERVE';
      count?: number;
      deployStance?: Stance;
      drawAfterCount?: number;
      reason: string;
      sourceCardName?: string;
      remainingSteps?: EffectStep[];
    }
  | {
      type: 'SELECT_HAND_CARD';
      playerId: PlayerId;
      eligibleInstanceIds: string[];
      actionKind: 'RANK_UP_TO_FIELD';
      deployStance?: Stance;
      reason: string;
      sourceCardName?: string;
      remainingSteps?: EffectStep[];
    }
  | {
      type: 'SELECT_MODAL_CHOICE';
      playerId: PlayerId;
      options: [ModalChoiceOption, ModalChoiceOption];
      reason: string;
      sourceCardName?: string;
      remainingSteps?: EffectStep[];
    };

export interface QueuedTrigger {
  kind: 'ON_FALLEN';
  playerId: PlayerId;
  cardId: string;
  cardName: string;
}

export interface GameEvent {
  turn: number;
  phase: Phase;
  type: string;
  message: string;
  actor?: PlayerId;
  details?: Record<string, unknown>;
}

export interface GameState {
  turnNumber: number;
  activePlayer: PlayerId;
  phase: Phase;
  players: [PlayerState, PlayerState];
  divineIntervention: DivineInterventionOnField | null;
  standardDeploymentUsedThisTurn: boolean;
  usedEffectNamesThisTurn: [string[], string[]];
  clash: ClashState | null;
  combat: CombatState | null;
  pendingPrompt: PendingPrompt | null;
  pendingTriggers: QueuedTrigger[];
  winner: PlayerId | 'DRAW' | null;
  winReason: 'HP_ZERO' | 'DECK_OUT' | null;
  rngState: number;
  nextEntityId: number;
  skipNextDrawPhase?: [boolean, boolean];
  preventCombatDamageUntilTurn?: [number, number];
  preventAttackUntilTurn?: [number, number];
  log: GameEvent[];
}

export type GameAction =
  | { type: 'DRAW_CARD'; playerId: PlayerId }
  | {
      type: 'DEPLOY_UNIT';
      playerId: PlayerId;
      handInstanceId: string;
      slot: ZoneSlotIndex;
    }
  | {
      type: 'CONCEAL_UNIT';
      playerId: PlayerId;
      handInstanceId: string;
      slot: ZoneSlotIndex;
    }
  | {
      type: 'PROMOTE_UNIT';
      playerId: PlayerId;
      handInstanceId: string;
      sacrificeSlots: ZoneSlotIndex[];
      targetSlot: ZoneSlotIndex;
      stance?: Stance;
    }
  | {
      type: 'SWITCH_STANCE';
      playerId: PlayerId;
      slot: ZoneSlotIndex;
    }
  | {
      type: 'SET_TRAP';
      playerId: PlayerId;
      handInstanceId: string;
      strategySlot: ZoneSlotIndex;
    }
  | {
      type: 'ACTIVATE_SPELL';
      playerId: PlayerId;
      handInstanceId: string;
      strategySlot?: ZoneSlotIndex;
      targetPlayer?: PlayerId;
      targetSlot?: ZoneSlotIndex;
      targetStrategyOwner?: PlayerId;
      targetStrategySlot?: ZoneSlotIndex;
      evolutionInstanceId?: string;
      materialInstanceIds?: string[];
      targetDeploymentSlot?: ZoneSlotIndex;
      evolveStance?: Stance;
      sacrificeSlots?: ZoneSlotIndex[];
    }
  | {
      type: 'ACTIVATE_DIVINE_INTERVENTION';
      playerId: PlayerId;
      handInstanceId: string;
    }
  | {
      type: 'ACTIVATE_UNIT_EFFECT';
      playerId: PlayerId;
      slot: ZoneSlotIndex;
      targetPlayer?: PlayerId;
      targetSlot?: ZoneSlotIndex;
      sacrificeSlots?: ZoneSlotIndex[];
    }
  | {
      type: 'SPECIAL_DEPLOY_TO_OPPONENT';
      playerId: PlayerId;
      handInstanceId: string;
      sacrificeEnemySlots: ZoneSlotIndex[];
      targetSlot: ZoneSlotIndex;
    }
  | { type: 'ENTER_COMBAT'; playerId: PlayerId }
  | {
      type: 'DECLARE_ATTACK';
      playerId: PlayerId;
      attackerSlot: ZoneSlotIndex;
      targetSlot: ZoneSlotIndex | null;
    }
  | {
      type: 'ACTIVATE_TRAP';
      playerId: PlayerId;
      strategySlot: ZoneSlotIndex;
    }
  | { type: 'PASS_CLASH'; playerId: PlayerId }
  | {
      type: 'RESOLVE_PROMPT';
      playerId: PlayerId;
      selectedInstanceIds?: string[];
      selectedSlot?: ZoneSlotIndex;
      choiceIndex?: 0 | 1;
    }
  | { type: 'END_TURN'; playerId: PlayerId };

export interface EffectiveUnitStats {
  card: CardDefinition;
  affinityIndex: AffinityIndex;
  baseAtk: number;
  baseDef: number;
  atk: number;
  def: number;
  equippedRelicIds: string[];
  hasOngoingPiercing: boolean;
}

export interface CombatPreview {
  outcome: ElementalOutcome;
  attackerBaseAtk: number;
  attackerEffectiveAtk: number;
  attackerBreakBonus: number;
  defenderEffectiveStat: number;
  defenderFortifyBonus: number;
  hasPiercing: boolean;
  attackerDefeated: boolean;
  defenderDefeated: boolean;
  attackerDamage: number;
  defenderDamage: number;
}

export class EngineError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

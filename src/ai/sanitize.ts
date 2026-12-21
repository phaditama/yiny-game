import {
  computeUnitStats,
  getEffectiveStats,
  type CardInstance,
  type ClashState,
  type CombatState,
  type DivineInterventionOnField,
  type EffectiveUnitStats,
  type GameState,
  type PendingPrompt,
  type Phase,
  type PlayerId,
  type Stance,
  type TempStatModifier,
  type ZoneSlotIndex,
} from '../engine';

export interface SanitizedCardRef {
  instanceId: string;
  /** `null` whenever the card's identity is legally hidden from the viewing player. */
  cardId: string | null;
  owner: PlayerId;
}

export interface SanitizedDeployedUnit {
  instance: SanitizedCardRef;
  stance: Stance;
  faceUp: boolean;
  enteredTurn: number;
  stanceChangedThisTurn: boolean;
  hasAttackedThisTurn: boolean;
  tempModifiers: TempStatModifier[];
  /** Live stats while in current face-up/face-down state; null for enemy Concealed units. */
  stats: EffectiveUnitStats | null;
  /**
   * Projected effective stats once flipped face-up (Step 3/4 Ongoing + Field buffs active).
   * Populated for all visible units and for the viewer's own Concealed units; strictly null for enemy Concealed units.
   */
  revealedStats: EffectiveUnitStats | null;
}

export interface SanitizedStrategyCard {
  instance: SanitizedCardRef;
  faceUp: boolean;
  setTurn: number;
  equippedToInstanceId: string | null;
}

export interface SanitizedPlayerState {
  id: PlayerId;
  name: string;
  hp: number;
  reserveCount: number;
  /** Only populated during a SELECT_RESERVE_CARD prompt belonging to this player. */
  searchableReserveCards: CardInstance[] | null;
  evolutionCount: number;
  /** Own Evolution Zone cards are visible; opponent's Evolution Zone cards are hidden (cardId: null). */
  evolutionZone: SanitizedCardRef[];
  hand: SanitizedCardRef[];
  deploymentZones: [
    SanitizedDeployedUnit | null,
    SanitizedDeployedUnit | null,
    SanitizedDeployedUnit | null,
  ];
  strategyZones: [
    SanitizedStrategyCard | null,
    SanitizedStrategyCard | null,
    SanitizedStrategyCard | null,
  ];
  fallenZone: CardInstance[];
  voidZone: CardInstance[];
}

export interface SanitizedGameState {
  viewerId: PlayerId;
  turnNumber: number;
  activePlayer: PlayerId;
  phase: Phase;
  players: [SanitizedPlayerState, SanitizedPlayerState];
  divineIntervention: DivineInterventionOnField | null;
  standardDeploymentUsedThisTurn: boolean;
  usedEffectNamesThisTurn: [string[], string[]];
  clash: ClashState | null;
  combat: CombatState | null;
  pendingPrompt: PendingPrompt | null;
  winner: PlayerId | 'DRAW' | null;
  winReason: 'HP_ZERO' | 'DECK_OUT' | null;
  /** Deterministic PRNG state for reproducible blind picks / tie-breaking. */
  rngState: number;
}

/**
 * Computes what a player's own Concealed unit's effective stats WILL be after flipping face-up
 * in Step 3/4 (including active Field terrain and its own/allied Ongoing effects).
 */
function computePostRevealOwnStats(
  state: GameState,
  pId: PlayerId,
  slot: ZoneSlotIndex,
): EffectiveUnitStats | null {
  const unit = state.players[pId].deploymentZones[slot];
  if (!unit) return null;
  if (unit.faceUp) return computeUnitStats(state, pId, unit);

  // Create a lightweight virtual state where only this owned unit is flipped face-up
  const flippedUnit = { ...unit, faceUp: true };
  const virtualZones = [...state.players[pId].deploymentZones] as [
    typeof unit | null,
    typeof unit | null,
    typeof unit | null,
  ];
  virtualZones[slot] = flippedUnit;
  const virtualPlayer = { ...state.players[pId], deploymentZones: virtualZones };
  const virtualPlayers: [GameState['players'][0], GameState['players'][1]] =
    pId === 0
      ? [virtualPlayer, state.players[1]]
      : [state.players[0], virtualPlayer];
  const virtualState: GameState = { ...state, players: virtualPlayers };

  return computeUnitStats(virtualState, pId, flippedUnit);
}

/**
 * Produces a strictly sanitized player view of `GameState` so the AI bot can NEVER cheat:
 * - Opponent's hand cards have `cardId: null` (unless legally revealed via `revealHandBeforePick: true`).
 * - Opponent's Reserve Zone is exposed only as `reserveCount` (never card IDs or deck order).
 * - Opponent's Evolution Zone cards have `cardId: null` (count-only via `evolutionCount`).
 * - Own Reserve Zone is exposed only as `reserveCount` (except during own `SELECT_RESERVE_CARD` prompt).
 * - Opponent's face-down Concealed units have `cardId: null`, `stats: null`, and `revealedStats: null`.
 * - Opponent's face-down Set Strategy/Trap cards have `cardId: null`.
 */
export function sanitizeGameStateForPlayer(
  state: GameState,
  viewerId: PlayerId,
): SanitizedGameState {
  const prompt = state.pendingPrompt;
  const oppHandRevealed =
    prompt?.type === 'SELECT_DISCARD' &&
    prompt.playerId === viewerId &&
    prompt.target === 'opponent' &&
    prompt.revealHandBeforePick === true;

  const sanitizePlayer = (pId: PlayerId): SanitizedPlayerState => {
    const p = state.players[pId];
    const isSelf = pId === viewerId;

    const hand: SanitizedCardRef[] = p.hand.map((c) => ({
      instanceId: c.instanceId,
      cardId: isSelf || oppHandRevealed ? c.cardId : null,
      owner: c.owner,
    }));

    const evolutionZone: SanitizedCardRef[] = p.evolutionZone.map((c) => ({
      instanceId: c.instanceId,
      cardId: isSelf ? c.cardId : null,
      owner: c.owner,
    }));

    const deploymentZones = ([0, 1, 2] as const).map((slot) => {
      const u = p.deploymentZones[slot];
      if (!u) return null;
      const visible = isSelf || u.faceUp;
      const liveStats = visible ? getEffectiveStats(state, pId, slot) : null;
      const postRevealStats = visible
        ? u.faceUp
          ? liveStats
          : computePostRevealOwnStats(state, pId, slot)
        : null;
      return {
        instance: {
          instanceId: u.instance.instanceId,
          cardId: visible ? u.instance.cardId : null,
          owner: u.instance.owner,
        },
        stance: u.stance,
        faceUp: u.faceUp,
        enteredTurn: u.enteredTurn,
        stanceChangedThisTurn: u.stanceChangedThisTurn,
        hasAttackedThisTurn: u.hasAttackedThisTurn,
        tempModifiers: visible ? structuredClone(u.tempModifiers) : [],
        stats: liveStats,
        revealedStats: postRevealStats,
      };
    }) as SanitizedPlayerState['deploymentZones'];

    const strategyZones = ([0, 1, 2] as const).map((slot) => {
      const s = p.strategyZones[slot];
      if (!s) return null;
      const visible = isSelf || s.faceUp;
      return {
        instance: {
          instanceId: s.instance.instanceId,
          cardId: visible ? s.instance.cardId : null,
          owner: s.instance.owner,
        },
        faceUp: s.faceUp,
        setTurn: s.setTurn,
        equippedToInstanceId: visible ? s.equippedToInstanceId : null,
      };
    }) as SanitizedPlayerState['strategyZones'];

    const canSearchOwnReserve =
      isSelf &&
      prompt?.type === 'SELECT_RESERVE_CARD' &&
      prompt.playerId === viewerId;

    return {
      id: p.id,
      name: p.name,
      hp: p.hp,
      reserveCount: p.reserveZone.length,
      searchableReserveCards: canSearchOwnReserve
        ? structuredClone(p.reserveZone)
        : null,
      evolutionCount: p.evolutionZone.length,
      evolutionZone,
      hand,
      deploymentZones,
      strategyZones,
      fallenZone: structuredClone(p.fallenZone),
      voidZone: structuredClone(p.voidZone),
    };
  };

  return {
    viewerId,
    turnNumber: state.turnNumber,
    activePlayer: state.activePlayer,
    phase: state.phase,
    players: [sanitizePlayer(0), sanitizePlayer(1)],
    divineIntervention: structuredClone(state.divineIntervention),
    standardDeploymentUsedThisTurn: state.standardDeploymentUsedThisTurn,
    usedEffectNamesThisTurn: [
      [...state.usedEffectNamesThisTurn[0]],
      [...state.usedEffectNamesThisTurn[1]],
    ],
    clash: structuredClone(state.clash),
    combat: structuredClone(state.combat),
    pendingPrompt: structuredClone(state.pendingPrompt),
    winner: state.winner,
    winReason: state.winReason,
    rngState: state.rngState,
  };
}

export function getSanitizedEmptyDeploymentSlots(
  view: SanitizedGameState,
  playerId: PlayerId,
): ZoneSlotIndex[] {
  const slots: ZoneSlotIndex[] = [];
  for (const s of [0, 1, 2] as const) {
    if (view.players[playerId].deploymentZones[s] === null) slots.push(s);
  }
  return slots;
}

export function getSanitizedEmptyStrategySlots(
  view: SanitizedGameState,
  playerId: PlayerId,
): ZoneSlotIndex[] {
  const slots: ZoneSlotIndex[] = [];
  for (const s of [0, 1, 2] as const) {
    if (view.players[playerId].strategyZones[s] === null) slots.push(s);
  }
  return slots;
}

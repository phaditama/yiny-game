import {
  affinityIndexToElement,
  isUnitCard,
  type CardDefinition,
  type ElementType,
} from '../../data';
import {
  getEffectiveStats,
  type DeployedUnit,
  type EffectiveUnitStats,
  type GameAction,
  type GameEvent,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '../../engine';
import type { HapticKind, SfxId } from '../audio/sfx';
import type {
  CardFlightSpec,
  FlightAnchorRef,
} from '../components/CardFlightLayer';
import type { CardFlipMode } from '../components/CardTile';
import type { CombatArrowTarget } from '../components/CombatArrowOverlay';
import type { DamagePopupItem } from '../components/CommanderHud';
import type { VfxItem } from '../components/VfxOverlay';
import type { ResolvedUniverseView } from '../context/UniverseContext';
import { opponentId } from '../helpers';

export type BattleSpeed = 'NORMAL' | 'FAST';

const SPEED_STORAGE_KEY = 'yiny.battleSpeed.v1';
const speedListeners = new Set<(speed: BattleSpeed) => void>();

function readStoredSpeed(): BattleSpeed {
  try {
    if (typeof window === 'undefined') return 'NORMAL';
    const raw = window.localStorage.getItem(SPEED_STORAGE_KEY);
    return raw === 'FAST' ? 'FAST' : 'NORMAL';
  } catch {
    return 'NORMAL';
  }
}

let currentBattleSpeed: BattleSpeed = readStoredSpeed();

export function getBattleSpeed(): BattleSpeed {
  return currentBattleSpeed;
}

export function setBattleSpeed(speed: BattleSpeed): void {
  currentBattleSpeed = speed;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SPEED_STORAGE_KEY, speed);
    }
  } catch {
    // Ignore storage errors
  }
  speedListeners.forEach((cb) => cb(speed));
}

export function toggleBattleSpeed(): BattleSpeed {
  const next: BattleSpeed = currentBattleSpeed === 'NORMAL' ? 'FAST' : 'NORMAL';
  setBattleSpeed(next);
  return next;
}

export function subscribeBattleSpeed(cb: (speed: BattleSpeed) => void): () => void {
  speedListeners.add(cb);
  return () => {
    speedListeners.delete(cb);
  };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getAiLeadInDelayMs(
  action: GameAction,
  speed: BattleSpeed,
  reducedMotion: boolean,
): number {
  const isFast = speed === 'FAST';
  if (action.type === 'DRAW_CARD') {
    if (reducedMotion) return isFast ? 120 : 180;
    return isFast ? 180 : 350;
  }
  if (
    action.type === 'DEPLOY_UNIT' ||
    action.type === 'CONCEAL_UNIT' ||
    action.type === 'SET_TRAP' ||
    action.type === 'SWITCH_STANCE' ||
    action.type === 'ENTER_COMBAT' ||
    action.type === 'END_TURN' ||
    action.type === 'PASS_CLASH'
  ) {
    if (reducedMotion) return isFast ? 140 : 220;
    return isFast ? 220 : 450;
  }
  if (reducedMotion) return isFast ? 180 : 280;
  return isFast ? 280 : 600;
}

export type VfxSpec =
  | Omit<Extract<VfxItem, { kind: 'SLASH' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'BLOCKED_SPARK' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'DESTROY_EXPLOSION' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'FALLEN_FADE' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'BREAK_RING' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'PIERCE_STREAK' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'FORTIFY_SHIELD' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'OPEN_FLANK_CRACK' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'PROMOTE_CONVERGE' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'EVOLVE_VORTEX' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'SNARE_RING' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'COUNTER_SHATTER' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'RELIC_SNAP' }>, 'id'>
  | Omit<Extract<VfxItem, { kind: 'LETHAL_FLASH' }>, 'id'>;

export interface EffectSpotlightData {
  id: number;
  cardId: string;
  cardName: string;
  triggerBadge: string;
  triggerTone:
    | 'reveal'
    | 'deploy'
    | 'active'
    | 'exit'
    | 'spell'
    | 'field'
    | 'trap'
    | 'muted';
  statusTag?: string;
  summary: string;
}

export interface VisualGhostUnit {
  zoneKey: string;
  playerId: PlayerId;
  slot: ZoneSlotIndex;
  unit: DeployedUnit;
  stats: EffectiveUnitStats | null;
  overrideLive: boolean;
}

export interface PendingDamagePopup {
  playerId: PlayerId;
  amount: number;
  kind: DamagePopupItem['kind'];
}

export type PresentationBeat =
  | {
      kind: 'PHASE_SLICE';
      title: string;
      subtitle: string;
      tone: 'turn-you' | 'turn-enemy' | 'combat';
      durationMs: number;
    }
  | {
      kind: 'ACTION_CUE';
      sfx?: SfxId;
      sfxElement?: ElementType | null;
      haptic?: HapticKind;
      vfx?: Array<{ spec: VfxSpec; durationMs: number }>;
      durationMs: number;
    }
  | {
      kind: 'CARD_FLIGHT';
      flights: CardFlightSpec[];
      hideZoneKeys?: string[];
      hideHandIds?: string[];
      landZoneKeys?: string[];
      removeGhosts?: string[];
      sfx?: SfxId;
      haptic?: HapticKind;
      vfx?: Array<{ spec: VfxSpec; durationMs: number }>;
      durationMs: number;
    }
  | {
      kind: 'SHUFFLE_STACK';
      playerIds: PlayerId[];
      durationMs: number;
    }
  | {
      kind: 'ATTACK_DECLARE';
      lungeZoneKey: string;
      lungeDir: 'up' | 'down';
      arrow: CombatArrowTarget;
      element: ElementType | null;
      durationMs: number;
    }
  | {
      kind: 'FLIP_UNIT';
      zoneKey: string;
      mode: CardFlipMode;
      survived: boolean;
      sfx?: SfxId;
      durationMs: number;
    }
  | {
      kind: 'SPOTLIGHT';
      spotlight: Omit<EffectSpotlightData, 'id'>;
      sfx?: SfxId;
      haptic?: HapticKind;
      vfx?: Array<{ spec: VfxSpec; durationMs: number }>;
      flights?: CardFlightSpec[];
      durationMs: number;
      skippable: true;
    }
  | {
      kind: 'COMBAT_IMPACT';
      targetKey: string;
      outcome: string;
      hasPiercing: boolean;
      defenderPlayer: PlayerId;
      defenderDamage: number;
      attackerElement: ElementType | null;
      wasBlocked: boolean;
      damagePopups: PendingDamagePopup[];
      boardDamageText?: string;
      durationMs: number;
    }
  | {
      kind: 'DESTROY_UNITS';
      destroyed: Array<{ zoneKey: string; element: ElementType | null }>;
      discardFlights: CardFlightSpec[];
      relicSnaps: Array<{
        fromKey: string;
        toKey: string;
        owner: PlayerId;
        cardId: string;
      }>;
      durationMs: number;
    }
  | {
      kind: 'HP_CHANGE';
      popups: PendingDamagePopup[];
      shakeKeys: string[];
      playHitSfx: boolean;
      durationMs: number;
    }
  | {
      kind: 'CLASH_UNWIND_STEP';
      zoneKey: string;
      linkNum: number;
      canceledTargetKey?: string;
      canceledDiscardFlight?: CardFlightSpec;
      durationMs: number;
    }
  | {
      kind: 'LETHAL_FINISH';
      playerWon: boolean;
      isHpZero: boolean;
      durationMs: number;
    };

export interface PresentationPlan {
  beats: PresentationBeat[];
  initialGhosts: Record<string, VisualGhostUnit>;
  holdHpOverrides: Partial<Record<PlayerId, number>> | null;
  blindDiscardReveal: {
    targetPlayerName: string;
    cards: Array<{ cardId: string; cardName: string }>;
  } | null;
}

interface BuildPlanContext {
  prevState: GameState;
  nextState: GameState;
  action?: GameAction;
  newEvents: GameEvent[];
  activeUniverse: ResolvedUniverseView;
  isVsAi: boolean;
  humanPlayerId: PlayerId;
  bottomPlayerId: PlayerId;
  prevClashLinks: Array<{ zoneKey: string; linkNum: number; linkId: string }>;
  speed: BattleSpeed;
  reducedMotion: boolean;
}

function scaleDuration(
  normalMs: number,
  fastMs: number,
  reducedNormalMs: number,
  reducedFastMs: number,
  speed: BattleSpeed,
  reducedMotion: boolean,
): number {
  if (reducedMotion) {
    return speed === 'FAST' ? reducedFastMs : reducedNormalMs;
  }
  return speed === 'FAST' ? fastMs : normalMs;
}

function getCardElement(card: CardDefinition | undefined): ElementType | null {
  if (!card || !isUnitCard(card)) return null;
  return affinityIndexToElement(card.affinityIndex);
}

function handSideFor(playerId: PlayerId, bottomPlayerId: PlayerId): 'bottom' | 'top' {
  return playerId === bottomPlayerId ? 'bottom' : 'top';
}

function handAnchorFor(
  playerId: PlayerId,
  bottomPlayerId: PlayerId,
  instanceId?: string,
): FlightAnchorRef {
  const side = handSideFor(playerId, bottomPlayerId);
  if (instanceId && side === 'bottom') {
    return { kind: 'HAND_INSTANCE', instanceId, fallbackSide: 'bottom' };
  }
  return { kind: 'HAND_EDGE', side };
}

function findPrevUnitByInstance(
  state: GameState,
  actor: PlayerId,
  instanceId: string,
): { slot: ZoneSlotIndex; unit: DeployedUnit } | null {
  for (const s of [0, 1, 2] as const) {
    const u = state.players[actor].deploymentZones[s];
    if (u && u.instance.instanceId === instanceId) {
      return { slot: s, unit: u };
    }
  }
  return null;
}

function findPrevUnitAnywhereByInstance(
  state: GameState,
  instanceId: string,
): { owner: PlayerId; slot: ZoneSlotIndex; unit: DeployedUnit } | null {
  for (const p of [0, 1] as const) {
    for (const s of [0, 1, 2] as const) {
      const u = state.players[p].deploymentZones[s];
      if (u && u.instance.instanceId === instanceId) {
        return { owner: p, slot: s, unit: u };
      }
    }
  }
  return null;
}

function findRelicSnapForInstance(
  prevState: GameState,
  relicInstId: string,
): { fromKey: string; toKey: string; owner: PlayerId; cardId: string } | null {
  for (const rOwner of [0, 1] as const) {
    for (const rSlot of [0, 1, 2] as const) {
      const st = prevState.players[rOwner].strategyZones[rSlot];
      if (st && st.instance.instanceId === relicInstId && st.equippedToInstanceId) {
        const uInstId = st.equippedToInstanceId;
        for (const uOwner of [0, 1] as const) {
          for (const uSlot of [0, 1, 2] as const) {
            const u = prevState.players[uOwner].deploymentZones[uSlot];
            if (u && u.instance.instanceId === uInstId) {
              return {
                fromKey: `deploy-${uOwner}-${uSlot}`,
                toKey: `strat-${rOwner}-${rSlot}`,
                owner: st.instance.owner,
                cardId: st.instance.cardId,
              };
            }
          }
        }
      }
    }
  }
  return null;
}

function resolveCardForTriggerMessage(
  message: string,
  activeUniverse: ResolvedUniverseView,
  suffixToken: string,
): CardDefinition | undefined {
  const idx = message.indexOf(suffixToken);
  if (idx <= 0) return undefined;
  const candidateName = message.slice(0, idx).trim();
  return activeUniverse.cards.find((c) => c.name === candidateName);
}

/**
 * Builds the staggered Opening 4-Card Deal + Turn 1 Phase Slice plan on match start.
 * Strictly card-back only (`BACK_ONLY`) during flight so no hidden cards flash.
 */
export function buildOpeningDealPlan(params: {
  state: GameState;
  bottomPlayerId: PlayerId;
  isVsAi: boolean;
  humanPlayerId: PlayerId;
  speed: BattleSpeed;
  reducedMotion: boolean;
}): PresentationPlan {
  const { state, bottomPlayerId, isVsAi, humanPlayerId, speed, reducedMotion } =
    params;
  const topPlayerId = opponentId(bottomPlayerId);
  const beats: PresentationBeat[] = [];

  if (!reducedMotion) {
    const staggerMs = speed === 'FAST' ? 35 : 70;
    const flightDur = speed === 'FAST' ? 160 : 280;
    const flights: CardFlightSpec[] = [];
    const bottomHand = state.players[bottomPlayerId].hand;
    const topHand = state.players[topPlayerId].hand;
    const count = Math.max(bottomHand.length, topHand.length);

    for (let idx = 0; idx < count; idx += 1) {
      if (idx < bottomHand.length) {
        flights.push({
          style: 'DEAL',
          from: { kind: 'ZONE', zoneKey: `reserve-${bottomPlayerId}` },
          to: {
            kind: 'HAND_INSTANCE',
            instanceId: bottomHand[idx].instanceId,
            fallbackSide: 'bottom',
          },
          faceMode: 'BACK_ONLY',
          durationMs: flightDur,
          delayMs: idx * staggerMs,
        });
      }
      if (idx < topHand.length) {
        flights.push({
          style: 'DEAL',
          from: { kind: 'ZONE', zoneKey: `reserve-${topPlayerId}` },
          to: { kind: 'HAND_EDGE', side: 'top' },
          faceMode: 'BACK_ONLY',
          durationMs: flightDur,
          delayMs: idx * staggerMs + Math.round(staggerMs / 2),
        });
      }
    }

    if (flights.length > 0) {
      const totalMs = Math.max(...flights.map((f) => (f.delayMs ?? 0) + f.durationMs));
      beats.push({
        kind: 'CARD_FLIGHT',
        flights,
        hideHandIds: bottomHand.map((h) => h.instanceId),
        sfx: 'draw',
        durationMs: totalMs,
      });
    }
  }

  const sliceDur = scaleDuration(680, 360, 280, 180, speed, reducedMotion);
  if (isVsAi) {
    const goesFirst = humanPlayerId === 0;
    beats.push({
      kind: 'PHASE_SLICE',
      title: goesFirst ? 'YOUR TURN' : 'ENEMY TURN',
      subtitle: 'Turn 1 • Duel Start',
      tone: goesFirst ? 'turn-you' : 'turn-enemy',
      durationMs: sliceDur,
    });
  } else {
    beats.push({
      kind: 'PHASE_SLICE',
      title: state.players[0].name.toUpperCase(),
      subtitle: 'Turn 1 • Hotseat Start',
      tone: 'turn-you',
      durationMs: sliceDur,
    });
  }

  return {
    beats,
    initialGhosts: {},
    holdHpOverrides: null,
    blindDiscardReveal: null,
  };
}

export function buildPresentationPlan(ctx: BuildPlanContext): PresentationPlan {
  const {
    prevState,
    nextState,
    action,
    newEvents,
    activeUniverse,
    isVsAi,
    humanPlayerId,
    bottomPlayerId,
    prevClashLinks,
    speed,
    reducedMotion,
  } = ctx;

  const beats: PresentationBeat[] = [];
  const initialGhosts: Record<string, VisualGhostUnit> = {};

  const dur = (n: number, f: number, rn = Math.round(n * 0.45), rf = Math.round(f * 0.6)) =>
    scaleDuration(n, f, rn, rf, speed, reducedMotion);

  const flightDur = (n: number, f: number) =>
    reducedMotion ? 0 : speed === 'FAST' ? f : n;

  // Pre-scan for visual ghosts:
  // 1) Any unit flipping from Concealed during Combat Step 3 stays face-down until FLIP_UNIT
  for (const ev of newEvents) {
    if (
      ev.type === 'CONCEALED_FLIPPED' &&
      ev.actor !== undefined &&
      ev.details?.slot !== undefined
    ) {
      const pId = ev.actor;
      const slot = ev.details.slot as ZoneSlotIndex;
      const prevUnit = prevState.players[pId].deploymentZones[slot];
      if (prevUnit) {
        const zoneKey = `deploy-${pId}-${slot}`;
        initialGhosts[zoneKey] = {
          zoneKey,
          playerId: pId,
          slot,
          unit: { ...prevUnit, faceUp: false },
          stats: getEffectiveStats(prevState, pId, slot),
          overrideLive: true,
        };
      }
    }
  }

  // 2) Any unit destroyed during this dispatch stays visible until DESTROY_UNITS
  for (const ev of newEvents) {
    if (ev.type === 'UNIT_TO_FALLEN' && ev.actor !== undefined && ev.details?.instanceId) {
      const cause = String(ev.details.cause ?? '').toLowerCase();
      const isNonDestruction =
        cause.startsWith('sacrificed') || cause.startsWith('evolution material');
      if (isNonDestruction) continue;
      const found = findPrevUnitByInstance(
        prevState,
        ev.actor,
        String(ev.details.instanceId),
      );
      if (found) {
        const zoneKey = `deploy-${ev.actor}-${found.slot}`;
        const slotNowEmpty = nextState.players[ev.actor].deploymentZones[found.slot] === null;
        if (slotNowEmpty && !initialGhosts[zoneKey]) {
          initialGhosts[zoneKey] = {
            zoneKey,
            playerId: ev.actor,
            slot: found.slot,
            unit: { ...found.unit },
            stats: getEffectiveStats(prevState, ev.actor, found.slot),
            overrideLive: false,
          };
        }
      }
    }
  }

  // 1. Phase / Turn Slice Banners
  const turnStarted = newEvents.find((ev) => ev.type === 'TURN_STARTED');
  if (turnStarted && turnStarted.actor !== undefined) {
    const actor = turnStarted.actor;
    if (isVsAi) {
      const isYourTurn = actor === humanPlayerId;
      beats.push({
        kind: 'PHASE_SLICE',
        title: isYourTurn ? 'YOUR TURN' : 'ENEMY TURN',
        subtitle: `Turn ${nextState.turnNumber}`,
        tone: isYourTurn ? 'turn-you' : 'turn-enemy',
        durationMs: dur(680, 360, 280, 180),
      });
    } else {
      beats.push({
        kind: 'PHASE_SLICE',
        title: nextState.players[actor].name.toUpperCase(),
        subtitle: `Turn ${nextState.turnNumber}`,
        tone: actor === 0 ? 'turn-you' : 'turn-enemy',
        durationMs: dur(680, 360, 280, 180),
      });
    }
  } else if (prevState.phase !== 'COMBAT' && nextState.phase === 'COMBAT') {
    beats.push({
      kind: 'PHASE_SLICE',
      title: 'COMBAT PHASE',
      subtitle: 'Break +300 • Fortify +500',
      tone: 'combat',
      durationMs: dur(680, 360, 280, 180),
    });
  }

  // Active (Once per turn) unit effect activation spotlight
  if (action?.type === 'ACTIVATE_UNIT_EFFECT') {
    const prevUnit = prevState.players[action.playerId].deploymentZones[action.slot];
    if (prevUnit) {
      const card = activeUniverse.getCardById(prevUnit.instance.cardId);
      if (card) {
        beats.push({
          kind: 'SPOTLIGHT',
          spotlight: {
            cardId: card.id,
            cardName: card.name,
            triggerBadge: 'ACTIVE',
            triggerTone: 'active',
            statusTag: 'Once Per Turn',
            summary: activeUniverse.formatCardText(card),
          },
          sfx: 'spellCast',
          haptic: 'light',
          durationMs: dur(900, 400, 450, 260),
          skippable: true,
        });
      }
    }
  }

  const consumed = new Set<number>();
  let lastAttackerElement: ElementType | null = null;
  let lastAttackTargetSlot: ZoneSlotIndex | null | undefined = undefined;
  let lastAttackSlot: ZoneSlotIndex | undefined = undefined;

  // Pre-track sacrifice/material units handled by Promote/Evolve convergence flights
  const convergedInstanceIds = new Set<string>();
  const hasPromoteOrEvolve = newEvents.some(
    (e) => e.type === 'UNIT_PROMOTED' || e.type === 'UNIT_EVOLVED',
  );
  if (hasPromoteOrEvolve) {
    for (const ev of newEvents) {
      if (ev.type === 'UNIT_TO_FALLEN' && ev.details?.instanceId) {
        const cause = String(ev.details.cause ?? '').toLowerCase();
        if (
          cause.startsWith('sacrificed') ||
          cause.startsWith('evolution material')
        ) {
          convergedInstanceIds.add(String(ev.details.instanceId));
        }
      }
    }
  }

  // Check if Clash stack unwound during this dispatch
  const clashUnwound = !nextState.clash && prevClashLinks.length > 0;
  const canceledMap = new Map<
    string,
    { targetKey: string; discardFlight?: CardFlightSpec }
  >();
  const handledStrategyInstanceIds = new Set<string>();

  for (let i = 0; i < newEvents.length; i++) {
    const ev = newEvents[i];
    if (ev.type === 'CLASH_CANCELED') {
      const canceledLinkId = String(ev.details?.canceledLinkId ?? '');
      const prevLink = prevState.clash?.stack.find((l) => l.id === canceledLinkId);
      if (prevLink) {
        const targetKey =
          prevLink.strategySlot !== null
            ? `strat-${prevLink.controller}-${prevLink.strategySlot}`
            : 'field';
        handledStrategyInstanceIds.add(prevLink.instance.instanceId);
        const fDur = flightDur(280, 150);
        canceledMap.set(canceledLinkId, {
          targetKey,
          discardFlight:
            fDur > 0
              ? {
                  style: 'ASH_DISCARD',
                  from: { kind: 'ZONE', zoneKey: targetKey },
                  to: { kind: 'ZONE', zoneKey: `fallen-${prevLink.instance.owner}` },
                  faceMode: 'FACE_ONLY',
                  cardId: prevLink.instance.cardId,
                  durationMs: fDur,
                }
              : undefined,
        });
      }
      consumed.add(i);
    }
  }

  if (clashUnwound) {
    const reversed = [...prevClashLinks].reverse();
    for (const entry of reversed) {
      const cancelInfo = canceledMap.get(entry.linkId);
      beats.push({
        kind: 'CLASH_UNWIND_STEP',
        zoneKey: entry.zoneKey,
        linkNum: entry.linkNum,
        canceledTargetKey: cancelInfo?.targetKey,
        canceledDiscardFlight: cancelInfo?.discardFlight,
        durationMs: dur(240, 130, 120, 80),
      });
    }
  }

  // Track if Field replacement happens so we pair prev Field slide + new Field drop smoothly
  const fieldReplacedIdx = newEvents.findIndex(
    (e) => e.type === 'DIVINE_INTERVENTION_REPLACED',
  );
  const fieldActivatedIdx = newEvents.findIndex(
    (e) => e.type === 'DIVINE_INTERVENTION_ACTIVATED',
  );
  if (fieldReplacedIdx >= 0 && fieldActivatedIdx >= 0) {
    consumed.add(fieldReplacedIdx);
  }

  // Walk emitted events in strict chronological order
  for (let i = 0; i < newEvents.length; i++) {
    if (consumed.has(i)) continue;
    const ev = newEvents[i];

    switch (ev.type) {
      case 'DRAW_CARD': {
        // Coalesce multi-draw effects (e.g. draw 2) into staggered flights
        const drawBatch: GameEvent[] = [ev];
        for (let j = i + 1; j < newEvents.length; j++) {
          if (newEvents[j].type === 'DRAW_CARD') {
            drawBatch.push(newEvents[j]);
            consumed.add(j);
          } else {
            break;
          }
        }
        const fDur = flightDur(290, 155);
        const stagger = speed === 'FAST' ? 45 : 80;
        const flights: CardFlightSpec[] = [];
        const hideHandIds: string[] = [];

        drawBatch.forEach((dev, idx) => {
          if (dev.actor === undefined) return;
          const actor = dev.actor;
          const instId = String(dev.details?.instanceId ?? '');
          const cardId = String(dev.details?.cardId ?? '');
          const isViewer = actor === bottomPlayerId;
          if (isViewer && instId) hideHandIds.push(instId);

          if (fDur > 0) {
            flights.push({
              style: isViewer ? 'DRAW_FLIP' : 'ARC',
              from: { kind: 'ZONE', zoneKey: `reserve-${actor}` },
              to: isViewer
                ? handAnchorFor(actor, bottomPlayerId, instId)
                : { kind: 'HAND_EDGE', side: 'top' },
              // Hidden-info rule: Opponent draws fly strictly card-back only
              faceMode: isViewer ? 'FLIP_TO_FACE' : 'BACK_ONLY',
              cardId: isViewer ? cardId : undefined,
              durationMs: fDur,
              delayMs: idx * stagger,
            });
          }
        });

        if (flights.length > 0) {
          const totalMs = Math.max(
            ...flights.map((f) => (f.delayMs ?? 0) + f.durationMs),
          );
          beats.push({
            kind: 'CARD_FLIGHT',
            flights,
            hideHandIds,
            sfx: 'draw',
            durationMs: totalMs,
          });
        } else {
          beats.push({ kind: 'ACTION_CUE', sfx: 'draw', durationMs: 0 });
        }
        break;
      }

      case 'UNIT_DEPLOYED': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        const cardId = String(ev.details?.cardId ?? '');
        const fDur = flightDur(280, 150);

        if (actor !== undefined && slot !== undefined && fDur > 0) {
          const targetKey = `deploy-${actor}-${slot}`;
          const handInstId =
            action?.type === 'DEPLOY_UNIT' ? action.handInstanceId : undefined;
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: 'ARC',
                from: handAnchorFor(actor, bottomPlayerId, handInstId),
                to: { kind: 'ZONE', zoneKey: targetKey },
                faceMode: 'FACE_ONLY',
                cardId,
                durationMs: fDur,
              },
            ],
            hideZoneKeys: [targetKey],
            landZoneKeys: [targetKey],
            sfx: 'deploy',
            haptic: 'light',
            durationMs: fDur,
          });
        } else {
          beats.push({
            kind: 'ACTION_CUE',
            sfx: 'deploy',
            haptic: 'light',
            durationMs: 0,
          });
        }

        const card = activeUniverse.getCardById(cardId);
        if (
          card &&
          (card.category === 'Special Unit' || card.category === 'Evolved Unit') &&
          card.subtype === 'On Deploy'
        ) {
          const nextEv = newEvents[i + 1];
          const fizzled =
            nextEv &&
            (nextEv.type === 'EFFECT_NO_TARGET' || nextEv.type === 'EFFECT_HOPT_SKIPPED') &&
            nextEv.message.startsWith(card.name);
          if (!fizzled) {
            beats.push({
              kind: 'SPOTLIGHT',
              spotlight: {
                cardId: card.id,
                cardName: card.name,
                triggerBadge: 'ON DEPLOY',
                triggerTone: 'deploy',
                statusTag: 'Triggered',
                summary: activeUniverse.formatCardText(card),
              },
              sfx: 'specialReveal',
              durationMs: dur(900, 400, 450, 260),
              skippable: true,
            });
          }
        }
        break;
      }

      case 'UNIT_CONCEALED': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        const fDur = flightDur(280, 150);
        if (actor !== undefined && slot !== undefined && fDur > 0) {
          const targetKey = `deploy-${actor}-${slot}`;
          const handInstId =
            action?.type === 'CONCEAL_UNIT' ? action.handInstanceId : undefined;
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: 'CONCEAL',
                from: handAnchorFor(actor, bottomPlayerId, handInstId),
                to: { kind: 'ZONE', zoneKey: targetKey },
                // Hidden-info rule: Conceal flights are strictly card-back only, rotating -90deg
                faceMode: 'BACK_ONLY',
                startRotationDeg: 0,
                endRotationDeg: -90,
                durationMs: fDur,
              },
            ],
            hideZoneKeys: [targetKey],
            landZoneKeys: [targetKey],
            sfx: 'conceal',
            durationMs: fDur,
          });
        } else {
          beats.push({ kind: 'ACTION_CUE', sfx: 'conceal', durationMs: 0 });
        }
        break;
      }

      case 'TRAP_SET': {
        const actor = ev.actor;
        const slot = ev.details?.strategySlot as ZoneSlotIndex | undefined;
        const fDur = flightDur(260, 140);
        if (actor !== undefined && slot !== undefined && fDur > 0) {
          const targetKey = `strat-${actor}-${slot}`;
          const handInstId =
            action?.type === 'SET_TRAP' ? action.handInstanceId : undefined;
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: 'SET',
                from: handAnchorFor(actor, bottomPlayerId, handInstId),
                to: { kind: 'ZONE', zoneKey: targetKey },
                // Hidden-info rule: Set Trap flies upright card-back only
                faceMode: 'BACK_ONLY',
                startRotationDeg: 0,
                endRotationDeg: 0,
                durationMs: fDur,
              },
            ],
            hideZoneKeys: [targetKey],
            landZoneKeys: [targetKey],
            sfx: 'setTrap',
            durationMs: fDur,
          });
        } else {
          beats.push({ kind: 'ACTION_CUE', sfx: 'setTrap', durationMs: 0 });
        }
        break;
      }

      case 'UNIT_PROMOTED': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        const cardId = String(ev.details?.cardId ?? '');
        const sacSlots = (ev.details?.sacrifices as ZoneSlotIndex[] | undefined) ?? [];

        if (actor !== undefined && slot !== undefined) {
          const targetKey = `deploy-${actor}-${slot}`;
          const convDur = flightDur(230, 125);
          if (convDur > 0 && sacSlots.length > 0) {
            const convFlights: CardFlightSpec[] = [];
            for (const s of sacSlots) {
              const prevU = prevState.players[actor].deploymentZones[s];
              if (prevU) {
                convFlights.push({
                  style: 'CONVERGE',
                  from: { kind: 'ZONE', zoneKey: `deploy-${actor}-${s}` },
                  to: { kind: 'ZONE', zoneKey: targetKey },
                  faceMode: prevU.faceUp ? 'FACE_ONLY' : 'BACK_ONLY',
                  cardId: prevU.faceUp ? prevU.instance.cardId : undefined,
                  durationMs: convDur,
                });
              }
            }
            if (convFlights.length > 0) {
              beats.push({
                kind: 'CARD_FLIGHT',
                flights: convFlights,
                hideZoneKeys: [targetKey],
                durationMs: convDur,
              });
            }
          }

          const dropDur = flightDur(270, 145);
          const handInstId =
            action?.type === 'PROMOTE_UNIT' ? action.handInstanceId : undefined;
          if (dropDur > 0) {
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'ARC',
                  from: handAnchorFor(actor, bottomPlayerId, handInstId),
                  to: { kind: 'ZONE', zoneKey: targetKey },
                  faceMode: 'FACE_ONLY',
                  cardId,
                  durationMs: dropDur,
                },
              ],
              hideZoneKeys: [targetKey],
              landZoneKeys: [targetKey],
              sfx: 'promote',
              haptic: 'light',
              vfx: [{ spec: { kind: 'PROMOTE_CONVERGE', targetKey }, durationMs: 400 }],
              durationMs: dropDur,
            });
          } else {
            beats.push({
              kind: 'ACTION_CUE',
              sfx: 'promote',
              haptic: 'light',
              vfx: [{ spec: { kind: 'PROMOTE_CONVERGE', targetKey }, durationMs: 400 }],
              durationMs: dur(220, 120, 100, 60),
            });
          }
        }

        const card = activeUniverse.getCardById(cardId);
        if (
          card &&
          (card.category === 'Special Unit' || card.category === 'Evolved Unit') &&
          card.subtype === 'On Deploy'
        ) {
          const nextEv = newEvents[i + 1];
          const fizzled =
            nextEv &&
            (nextEv.type === 'EFFECT_NO_TARGET' || nextEv.type === 'EFFECT_HOPT_SKIPPED') &&
            nextEv.message.startsWith(card.name);
          if (!fizzled) {
            beats.push({
              kind: 'SPOTLIGHT',
              spotlight: {
                cardId: card.id,
                cardName: card.name,
                triggerBadge: 'ON DEPLOY',
                triggerTone: 'deploy',
                statusTag: 'Triggered',
                summary: activeUniverse.formatCardText(card),
              },
              sfx: 'specialReveal',
              durationMs: dur(900, 400, 450, 260),
              skippable: true,
            });
          }
        }
        break;
      }

      case 'UNIT_EVOLVED': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        const cardId = String(ev.details?.cardId ?? '');

        if (actor !== undefined && slot !== undefined) {
          const targetKey = `deploy-${actor}-${slot}`;
          const convDur = flightDur(240, 130);
          if (convDur > 0) {
            const convFlights: CardFlightSpec[] = [];
            // Converge field materials from prevState
            for (const s of [0, 1, 2] as const) {
              const prevU = prevState.players[actor].deploymentZones[s];
              if (prevU && convergedInstanceIds.has(prevU.instance.instanceId)) {
                convFlights.push({
                  style: 'CONVERGE',
                  from: { kind: 'ZONE', zoneKey: `deploy-${actor}-${s}` },
                  to: { kind: 'ZONE', zoneKey: targetKey },
                  faceMode: prevU.faceUp ? 'FACE_ONLY' : 'BACK_ONLY',
                  cardId: prevU.faceUp ? prevU.instance.cardId : undefined,
                  durationMs: convDur,
                });
              }
            }
            // Converge hand materials that moved from prevState.hand to nextState.fallenZone
            const nextHandIds = new Set(
              nextState.players[actor].hand.map((h) => h.instanceId),
            );
            const prevFallenIds = new Set(
              prevState.players[actor].fallenZone.map((f) => f.instanceId),
            );
            for (const h of prevState.players[actor].hand) {
              if (
                !nextHandIds.has(h.instanceId) &&
                !prevFallenIds.has(h.instanceId) &&
                nextState.players[actor].fallenZone.some(
                  (f) => f.instanceId === h.instanceId,
                )
              ) {
                const hCard = activeUniverse.getCardById(h.cardId);
                if (hCard && isUnitCard(hCard)) {
                  convFlights.push({
                    style: 'CONVERGE',
                    from: handAnchorFor(actor, bottomPlayerId, h.instanceId),
                    to: { kind: 'ZONE', zoneKey: targetKey },
                    faceMode: 'FACE_ONLY',
                    cardId: h.cardId,
                    durationMs: convDur,
                  });
                }
              }
            }

            if (convFlights.length > 0) {
              beats.push({
                kind: 'CARD_FLIGHT',
                flights: convFlights,
                hideZoneKeys: [targetKey],
                durationMs: convDur,
              });
            }
          }

          const swoopDur = flightDur(350, 190);
          if (swoopDur > 0) {
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'EVOLVE_SWOOP',
                  from: { kind: 'ZONE', zoneKey: `evo-${actor}` },
                  to: { kind: 'ZONE', zoneKey: targetKey },
                  faceMode: 'FACE_ONLY',
                  cardId,
                  durationMs: swoopDur,
                },
              ],
              hideZoneKeys: [targetKey],
              landZoneKeys: [targetKey],
              sfx: 'evolve',
              haptic: 'hit',
              vfx: [{ spec: { kind: 'EVOLVE_VORTEX', targetKey }, durationMs: 470 }],
              durationMs: swoopDur,
            });
          } else {
            beats.push({
              kind: 'ACTION_CUE',
              sfx: 'evolve',
              haptic: 'hit',
              vfx: [{ spec: { kind: 'EVOLVE_VORTEX', targetKey }, durationMs: 470 }],
              durationMs: dur(300, 160, 120, 80),
            });
          }
        }

        const card = activeUniverse.getCardById(cardId);
        if (card && card.subtype === 'On Deploy') {
          beats.push({
            kind: 'SPOTLIGHT',
            spotlight: {
              cardId: card.id,
              cardName: card.name,
              triggerBadge: 'ON DEPLOY',
              triggerTone: 'deploy',
              statusTag: 'Evolved',
              summary: activeUniverse.formatCardText(card),
            },
            sfx: 'specialReveal',
            durationMs: dur(900, 400, 450, 260),
            skippable: true,
          });
        }
        break;
      }

      case 'UNIT_RANKED_UP': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        const cardId = String(ev.details?.cardId ?? '');
        const fDur = flightDur(300, 160);
        if (actor !== undefined && slot !== undefined && fDur > 0) {
          const targetKey = `deploy-${actor}-${slot}`;
          const fromReserve = ev.message.includes('from Reserve Zone');
          const fromDiscard = ev.message.includes('from Discard Zone');
          const from: FlightAnchorRef = fromReserve
            ? { kind: 'ZONE', zoneKey: `reserve-${actor}` }
            : fromDiscard
              ? { kind: 'ZONE', zoneKey: `fallen-${actor}` }
              : handAnchorFor(actor, bottomPlayerId);
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: fromReserve ? 'DRAW_FLIP' : 'ARC',
                from,
                to: { kind: 'ZONE', zoneKey: targetKey },
                // Hidden Reserve flips card-back -> face mid-flight; Discard/Hand flies face-up
                faceMode: fromReserve ? 'FLIP_TO_FACE' : 'FACE_ONLY',
                cardId,
                durationMs: fDur,
              },
            ],
            hideZoneKeys: [targetKey],
            landZoneKeys: [targetKey],
            sfx: 'deploy',
            haptic: 'light',
            durationMs: fDur,
          });
        } else {
          beats.push({
            kind: 'ACTION_CUE',
            sfx: 'deploy',
            haptic: 'light',
            durationMs: 0,
          });
        }
        break;
      }

      case 'UNIT_SPECIAL_DEPLOYED_TO_OPPONENT': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        const cardId = String(ev.details?.cardId ?? '');
        const fDur = flightDur(330, 175);
        if (actor !== undefined && slot !== undefined && fDur > 0) {
          const opp = opponentId(actor);
          const targetKey = `deploy-${opp}-${slot}`;
          const handInstId =
            action?.type === 'SPECIAL_DEPLOY_TO_OPPONENT'
              ? action.handInstanceId
              : undefined;
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: 'ARC',
                from: handAnchorFor(actor, bottomPlayerId, handInstId),
                to: { kind: 'ZONE', zoneKey: targetKey },
                faceMode: 'FACE_ONLY',
                cardId,
                durationMs: fDur,
              },
            ],
            hideZoneKeys: [targetKey],
            landZoneKeys: [targetKey],
            sfx: 'deploy',
            haptic: 'hit',
            durationMs: fDur,
          });
        }
        break;
      }

      case 'UNIT_FLIPPED_MANUAL': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        if (actor !== undefined && slot !== undefined) {
          beats.push({
            kind: 'FLIP_UNIT',
            zoneKey: `deploy-${actor}-${slot}`,
            mode: 'MANUAL_REVEAL',
            survived: true,
            sfx: 'stanceSwitch',
            durationMs: dur(420, 220, 140, 90),
          });
        } else {
          beats.push({ kind: 'ACTION_CUE', sfx: 'stanceSwitch', durationMs: 0 });
        }
        break;
      }

      case 'STANCE_SWITCHED': {
        // Unified CardTile rotates smoothly over 240ms CSS transition
        beats.push({
          kind: 'ACTION_CUE',
          sfx: 'stanceSwitch',
          durationMs: dur(240, 130, 60, 40),
        });
        break;
      }

      case 'UNIT_FORCED_CONCEAL': {
        const actor = ev.actor;
        const slot = ev.details?.slot as ZoneSlotIndex | undefined;
        if (actor !== undefined && slot !== undefined) {
          beats.push({
            kind: 'FLIP_UNIT',
            zoneKey: `deploy-${actor}-${slot}`,
            mode: 'FORCE_CONCEAL',
            survived: true,
            sfx: 'conceal',
            durationMs: dur(380, 200, 120, 80),
          });
        }
        break;
      }

      case 'SPELL_ACTIVATED': {
        const actor = ev.actor;
        const stratSlot = ev.details?.strategySlot as ZoneSlotIndex | undefined;
        const cardId = String(ev.details?.cardId ?? '');
        const card = activeUniverse.getCardById(cardId);
        const fDur = flightDur(250, 135);
        const targetKey =
          actor !== undefined && stratSlot !== undefined
            ? `strat-${actor}-${stratSlot}`
            : null;

        if (actor !== undefined && targetKey && fDur > 0) {
          const handInstId =
            action?.type === 'ACTIVATE_SPELL' ? action.handInstanceId : undefined;
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: 'ARC',
                from: handAnchorFor(actor, bottomPlayerId, handInstId),
                to: { kind: 'ZONE', zoneKey: targetKey },
                faceMode: 'FACE_ONLY',
                cardId,
                durationMs: fDur,
              },
            ],
            hideZoneKeys: [targetKey],
            landZoneKeys: [targetKey],
            sfx: 'spellCast',
            durationMs: fDur,
          });
        }

        if (card) {
          const subLabel =
            activeUniverse.formatSubtype(card.category, card.subtype) ??
            activeUniverse.formatCategory(card.category);
          const liftDur = flightDur(300, 160);
          const liftFlights: CardFlightSpec[] | undefined =
            targetKey && liftDur > 0 && card.subtype === 'Instant'
              ? [
                  {
                    style: 'LIFT_ACTIVATE',
                    from: { kind: 'ZONE', zoneKey: targetKey },
                    to: { kind: 'ZONE', zoneKey: targetKey },
                    faceMode: 'FACE_ONLY',
                    cardId: card.id,
                    durationMs: liftDur,
                  },
                ]
              : undefined;
          beats.push({
            kind: 'SPOTLIGHT',
            spotlight: {
              cardId: card.id,
              cardName: card.name,
              triggerBadge: subLabel.toUpperCase(),
              triggerTone: 'spell',
              summary: activeUniverse.formatCardText(card),
            },
            sfx: targetKey && fDur > 0 ? undefined : 'spellCast',
            flights: liftFlights,
            durationMs: dur(850, 380, 400, 240),
            skippable: true,
          });
        } else if (!targetKey || fDur === 0) {
          beats.push({ kind: 'ACTION_CUE', sfx: 'spellCast', durationMs: 0 });
        }
        break;
      }

      case 'RELIC_EQUIPPED': {
        const relicInstId = String(ev.details?.relicInstanceId ?? '');
        const unitInstId = String(ev.details?.unitInstanceId ?? '');
        const bDur = flightDur(290, 160);
        let beam: CardFlightSpec | null = null;
        if (bDur > 0 && relicInstId && unitInstId) {
          let fromKey: string | null = null;
          let toKey: string | null = null;
          for (const p of [0, 1] as const) {
            for (const s of [0, 1, 2] as const) {
              if (
                nextState.players[p].strategyZones[s]?.instance.instanceId ===
                relicInstId
              ) {
                fromKey = `strat-${p}-${s}`;
              }
              if (
                nextState.players[p].deploymentZones[s]?.instance.instanceId ===
                unitInstId
              ) {
                toKey = `deploy-${p}-${s}`;
              }
            }
          }
          if (fromKey && toKey) {
            beam = {
              style: 'RELIC_BEAM',
              from: { kind: 'ZONE', zoneKey: fromKey },
              to: { kind: 'ZONE', zoneKey: toKey },
              faceMode: 'BACK_ONLY',
              durationMs: bDur,
            };
          }
        }

        if (beam) {
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [beam],
            sfx: 'relicEquip',
            haptic: 'light',
            durationMs: bDur,
          });
        } else {
          beats.push({
            kind: 'ACTION_CUE',
            sfx: 'relicEquip',
            haptic: 'light',
            durationMs: 0,
          });
        }
        break;
      }

      case 'UNIT_ABSORBED_AS_RELIC': {
        const actor = ev.actor;
        const cardId = String(ev.details?.cardId ?? '');
        const stratSlot = ev.details?.strategySlot as ZoneSlotIndex | undefined;
        const fDur = flightDur(310, 165);
        if (actor !== undefined && fDur > 0) {
          const opp = opponentId(actor);
          // Find enemy unit that vanished from prevState
          let fromKey: string | null = null;
          for (const s of [0, 1, 2] as const) {
            const pu = prevState.players[opp].deploymentZones[s];
            const nu = nextState.players[opp].deploymentZones[s];
            if (pu && !nu && (!cardId || pu.instance.cardId === cardId)) {
              fromKey = `deploy-${opp}-${s}`;
              break;
            }
          }
          let targetStrat: ZoneSlotIndex | null = stratSlot ?? null;
          if (targetStrat === null) {
            for (const s of [0, 1, 2] as const) {
              const pst = prevState.players[actor].strategyZones[s];
              const nst = nextState.players[actor].strategyZones[s];
              if (!pst && nst) {
                targetStrat = s;
                break;
              }
            }
          }
          if (fromKey && targetStrat !== null) {
            const toKey = `strat-${actor}-${targetStrat}`;
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'RELIC_ABSORB',
                  from: { kind: 'ZONE', zoneKey: fromKey },
                  to: { kind: 'ZONE', zoneKey: toKey },
                  faceMode: 'FACE_ONLY',
                  cardId:
                    cardId ||
                    prevState.players[opp].deploymentZones[
                      Number(fromKey.split('-')[2]) as ZoneSlotIndex
                    ]?.instance.cardId,
                  durationMs: fDur,
                },
              ],
              sfx: 'relicEquip',
              haptic: 'hit',
              durationMs: fDur,
            });
          }
        }
        break;
      }

      case 'DIVINE_INTERVENTION_ACTIVATED': {
        const actor = ev.actor;
        const cardId = String(ev.details?.cardId ?? '');
        const card = activeUniverse.getCardById(cardId);
        const fDur = flightDur(310, 165);
        const flights: CardFlightSpec[] = [];

        // If a previous Field card was replaced, slide it to Discard simultaneously
        if (fDur > 0 && prevState.divineIntervention) {
          flights.push({
            style: 'ASH_DISCARD',
            from: { kind: 'ZONE', zoneKey: 'field' },
            to: {
              kind: 'ZONE',
              zoneKey: `fallen-${prevState.divineIntervention.instance.owner}`,
            },
            faceMode: 'FACE_ONLY',
            cardId: prevState.divineIntervention.instance.cardId,
            durationMs: fDur,
          });
        }
        if (fDur > 0 && actor !== undefined) {
          const handInstId =
            action?.type === 'ACTIVATE_DIVINE_INTERVENTION'
              ? action.handInstanceId
              : undefined;
          flights.push({
            style: 'ARC',
            from: handAnchorFor(actor, bottomPlayerId, handInstId),
            to: { kind: 'ZONE', zoneKey: 'field' },
            faceMode: 'FACE_ONLY',
            cardId,
            durationMs: fDur,
          });
        }

        if (flights.length > 0) {
          beats.push({
            kind: 'CARD_FLIGHT',
            flights,
            hideZoneKeys: ['field'],
            landZoneKeys: ['field'],
            sfx: 'fieldCast',
            durationMs: fDur,
          });
        }

        if (card) {
          beats.push({
            kind: 'SPOTLIGHT',
            spotlight: {
              cardId: card.id,
              cardName: card.name,
              triggerBadge: 'FIELD',
              triggerTone: 'field',
              summary: activeUniverse.formatCardText(card),
            },
            sfx: flights.length > 0 ? undefined : 'fieldCast',
            durationMs: dur(850, 380, 400, 240),
            skippable: true,
          });
        } else if (flights.length === 0) {
          beats.push({ kind: 'ACTION_CUE', sfx: 'fieldCast', durationMs: 0 });
        }
        break;
      }

      case 'DIVINE_INTERVENTION_ACTIVE': {
        const alreadyActivated = newEvents.some(
          (e) => e.type === 'DIVINE_INTERVENTION_ACTIVATED',
        );
        if (!alreadyActivated) {
          beats.push({ kind: 'ACTION_CUE', sfx: 'fieldCast', durationMs: 0 });
        }
        break;
      }

      case 'TRAP_ACTIVATED': {
        const subtype = String(ev.details?.subtype ?? '');
        const isCounter = subtype === 'Counter';
        const cardId = String(ev.details?.cardId ?? '');
        const card = activeUniverse.getCardById(cardId);
        const vfx: Array<{ spec: VfxSpec; durationMs: number }> = [];
        let trapZoneKey: string | null = null;

        if (ev.actor !== undefined) {
          for (const s of [0, 1, 2] as const) {
            const prevSt = prevState.players[ev.actor].strategyZones[s];
            const nextSt = nextState.players[ev.actor].strategyZones[s];
            if (prevSt && !prevSt.faceUp && (!nextSt || nextSt.faceUp)) {
              trapZoneKey = `strat-${ev.actor}-${s}`;
              if (!isCounter) {
                vfx.push({
                  spec: { kind: 'SNARE_RING', targetKey: trapZoneKey },
                  durationMs: 370,
                });
              }
              break;
            }
          }
        }

        const liftDur = flightDur(320, 170);
        const liftFlights: CardFlightSpec[] | undefined =
          trapZoneKey && liftDur > 0 && card
            ? [
                {
                  style: 'LIFT_ACTIVATE',
                  from: { kind: 'ZONE', zoneKey: trapZoneKey },
                  to: { kind: 'ZONE', zoneKey: trapZoneKey },
                  faceMode: 'FLIP_TO_FACE',
                  cardId: card.id,
                  durationMs: liftDur,
                },
              ]
            : undefined;

        if (card) {
          const subLabel =
            activeUniverse.formatSubtype(card.category, card.subtype) ??
            (isCounter ? 'Counter' : 'Snare');
          beats.push({
            kind: 'SPOTLIGHT',
            spotlight: {
              cardId: card.id,
              cardName: card.name,
              triggerBadge: `${subLabel.toUpperCase()} TRAP`,
              triggerTone: 'trap',
              summary: activeUniverse.formatCardText(card),
            },
            sfx: isCounter ? 'trapCounter' : 'trapSnare',
            haptic: isCounter ? 'hit' : 'light',
            vfx,
            flights: liftFlights,
            durationMs: dur(900, 420, 420, 260),
            skippable: true,
          });
        } else {
          beats.push({
            kind: 'ACTION_CUE',
            sfx: isCounter ? 'trapCounter' : 'trapSnare',
            haptic: isCounter ? 'hit' : 'light',
            vfx,
            durationMs: dur(240, 120, 100, 60),
          });
        }
        break;
      }

      case 'CARD_DISCARDED': {
        const targetPlayerId = Number(
          ev.details?.targetPlayerId ?? ev.actor ?? 0,
        ) as PlayerId;
        const cardId = String(ev.details?.cardId ?? '');
        const instId = String(ev.details?.instanceId ?? '');
        const blindReveal = ev.details?.blindReveal === true;

        if (blindReveal) {
          // OPPONENT_BLIND: card-back lifts to center -> rotateY flip reveal hold -> flies to Discard
          const blindDur = flightDur(1050, 520);
          if (blindDur > 0) {
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'BLIND_REVEAL',
                  from: handAnchorFor(targetPlayerId, bottomPlayerId, instId),
                  to: { kind: 'ZONE', zoneKey: `fallen-${targetPlayerId}` },
                  faceMode: 'FLIP_TO_FACE',
                  cardId,
                  durationMs: blindDur,
                },
              ],
              sfx: 'discard',
              durationMs: blindDur,
            });
          } else {
            beats.push({ kind: 'ACTION_CUE', sfx: 'discard', durationMs: 0 });
          }
        } else {
          // OWN or OPPONENT_REVEALED: face-up card flies directly to Discard Zone
          const fDur = flightDur(280, 150);
          if (fDur > 0) {
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'ASH_DISCARD',
                  from: handAnchorFor(targetPlayerId, bottomPlayerId, instId),
                  to: { kind: 'ZONE', zoneKey: `fallen-${targetPlayerId}` },
                  faceMode: 'FACE_ONLY',
                  cardId,
                  durationMs: fDur,
                },
              ],
              sfx: 'discard',
              durationMs: fDur,
            });
          } else {
            beats.push({ kind: 'ACTION_CUE', sfx: 'discard', durationMs: 0 });
          }
        }
        break;
      }

      case 'RESERVE_MILLED': {
        const targetPlayer = Number(
          ev.details?.targetPlayer ?? ev.actor ?? 0,
        ) as PlayerId;
        const count = Math.min(4, Math.max(1, Number(ev.details?.count ?? 1)));
        const fDur = flightDur(270, 145);
        const stagger = speed === 'FAST' ? 35 : 65;
        if (fDur > 0) {
          const flights: CardFlightSpec[] = [];
          for (let m = 0; m < count; m += 1) {
            flights.push({
              style: 'ASH_DISCARD',
              from: { kind: 'ZONE', zoneKey: `reserve-${targetPlayer}` },
              to: { kind: 'ZONE', zoneKey: `fallen-${targetPlayer}` },
              faceMode: 'BACK_ONLY',
              durationMs: fDur,
              delayMs: m * stagger,
            });
          }
          beats.push({
            kind: 'CARD_FLIGHT',
            flights,
            sfx: 'discard',
            durationMs: (count - 1) * stagger + fDur,
          });
        } else {
          beats.push({ kind: 'ACTION_CUE', sfx: 'discard', durationMs: 0 });
        }
        break;
      }

      case 'UNIT_EXILED':
      case 'CARD_EXILED': {
        const cardId = String(ev.details?.cardId ?? '');
        const instId = String(ev.details?.instanceId ?? '');
        const actor = ev.actor ?? 0;
        const fDur = flightDur(360, 195);
        if (fDur > 0) {
          let from: FlightAnchorRef = { kind: 'ZONE', zoneKey: `fallen-${actor}` };
          let owner: PlayerId = actor;
          if (ev.type === 'UNIT_EXILED' && instId) {
            const prevU = findPrevUnitAnywhereByInstance(prevState, instId);
            if (prevU) {
              from = { kind: 'ZONE', zoneKey: `deploy-${prevU.owner}-${prevU.slot}` };
              owner = prevU.unit.instance.owner;
            }
          } else if (ev.type === 'CARD_EXILED' && instId) {
            for (const p of [0, 1] as const) {
              if (prevState.players[p].fallenZone.some((f) => f.instanceId === instId)) {
                from = { kind: 'ZONE', zoneKey: `fallen-${p}` };
                owner = p;
                break;
              }
            }
          }
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: 'VOID_EXILE',
                from,
                to: { kind: 'VOID_BADGE', playerId: owner },
                faceMode: 'FACE_ONLY',
                cardId,
                durationMs: fDur,
              },
            ],
            sfx: 'exile',
            durationMs: fDur,
          });
        } else {
          beats.push({ kind: 'ACTION_CUE', sfx: 'exile', durationMs: 0 });
        }
        break;
      }

      case 'UNIT_RETURNED_TO_HAND': {
        const instId = String(ev.details?.instanceId ?? '');
        const cardId = String(ev.details?.cardId ?? '');
        const fDur = flightDur(300, 160);
        if (fDur > 0 && instId) {
          const prevU = findPrevUnitAnywhereByInstance(prevState, instId);
          if (prevU) {
            const owner = prevU.unit.instance.owner;
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'ARC',
                  from: { kind: 'ZONE', zoneKey: `deploy-${prevU.owner}-${prevU.slot}` },
                  to: handAnchorFor(owner, bottomPlayerId, instId),
                  faceMode: prevU.unit.faceUp ? 'FACE_ONLY' : 'BACK_ONLY',
                  cardId: prevU.unit.faceUp ? cardId : undefined,
                  durationMs: fDur,
                },
              ],
              hideHandIds: owner === bottomPlayerId ? [instId] : undefined,
              sfx: 'draw',
              durationMs: fDur,
            });
          }
        }
        break;
      }

      case 'UNIT_RETURNED_TO_EVOLUTION': {
        const instId = String(ev.details?.instanceId ?? '');
        const cardId = String(ev.details?.cardId ?? '');
        const fDur = flightDur(340, 180);
        if (fDur > 0 && instId) {
          const prevU = findPrevUnitAnywhereByInstance(prevState, instId);
          if (prevU) {
            const owner = prevU.unit.instance.owner;
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'BOUNCE_EVO',
                  from: { kind: 'ZONE', zoneKey: `deploy-${prevU.owner}-${prevU.slot}` },
                  to: { kind: 'ZONE', zoneKey: `evo-${owner}` },
                  faceMode: 'FACE_ONLY',
                  cardId,
                  durationMs: fDur,
                },
              ],
              sfx: 'evolve',
              durationMs: fDur,
            });
          }
        }
        break;
      }

      case 'CONTROL_TAKEN':
      case 'CONTROL_RETURNED': {
        const destOwner = ev.actor;
        const destSlot = ev.details?.slot as ZoneSlotIndex | undefined;
        const cardId = String(ev.details?.cardId ?? '');
        const fDur = flightDur(320, 170);
        if (destOwner !== undefined && destSlot !== undefined && fDur > 0) {
          const destKey = `deploy-${destOwner}-${destSlot}`;
          const destUnit = nextState.players[destOwner].deploymentZones[destSlot];
          const prevOwner = opponentId(destOwner);
          let fromKey: string | null = null;
          if (destUnit) {
            const foundPrev = findPrevUnitByInstance(
              prevState,
              prevOwner,
              destUnit.instance.instanceId,
            );
            if (foundPrev) fromKey = `deploy-${prevOwner}-${foundPrev.slot}`;
          }
          if (!fromKey) {
            for (const s of [0, 1, 2] as const) {
              const pu = prevState.players[prevOwner].deploymentZones[s];
              if (pu && (!cardId || pu.instance.cardId === cardId)) {
                fromKey = `deploy-${prevOwner}-${s}`;
                break;
              }
            }
          }
          if (fromKey) {
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: [
                {
                  style: 'ARC',
                  from: { kind: 'ZONE', zoneKey: fromKey },
                  to: { kind: 'ZONE', zoneKey: destKey },
                  faceMode: 'FACE_ONLY',
                  cardId: destUnit?.instance.cardId ?? cardId,
                  durationMs: fDur,
                },
              ],
              hideZoneKeys: [destKey],
              landZoneKeys: [destKey],
              sfx: 'stanceSwitch',
              durationMs: fDur,
            });
          }
        }
        break;
      }

      case 'CARD_RETURNED_TO_RESERVE': {
        const actor = ev.actor ?? 0;
        const cardId = String(ev.details?.cardId ?? '');
        const fDur = flightDur(280, 150);
        if (fDur > 0) {
          beats.push({
            kind: 'CARD_FLIGHT',
            flights: [
              {
                style: 'RECYCLE_RESERVE',
                from: { kind: 'ZONE', zoneKey: `fallen-${actor}` },
                to: { kind: 'ZONE', zoneKey: `reserve-${actor}` },
                faceMode: 'FACE_ONLY',
                cardId,
                durationMs: fDur,
              },
            ],
            sfx: 'draw',
            durationMs: fDur,
          });
        }
        break;
      }

      case 'SHUFFLE_DECK': {
        const actor = ev.actor;
        if (actor !== undefined) {
          // If cards moved from hand into reserve (e.g. SHUFFLE_HAND_REDRAW), arc them back first
          const fDur = flightDur(250, 135);
          const nextHandSet = new Set(
            nextState.players[actor].hand.map((h) => h.instanceId),
          );
          const nextResSet = new Set(
            nextState.players[actor].reserveZone.map((r) => r.instanceId),
          );
          const handToRes = prevState.players[actor].hand.filter(
            (h) => !nextHandSet.has(h.instanceId) && nextResSet.has(h.instanceId),
          );
          if (handToRes.length > 0 && fDur > 0) {
            const stagger = speed === 'FAST' ? 30 : 50;
            const capped = handToRes.slice(0, 4);
            beats.push({
              kind: 'CARD_FLIGHT',
              flights: capped.map((h, idx) => ({
                style: 'RECYCLE_RESERVE',
                from: handAnchorFor(actor, bottomPlayerId, h.instanceId),
                to: { kind: 'ZONE', zoneKey: `reserve-${actor}` },
                faceMode: 'BACK_ONLY',
                durationMs: fDur,
                delayMs: idx * stagger,
              })),
              durationMs: (capped.length - 1) * stagger + fDur,
            });
          }

          beats.push({
            kind: 'SHUFFLE_STACK',
            playerIds: [actor],
            durationMs: dur(250, 140, 80, 50),
          });
        }
        break;
      }

      case 'AURA_EXPIRED': {
        const actor = ev.actor;
        const fDur = flightDur(280, 150);
        if (actor !== undefined && fDur > 0) {
          for (const s of [0, 1, 2] as const) {
            const pst = prevState.players[actor].strategyZones[s];
            const nst = nextState.players[actor].strategyZones[s];
            if (pst && !nst) {
              handledStrategyInstanceIds.add(pst.instance.instanceId);
              beats.push({
                kind: 'CARD_FLIGHT',
                flights: [
                  {
                    style: 'ASH_DISCARD',
                    from: { kind: 'ZONE', zoneKey: `strat-${actor}-${s}` },
                    to: { kind: 'ZONE', zoneKey: `fallen-${pst.instance.owner}` },
                    faceMode: 'FACE_ONLY',
                    cardId: pst.instance.cardId,
                    durationMs: fDur,
                  },
                ],
                sfx: 'discard',
                durationMs: fDur,
              });
              break;
            }
          }
        }
        break;
      }

      case 'EFFECT_RESOLVED': {
        // Handle set Strategy bounce back to hand (card-back only)
        if (
          ev.message.includes('returned a set') &&
          ev.message.includes('hand') &&
          ev.actor !== undefined
        ) {
          const opp = opponentId(ev.actor);
          const fDur = flightDur(280, 150);
          if (fDur > 0) {
            for (const s of [0, 1, 2] as const) {
              const pst = prevState.players[opp].strategyZones[s];
              const nst = nextState.players[opp].strategyZones[s];
              if (pst && !nst) {
                handledStrategyInstanceIds.add(pst.instance.instanceId);
                beats.push({
                  kind: 'CARD_FLIGHT',
                  flights: [
                    {
                      style: 'ARC',
                      from: { kind: 'ZONE', zoneKey: `strat-${opp}-${s}` },
                      to: handAnchorFor(opp, bottomPlayerId),
                      faceMode: 'BACK_ONLY',
                      durationMs: fDur,
                    },
                  ],
                  sfx: 'draw',
                  durationMs: fDur,
                });
                break;
              }
            }
          }
        }
        break;
      }

      case 'ATTACK_DECLARED': {
        if (ev.actor !== undefined) {
          const atkPlayer = ev.actor;
          const defPlayer = opponentId(atkPlayer);
          const atkSlot = ev.details?.attackerSlot as ZoneSlotIndex | undefined;
          const tgtSlot =
            (ev.details?.targetSlot as ZoneSlotIndex | null | undefined) ?? null;
          lastAttackSlot = atkSlot;
          lastAttackTargetSlot = tgtSlot;
          if (atkSlot !== undefined) {
            const atkUnit =
              prevState.players[atkPlayer].deploymentZones[atkSlot] ??
              nextState.players[atkPlayer].deploymentZones[atkSlot];
            const atkCard = atkUnit
              ? activeUniverse.getCardById(atkUnit.instance.cardId)
              : undefined;
            lastAttackerElement = getCardElement(atkCard);
            const lungeZoneKey = `deploy-${atkPlayer}-${atkSlot}`;
            beats.push({
              kind: 'ATTACK_DECLARE',
              lungeZoneKey,
              lungeDir: atkPlayer === bottomPlayerId ? 'up' : 'down',
              arrow: {
                fromKey: lungeZoneKey,
                toKey:
                  tgtSlot !== null
                    ? `deploy-${defPlayer}-${tgtSlot}`
                    : `commander-hp-${defPlayer}`,
                isDirect: tgtSlot === null,
              },
              element: lastAttackerElement,
              durationMs: dur(290, 150, 120, 80),
            });
          }
        }
        break;
      }

      case 'CONCEALED_FLIPPED': {
        if (ev.actor !== undefined && ev.details?.slot !== undefined) {
          const pId = ev.actor;
          const slot = ev.details.slot as ZoneSlotIndex;
          const zoneKey = `deploy-${pId}-${slot}`;
          const survived = nextState.players[pId].deploymentZones[slot] !== null;
          beats.push({
            kind: 'FLIP_UNIT',
            zoneKey,
            mode: 'COMBAT_REVEAL',
            survived,
            durationMs: dur(440, 220, 140, 90),
          });
        }
        break;
      }

      case 'SPECIAL_UNIT_REVEALED': {
        if (ev.details) {
          const cardId = String(ev.details.cardId ?? '');
          const card = activeUniverse.getCardById(cardId);
          const activatesOnFlip = Boolean(ev.details.activatesOnFlip);
          const cardName = card?.name ?? String(ev.details.cardName ?? '');
          const summary = card
            ? activeUniverse.formatCardText(card)
            : String(ev.details.text ?? '');
          beats.push({
            kind: 'SPOTLIGHT',
            spotlight: {
              cardId: card?.id ?? cardId,
              cardName,
              triggerBadge: activatesOnFlip ? 'ON REVEAL' : 'REVEALED',
              triggerTone: activatesOnFlip ? 'reveal' : 'muted',
              statusTag: activatesOnFlip ? 'Triggered' : 'No Flip Trigger',
              summary,
            },
            sfx: 'specialReveal',
            durationMs: activatesOnFlip
              ? dur(1200, 500, 550, 300)
              : dur(850, 380, 380, 220),
            skippable: true,
          });
        }
        break;
      }

      case 'COMBAT_CALCULATED': {
        const atkPlayer =
          ev.actor ?? prevState.combat?.attackerPlayer ?? bottomPlayerId;
        const defPlayer = opponentId(atkPlayer);
        const atkSlot = lastAttackSlot ?? prevState.combat?.attackerSlot;
        let attackerEl = lastAttackerElement;
        if (!attackerEl && atkSlot !== undefined) {
          const u = prevState.players[atkPlayer].deploymentZones[atkSlot];
          if (u) attackerEl = getCardElement(activeUniverse.getCardById(u.instance.cardId));
        }

        const targetSlotFromDecl =
          lastAttackTargetSlot !== undefined
            ? lastAttackTargetSlot
            : (prevState.combat?.targetSlot ?? null);
        const targetKey =
          targetSlotFromDecl !== null && targetSlotFromDecl !== undefined
            ? `deploy-${defPlayer}-${targetSlotFromDecl}`
            : `commander-hp-${defPlayer}`;

        const outcome = String(ev.details?.outcome ?? 'NEUTRAL');
        const defenderDefeated = Boolean(ev.details?.defenderDefeated);
        const defenderDamage = Number(ev.details?.defenderDamage ?? 0);
        const hasPiercing = Boolean(ev.details?.hasPiercing);

        const combatPopups: PendingDamagePopup[] = [];
        for (let j = i + 1; j < newEvents.length; j++) {
          const nextEv = newEvents[j];
          if (nextEv.type === 'COMBAT_DAMAGE' && nextEv.actor !== undefined) {
            const amount = Number(nextEv.details?.amount ?? 0);
            if (amount > 0) {
              combatPopups.push({
                playerId: nextEv.actor,
                amount,
                kind: 'COMBAT',
              });
            }
            consumed.add(j);
          } else {
            break;
          }
        }

        const wasBlocked =
          targetSlotFromDecl !== null && !defenderDefeated && defenderDamage === 0;

        beats.push({
          kind: 'COMBAT_IMPACT',
          targetKey,
          outcome,
          hasPiercing,
          defenderPlayer: defPlayer,
          defenderDamage,
          attackerElement: attackerEl,
          wasBlocked,
          damagePopups: combatPopups,
          boardDamageText:
            !wasBlocked && targetSlotFromDecl !== null && defenderDamage > 0
              ? `−${defenderDamage.toLocaleString()}`
              : undefined,
          durationMs: dur(330, 180, 140, 90),
        });
        break;
      }

      case 'UNIT_TO_FALLEN': {
        const destroyed: Array<{ zoneKey: string; element: ElementType | null }> = [];
        const discardFlights: CardFlightSpec[] = [];
        const relicSnaps: Array<{
          fromKey: string;
          toKey: string;
          owner: PlayerId;
          cardId: string;
        }> = [];
        const ashDur = flightDur(290, 155);

        const processFallen = (fev: GameEvent) => {
          if (fev.type === 'RELIC_SENT_TO_FALLEN') {
            const relicInstId = String(fev.details?.instanceId ?? '');
            const snap = findRelicSnapForInstance(prevState, relicInstId);
            if (snap) {
              handledStrategyInstanceIds.add(relicInstId);
              relicSnaps.push(snap);
            }
            return;
          }
          const cause = String(fev.details?.cause ?? '');
          const instId = String(fev.details?.instanceId ?? '');
          const actor = fev.actor;
          if (actor === undefined || !instId) return;
          if (convergedInstanceIds.has(instId)) return; // Already converged in Promote/Evolve
          const found = findPrevUnitByInstance(prevState, actor, instId);
          if (!found) return;
          const lowerCause = cause.toLowerCase();
          const isNonDestruction =
            lowerCause.startsWith('sacrificed') ||
            lowerCause.startsWith('evolution material');
          const fromKey = `deploy-${actor}-${found.slot}`;
          if (isNonDestruction) {
            if (ashDur > 0) {
              discardFlights.push({
                style: 'ASH_DISCARD',
                from: { kind: 'ZONE', zoneKey: fromKey },
                to: { kind: 'ZONE', zoneKey: `fallen-${found.unit.instance.owner}` },
                faceMode: found.unit.faceUp ? 'FACE_ONLY' : 'BACK_ONLY',
                cardId: found.unit.faceUp ? found.unit.instance.cardId : undefined,
                durationMs: ashDur,
              });
            }
          } else {
            const card = activeUniverse.getCardById(found.unit.instance.cardId);
            destroyed.push({ zoneKey: fromKey, element: getCardElement(card) });
          }
        };

        processFallen(ev);
        for (let j = i + 1; j < newEvents.length; j++) {
          const nextEv = newEvents[j];
          if (
            nextEv.type === 'UNIT_TO_FALLEN' ||
            nextEv.type === 'RELIC_SENT_TO_FALLEN'
          ) {
            processFallen(nextEv);
            consumed.add(j);
          } else {
            break;
          }
        }

        if (
          destroyed.length > 0 ||
          discardFlights.length > 0 ||
          relicSnaps.length > 0
        ) {
          beats.push({
            kind: 'DESTROY_UNITS',
            destroyed,
            discardFlights,
            relicSnaps,
            durationMs:
              destroyed.length > 0
                ? dur(360, 190, 140, 90)
                : dur(280, 150, 90, 50),
          });
        }
        break;
      }

      case 'RELIC_SENT_TO_FALLEN': {
        const relicInstId = String(ev.details?.instanceId ?? '');
        const snap = findRelicSnapForInstance(prevState, relicInstId);
        if (snap) {
          handledStrategyInstanceIds.add(relicInstId);
          beats.push({
            kind: 'DESTROY_UNITS',
            destroyed: [],
            discardFlights: [],
            relicSnaps: [snap],
            durationMs: dur(280, 150, 90, 50),
          });
        }
        break;
      }

      case 'EFFECT_TRIGGERED': {
        if (ev.message.includes("'s On Fallen triggered")) {
          const card = resolveCardForTriggerMessage(
            ev.message,
            activeUniverse,
            "'s On Fallen",
          );
          if (card) {
            beats.push({
              kind: 'SPOTLIGHT',
              spotlight: {
                cardId: card.id,
                cardName: card.name,
                triggerBadge: 'ON EXIT',
                triggerTone: 'exit',
                statusTag: 'Triggered',
                summary: activeUniverse.formatCardText(card),
              },
              sfx: 'specialReveal',
              durationMs: dur(900, 400, 450, 260),
              skippable: true,
            });
          }
        } else if (ev.message.includes("'s Ongoing effect triggered")) {
          const card = resolveCardForTriggerMessage(
            ev.message,
            activeUniverse,
            "'s Ongoing",
          );
          if (card) {
            beats.push({
              kind: 'SPOTLIGHT',
              spotlight: {
                cardId: card.id,
                cardName: card.name,
                triggerBadge: 'ONGOING',
                triggerTone: 'active',
                statusTag: 'Triggered',
                summary: activeUniverse.formatCardText(card),
              },
              sfx: 'specialReveal',
              durationMs: dur(900, 400, 450, 260),
              skippable: true,
            });
          }
        }
        break;
      }

      case 'EFFECT_DAMAGE':
      case 'PAY_HP_COST':
      case 'COMBAT_DAMAGE': {
        const popups: PendingDamagePopup[] = [];
        const shakeKeys: string[] = [];
        let playHitSfx = false;

        const collectDmg = (dev: GameEvent) => {
          if (dev.actor === undefined) return;
          const amount = Number(dev.details?.amount ?? 0);
          if (amount <= 0) return;
          const kind: PendingDamagePopup['kind'] =
            dev.type === 'COMBAT_DAMAGE'
              ? 'COMBAT'
              : dev.type === 'PAY_HP_COST'
                ? 'COST'
                : 'EFFECT';
          popups.push({ playerId: dev.actor, amount, kind });
          if (dev.type === 'EFFECT_DAMAGE') {
            playHitSfx = true;
            shakeKeys.push(`commander-hp-${dev.actor}`);
          }
        };

        collectDmg(ev);
        for (let j = i + 1; j < newEvents.length; j++) {
          const nextEv = newEvents[j];
          if (
            nextEv.type === 'EFFECT_DAMAGE' ||
            nextEv.type === 'PAY_HP_COST' ||
            nextEv.type === 'COMBAT_DAMAGE'
          ) {
            collectDmg(nextEv);
            consumed.add(j);
          } else {
            break;
          }
        }

        if (popups.length > 0) {
          beats.push({
            kind: 'HP_CHANGE',
            popups,
            shakeKeys,
            playHitSfx,
            durationMs: dur(240, 130, 100, 70),
          });
        }
        break;
      }

      default:
        break;
    }
  }

  // Spent Instant Spells / Traps leaving Strategy Zone for Discard Zone -> ash card flight
  const spentStrategyFlights: CardFlightSpec[] = [];
  const spentDur = flightDur(260, 140);
  if (spentDur > 0) {
    for (const p of [0, 1] as const) {
      const nextFallenIds = new Set(
        nextState.players[p].fallenZone.map((f) => f.instanceId),
      );
      for (const s of [0, 1, 2] as const) {
        const pst = prevState.players[p].strategyZones[s];
        const nst = nextState.players[p].strategyZones[s];
        if (
          pst &&
          !nst &&
          !handledStrategyInstanceIds.has(pst.instance.instanceId) &&
          nextFallenIds.has(pst.instance.instanceId)
        ) {
          spentStrategyFlights.push({
            style: 'ASH_DISCARD',
            from: { kind: 'ZONE', zoneKey: `strat-${p}-${s}` },
            to: { kind: 'ZONE', zoneKey: `fallen-${pst.instance.owner}` },
            faceMode: pst.faceUp ? 'FACE_ONLY' : 'BACK_ONLY',
            cardId: pst.faceUp ? pst.instance.cardId : undefined,
            durationMs: spentDur,
          });
        }
      }
    }
    // Also catch an Instant Spell activated & resolved in the same dispatch (Hand -> Strategy -> Discard)
    const instantActivatedEv = newEvents.find((e) => e.type === 'SPELL_ACTIVATED');
    if (
      instantActivatedEv &&
      instantActivatedEv.actor !== undefined &&
      instantActivatedEv.details?.strategySlot !== undefined
    ) {
      const p = instantActivatedEv.actor;
      const s = instantActivatedEv.details.strategySlot as ZoneSlotIndex;
      const cardId = String(instantActivatedEv.details.cardId ?? '');
      if (nextState.players[p].strategyZones[s] === null && !nextState.clash) {
        spentStrategyFlights.push({
          style: 'ASH_DISCARD',
          from: { kind: 'ZONE', zoneKey: `strat-${p}-${s}` },
          to: { kind: 'ZONE', zoneKey: `fallen-${p}` },
          faceMode: 'FACE_ONLY',
          cardId,
          durationMs: spentDur,
        });
      }
    }
  }
  if (spentStrategyFlights.length > 0) {
    beats.push({
      kind: 'CARD_FLIGHT',
      flights: spentStrategyFlights,
      durationMs: spentDur,
    });
  }

  // Lethal Finisher beat at the end of the sequence
  if (prevState.winner === null && nextState.winner !== null) {
    const playerWon = isVsAi
      ? nextState.winner === humanPlayerId
      : nextState.winner !== 'DRAW';
    beats.push({
      kind: 'LETHAL_FINISH',
      playerWon,
      isHpZero: nextState.winReason === 'HP_ZERO',
      durationMs: nextState.winReason === 'HP_ZERO' ? dur(360, 220, 180, 120) : 140,
    });
  }

  // Hold HP bar visually at prevState HP if a damage beat is preceded by an earlier visual beat
  const firstDamageBeatIdx = beats.findIndex(
    (b) => b.kind === 'COMBAT_IMPACT' || b.kind === 'HP_CHANGE',
  );
  let holdHpOverrides: Partial<Record<PlayerId, number>> | null = null;
  if (firstDamageBeatIdx > 0) {
    const overrides: Partial<Record<PlayerId, number>> = {};
    if (prevState.players[0].hp !== nextState.players[0].hp) {
      overrides[0] = prevState.players[0].hp;
    }
    if (prevState.players[1].hp !== nextState.players[1].hp) {
      overrides[1] = prevState.players[1].hp;
    }
    if (Object.keys(overrides).length > 0) {
      holdHpOverrides = overrides;
    }
  }

  // Blind Discard Reveal modal (deferred until playback queue finishes draining)
  const blindDiscardEvents = newEvents.filter(
    (ev) => ev.type === 'CARD_DISCARDED' && ev.details?.blindReveal === true,
  );
  const blindDiscardReveal =
    blindDiscardEvents.length > 0
      ? {
          targetPlayerName:
            nextState.players[
              Number(blindDiscardEvents[0].details?.targetPlayerId ?? 0) as PlayerId
            ].name,
          cards: blindDiscardEvents.map((ev) => ({
            cardId: String(ev.details?.cardId ?? ''),
            cardName: String(ev.details?.cardName ?? ''),
          })),
        }
      : null;

  return {
    beats,
    initialGhosts,
    holdHpOverrides,
    blindDiscardReveal,
  };
}

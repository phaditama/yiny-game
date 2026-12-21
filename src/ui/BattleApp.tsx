import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chooseBotAction, describeBotAction } from '../ai';
import {
  STARTER_DECKS,
  getEffectById,
  getStarterDeckById,
  isUnitCard,
  requireCardById,
  type AffinityIndex,
  type StarterDeckDefinition,
} from '../data';
import {
  loadCustomDecks,
  validateCustomDeck,
  type CustomDeck,
  type DeckSelectionRef,
} from '../decks';
import {
  EngineError,
  canEnterCombat,
  canSwitchStance,
  createGame,
  dispatch,
  getEffectiveStats,
  getSpellTargetSpec,
  previewCombat,
  type DeckListInput,
  type ElementalOutcome,
  type GameAction,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '../engine';
import { playSfx, triggerHaptic } from './audio/sfx';
import { AffinityCycleWheel } from './components/AffinityCycleWheel';
import { AmbientFxLayer } from './components/AmbientFxLayer';
import {
  CardFlightLayer,
  type ActiveCardFlight,
  type CardFlightSpec,
} from './components/CardFlightLayer';
import { LevelCrest } from './components/CardIcons';
import {
  CardInspectorDrawer,
  buildContextualCardActions,
} from './components/CardInspectorDrawer';
import { CardStackSlot } from './components/CardStackSlot';
import { CardTile, type CardFlipMode } from './components/CardTile';
import { ClashModal } from './components/ClashModal';
import {
  CombatArrowOverlay,
  type CombatArrowTarget,
} from './components/CombatArrowOverlay';
import { CombatPreviewModal } from './components/CombatPreviewModal';
import {
  CommanderHud,
  type DamagePopupItem,
} from './components/CommanderHud';
import { EffectSpotlightBanner } from './components/EffectSpotlightBanner';
import {
  CodexRulesView,
  HubShell,
  type HubNavId,
} from './components/HubShell';
import {
  MatchSetupModal,
  type MatchConfig,
} from './components/MatchSetupModal';
import { MultiverseHubModal } from './components/MultiverseHubModal';
import { MuteToggleButton } from './components/MuteToggleButton';
import { PersistentCardInspector } from './components/PersistentCardInspector';
import { PhaseBar } from './components/PhaseBar';
import { EvolutionModal, PromptModal } from './components/PromptModal';
import { RelicTetherOverlay } from './components/RelicTetherOverlay';
import { SpeedToggleButton } from './components/SpeedToggleButton';
import {
  VfxOverlay,
  type BoardDamagePillItem,
  type VfxItem,
} from './components/VfxOverlay';
import { BattleLogDrawer, ZoneBrowserModal } from './components/ZoneBrowserModal';
import { useUniverse } from './context/UniverseContext';
import { DeckEditorApp } from './deck-editor/DeckEditorApp';
import {
  buildOpeningDealPlan,
  buildPresentationPlan,
  getAiLeadInDelayMs,
  getBattleSpeed,
  prefersReducedMotion,
  subscribeBattleSpeed,
  type BattleSpeed,
  type EffectSpotlightData,
  type PresentationBeat,
  type PresentationPlan,
  type VfxSpec,
  type VisualGhostUnit,
} from './presentation/playbackQueue';
import {
  findRelicTetherForStrategy,
  findRelicTethersForUnit,
  getActiveUnitEffectTargets,
  getEmptyDeploymentSlots,
  getEmptyStrategySlots,
  getOccupiedDeploymentSlots,
  opponentId,
} from './helpers';
import type {
  ActiveRelicTether,
  InspectedLocation,
  PendingAttackConfirmation,
  TargetingMode,
  ZoneBrowserState,
} from './types';

const DEFAULT_CONFIG: MatchConfig = {
  mode: 'VS_AI',
  player1Deck: { kind: 'STARTER', id: STARTER_DECKS[0].id },
  player2Deck: {
    kind: 'STARTER',
    id: (STARTER_DECKS[1] ?? STARTER_DECKS[0]).id,
  },
  turnOrder: 'FIRST',
};

function resolveDeckSelection(
  ref: DeckSelectionRef,
  savedDecks: CustomDeck[],
): {
  deckArg: StarterDeckDefinition['id'] | DeckListInput;
  label: string;
} {
  if (ref.kind === 'CUSTOM') {
    const found = savedDecks.find((d) => d.id === ref.id);
    if (found) {
      return {
        deckArg: {
          reserveCardIds: [...found.reserveCardIds],
          evolutionCardIds: [...found.evolutionCardIds],
        },
        label: found.name,
      };
    }
  }
  const starterId = ref.kind === 'STARTER' ? ref.id : STARTER_DECKS[0].id;
  return {
    deckArg: starterId,
    label: getStarterDeckById(starterId).name,
  };
}

function buildMatch(
  config: MatchConfig,
  savedDecks: CustomDeck[],
): {
  state: GameState;
  humanPlayerId: PlayerId;
} {
  let humanPlayerId: PlayerId = 0;
  if (config.mode === 'VS_AI') {
    if (config.turnOrder === 'SECOND') {
      humanPlayerId = 1;
    } else if (config.turnOrder === 'RANDOM') {
      humanPlayerId = Math.random() < 0.5 ? 0 : 1;
    }
  }

  const p1Resolved = resolveDeckSelection(config.player1Deck, savedDecks);
  const p2Resolved = resolveDeckSelection(config.player2Deck, savedDecks);

  const p0IsHuman = humanPlayerId === 0;
  const slot0 = p0IsHuman ? p1Resolved : p2Resolved;
  const slot1 = p0IsHuman ? p2Resolved : p1Resolved;

  const player0Name =
    config.mode === 'VS_AI'
      ? p0IsHuman
        ? `You (${slot0.label})`
        : `AI (${slot0.label})`
      : slot0.label;

  const player1Name =
    config.mode === 'VS_AI'
      ? p0IsHuman
        ? `AI (${slot1.label})`
        : `You (${slot1.label})`
      : slot1.label;

  const state = createGame({
    player0Name,
    player1Name,
    player0Deck: slot0.deckArg,
    player1Deck: slot1.deckArg,
    seed: Date.now() & 0x7fffffff,
    shuffle: true,
  });

  return { state, humanPlayerId };
}

function resolveClashLinkZoneKey(
  state: GameState,
  controller: PlayerId,
  instanceId: string,
): string | null {
  const player = state.players[controller];
  for (const slot of [0, 1, 2] as const) {
    if (player.strategyZones[slot]?.instance.instanceId === instanceId) {
      return `strat-${controller}-${slot}`;
    }
  }
  if (state.divineIntervention?.instance.instanceId === instanceId) {
    return 'field';
  }
  return null;
}

export function BattleApp() {
  const { activeUniverse } = useUniverse();
  const [screen, setScreen] = useState<'HUB' | 'BATTLE'>('HUB');
  const [activeHubNav, setActiveHubNav] = useState<HubNavId>('PLAY');
  const [savedDecks, setSavedDecks] = useState<CustomDeck[]>(() =>
    loadCustomDecks(),
  );
  const [config, setConfig] = useState<MatchConfig>(DEFAULT_CONFIG);
  const [setupOpen, setSetupOpen] = useState<boolean>(false);
  const [hubOpen, setHubOpen] = useState<boolean>(false);
  const [pauseMenuOpen, setPauseMenuOpen] = useState<boolean>(false);
  const [codexModalOpen, setCodexModalOpen] = useState<boolean>(false);
  const [hasStartedMatch, setHasStartedMatch] = useState<boolean>(false);

  const initialMatch = useMemo(() => buildMatch(DEFAULT_CONFIG, []), []);
  const [state, setState] = useState<GameState>(initialMatch.state);
  const [humanPlayerId, setHumanPlayerId] = useState<PlayerId>(
    initialMatch.humanPlayerId,
  );
  const [viewingPlayer, setViewingPlayer] = useState<PlayerId>(
    initialMatch.humanPlayerId,
  );
  const [autoFollowActive, setAutoFollowActive] = useState<boolean>(true);
  const [swapBanner, setSwapBanner] = useState<string | null>(null);
  const [aiToast, setAiToast] = useState<string | null>(null);
  const [effectSpotlight, setEffectSpotlight] =
    useState<EffectSpotlightData | null>(null);
  const [blindDiscardReveal, setBlindDiscardReveal] = useState<{
    targetPlayerName: string;
    cards: Array<{ cardId: string; cardName: string }>;
  } | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [battleSpeed, setBattleSpeedState] = useState<BattleSpeed>(() =>
    getBattleSpeed(),
  );

  // Hover preview + Locked selection + Full Inspector Drawer
  const [hoveredCard, setHoveredCard] = useState<InspectedLocation | null>(null);
  const [inspected, setInspected] = useState<InspectedLocation | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [isCompactHeight, setIsCompactHeight] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight <= 480 : false,
  );
  const [matWidth, setMatWidth] = useState<number | null>(null);
  const [targeting, setTargeting] = useState<TargetingMode>(null);
  const [pendingAttack, setPendingAttack] =
    useState<PendingAttackConfirmation | null>(null);
  const [zoneBrowser, setZoneBrowser] = useState<ZoneBrowserState | null>(null);
  const [logOpen, setLogOpen] = useState<boolean>(false);

  // Kinetic Visual Feedback & Sequenced Event Presentation States
  const [phaseSliceBanner, setPhaseSliceBanner] = useState<{
    id: number;
    title: string;
    subtitle: string;
    tone: 'turn-you' | 'turn-enemy' | 'combat';
  } | null>(null);
  const [transientArrow, setTransientArrow] =
    useState<CombatArrowTarget | null>(null);
  const [flipState, setFlipState] = useState<{
    zoneKey: string;
    mode: CardFlipMode;
  } | null>(null);
  const [hitShakeKey, setHitShakeKey] = useState<string | null>(null);
  const [damagePopups, setDamagePopups] = useState<
    Record<PlayerId, DamagePopupItem[]>
  >({ 0: [], 1: [] });
  const [boardDamagePills, setBoardDamagePills] = useState<BoardDamagePillItem[]>(
    [],
  );
  const [resolvingClashPulse, setResolvingClashPulse] = useState<
    Record<string, number>
  >({});
  const [vfxItems, setVfxItems] = useState<VfxItem[]>([]);
  const [activeFlights, setActiveFlights] = useState<ActiveCardFlight[]>([]);
  const [hiddenFlightZones, setHiddenFlightZones] = useState<string[]>([]);
  const [hiddenFlightHandIds, setHiddenFlightHandIds] = useState<string[]>([]);
  const [landingZoneKeys, setLandingZoneKeys] = useState<string[]>([]);
  const [reserveShuffleTick, setReserveShuffleTick] = useState<
    Record<PlayerId, number>
  >({ 0: 0, 1: 0 });
  const [lungeState, setLungeState] = useState<{
    zoneKey: string;
    dir: 'up' | 'down';
  } | null>(null);
  const [lethalShaking, setLethalShaking] = useState<boolean>(false);
  const [ghostUnits, setGhostUnits] = useState<Record<string, VisualGhostUnit>>(
    {},
  );
  const [visualHpOverrides, setVisualHpOverrides] = useState<Partial<
    Record<PlayerId, number>
  > | null>(null);
  const [playbackQueueBusy, setPlaybackQueueBusy] = useState<boolean>(false);

  const popupIdRef = useRef<number>(1);
  const boardPillIdRef = useRef<number>(1);
  const sliceIdRef = useRef<number>(1);
  const vfxIdRef = useRef<number>(1);
  const flightIdRef = useRef<number>(1);
  const spotlightIdRef = useRef<number>(1);
  const aiToastTimerRef = useRef<number | null>(null);
  const aiToastActiveRef = useRef<boolean>(false);
  const transientTimersRef = useRef<Set<number>>(new Set());
  const playbackRef = useRef<{
    beats: PresentationBeat[];
    index: number;
    timerId: number | null;
    deferredBlindDiscard: PresentationPlan['blindDiscardReveal'];
    generation: number;
  }>({
    beats: [],
    index: 0,
    timerId: null,
    deferredBlindDiscard: null,
    generation: 0,
  });

  const shellRef = useRef<HTMLDivElement | null>(null);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const actionLogScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeBattleSpeed(setBattleSpeedState), []);

  // Height-driven Nexus Mat sizing so all 4 equal aspect-[4/5] rows + Midline PhaseBar fit strictly with 0px overflow
  useEffect(() => {
    const computeLayout = () => {
      const vh = window.innerHeight || 720;
      const compact = vh <= 480;
      setIsCompactHeight((prev) => (prev === compact ? prev : compact));

      const stage = boardStageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const stagePadY = compact ? 4 : 8;
      const availH = Math.max(160, rect.height - stagePadY);
      const availW = Math.max(200, rect.width - 8);

      // Vertical overhead inside .playmat-surface: border + pad + 2 row gaps + midline PhaseBar + margins
      const overheadH = compact ? 54 : 78;
      const colGaps = compact ? 16 : 24;
      const matPadX = compact ? 10 : 14;
      const wheelFlank = compact ? 52 : 68;

      // Softly cap max slot height (168px -> 134x167.5px at 1080p) so board & hand stay well-proportioned
      const slotH = Math.max(38, Math.min(168, Math.floor((availH - overheadH) / 4)));
      const slotW = Math.floor(slotH * 0.8);
      const idealMatW = slotW * 5 + colGaps + matPadX;

      // Reserve balanced flank space so centered mat leaves room on the left for AffinityCycleWheel
      const maxMatW = Math.max(180, availW - wheelFlank * 2);
      const finalW = Math.max(180, Math.min(maxMatW, idealMatW));
      setMatWidth((prev) => (prev === finalW ? prev : finalW));
    };

    computeLayout();
    const rafId = requestAnimationFrame(computeLayout);
    window.addEventListener('resize', computeLayout);
    window.addEventListener('orientationchange', computeLayout);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && boardStageRef.current) {
      observer = new ResizeObserver(() => computeLayout());
      observer.observe(boardStageRef.current);
    }
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', computeLayout);
      window.removeEventListener('orientationchange', computeLayout);
      observer?.disconnect();
    };
  }, [screen]);

  // Auto-scroll the compact Left Column Action / Effect Log to the latest event
  useEffect(() => {
    const el = actionLogScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.log.length, screen]);

  const isVsAi = config.mode === 'VS_AI';
  const aiPlayerId: PlayerId = opponentId(humanPlayerId);

  // In Solo vs. AI mode, always keep the human player's hand at the bottom!
  const bottomPlayerId: PlayerId = isVsAi ? humanPlayerId : viewingPlayer;
  const topPlayerId: PlayerId = opponentId(bottomPlayerId);
  const bottomPlayer = state.players[bottomPlayerId];
  const topPlayer = state.players[topPlayerId];

  // Determine which Commander currently holds control (prompt responder takes priority)
  const controllingPlayer: PlayerId =
    state.pendingPrompt?.playerId ?? state.activePlayer;

  const isAiControlling =
    screen === 'BATTLE' &&
    isVsAi &&
    !setupOpen &&
    !pauseMenuOpen &&
    !codexModalOpen &&
    state.winner === null &&
    controllingPlayer === aiPlayerId;

  // Subtle Desktop / Steam Keyboard QoL (Esc to close overlays/cancel targeting; Space/Enter safe phase advance)
  useEffect(() => {
    if (screen !== 'BATTLE') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Escape') {
        if (pauseMenuOpen) {
          e.preventDefault();
          setPauseMenuOpen(false);
          return;
        }
        if (codexModalOpen) {
          e.preventDefault();
          setCodexModalOpen(false);
          return;
        }
        if (setupOpen) {
          e.preventDefault();
          setSetupOpen(false);
          return;
        }
        if (hubOpen) {
          e.preventDefault();
          setHubOpen(false);
          return;
        }
        if (zoneBrowser) {
          e.preventDefault();
          setZoneBrowser(null);
          return;
        }
        if (logOpen) {
          e.preventDefault();
          setLogOpen(false);
          return;
        }
        if (drawerOpen) {
          e.preventDefault();
          setDrawerOpen(false);
          return;
        }
        if (pendingAttack) {
          e.preventDefault();
          setPendingAttack(null);
          return;
        }
        if (targeting) {
          e.preventDefault();
          setTargeting(null);
          return;
        }
        return;
      }

      if (e.key === ' ' || e.key === 'Enter') {
        // Never hijack focused buttons/links so normal keyboard activation still works
        if (tag === 'BUTTON' || tag === 'A' || target?.getAttribute('role') === 'button') {
          return;
        }

        const hasBlockingModal =
          pauseMenuOpen ||
          codexModalOpen ||
          setupOpen ||
          hubOpen ||
          drawerOpen ||
          zoneBrowser !== null ||
          logOpen ||
          pendingAttack !== null ||
          blindDiscardReveal !== null ||
          targeting !== null ||
          state.pendingPrompt !== null ||
          state.clash !== null ||
          state.winner !== null;

        if (
          hasBlockingModal ||
          isAiControlling ||
          playbackQueueBusy ||
          (isVsAi && state.activePlayer === aiPlayerId)
        ) {
          return;
        }

        if (state.phase === 'ACTION' || state.phase === 'COMBAT' || state.phase === 'END') {
          e.preventDefault();
          if (state.phase === 'ACTION' && canEnterCombat(state, state.activePlayer)) {
            runAction({ type: 'ENTER_COMBAT', playerId: state.activePlayer });
          } else {
            runAction({ type: 'END_TURN', playerId: state.activePlayer });
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    screen,
    pauseMenuOpen,
    codexModalOpen,
    setupOpen,
    hubOpen,
    zoneBrowser,
    logOpen,
    drawerOpen,
    pendingAttack,
    targeting,
    blindDiscardReveal,
    isAiControlling,
    playbackQueueBusy,
    isVsAi,
    aiPlayerId,
    state,
  ]);

  const clearSelection = () => {
    setInspected(null);
    setDrawerOpen(false);
  };

  const showToast = (msg: string) => {
    setErrorToast(msg);
    window.setTimeout(() => {
      setErrorToast((curr) => (curr === msg ? null : curr));
    }, 3000);
  };

  const showSwapNotice = (playerId: PlayerId, reason: string) => {
    const label = `${state.players[playerId].name} — ${reason}`;
    setSwapBanner(label);
    window.setTimeout(() => {
      setSwapBanner((curr) => (curr === label ? null : curr));
    }, 2400);
  };

  const clearAiToastTimer = () => {
    if (aiToastTimerRef.current !== null) {
      window.clearTimeout(aiToastTimerRef.current);
      aiToastTimerRef.current = null;
    }
  };

  const scheduleAiToastClear = (delayMs: number) => {
    clearAiToastTimer();
    aiToastTimerRef.current = window.setTimeout(() => {
      aiToastActiveRef.current = false;
      setAiToast(null);
      aiToastTimerRef.current = null;
    }, delayMs);
  };

  const showAiActionBanner = (msg: string, holdUntilQueueDone: boolean) => {
    clearAiToastTimer();
    aiToastActiveRef.current = true;
    setAiToast(msg);
    if (!holdUntilQueueDone) {
      scheduleAiToastClear(battleSpeed === 'FAST' ? 1100 : 1800);
    }
  };

  const scheduleTransient = (fn: () => void, delayMs: number): number => {
    const tid = window.setTimeout(() => {
      transientTimersRef.current.delete(tid);
      fn();
    }, delayMs);
    transientTimersRef.current.add(tid);
    return tid;
  };

  const clearAllTransientTimers = useCallback(() => {
    transientTimersRef.current.forEach((tid) => window.clearTimeout(tid));
    transientTimersRef.current.clear();
  }, []);

  const triggerPhaseSlice = (
    title: string,
    subtitle: string,
    tone: 'turn-you' | 'turn-enemy' | 'combat',
    durationMs = 700,
  ) => {
    const id = ++sliceIdRef.current;
    setPhaseSliceBanner({ id, title, subtitle, tone });
    scheduleTransient(() => {
      setPhaseSliceBanner((curr) => (curr?.id === id ? null : curr));
    }, durationMs);
  };

  const spawnDamagePopup = (
    playerId: PlayerId,
    amount: number,
    kind: 'COMBAT' | 'EFFECT' | 'COST',
  ) => {
    if (amount <= 0) return;
    const id = ++popupIdRef.current;
    setDamagePopups((prev) => ({
      ...prev,
      [playerId]: [...prev[playerId], { id, amount, kind }],
    }));
    scheduleTransient(() => {
      setDamagePopups((prev) => ({
        ...prev,
        [playerId]: prev[playerId].filter((p) => p.id !== id),
      }));
    }, 960);
  };

  const spawnBoardDamagePill = (targetKey: string, text: string) => {
    const id = ++boardPillIdRef.current;
    setBoardDamagePills((prev) => [...prev, { id, targetKey, text }]);
    scheduleTransient(() => {
      setBoardDamagePills((prev) => prev.filter((p) => p.id !== id));
    }, 960);
  };

  const triggerHitShake = (zoneKey: string) => {
    setHitShakeKey(zoneKey);
    scheduleTransient(() => {
      setHitShakeKey((curr) => (curr === zoneKey ? null : curr));
    }, 300);
  };

  const spawnVfx = (item: VfxSpec, durationMs = 360) => {
    const id = ++vfxIdRef.current;
    const entry = { ...item, id } as VfxItem;
    setVfxItems((prev) => [...prev, entry]);
    scheduleTransient(() => {
      setVfxItems((prev) => prev.filter((v) => v.id !== id));
    }, durationMs);
  };

  const spawnFlights = (specs: CardFlightSpec[]) => {
    if (specs.length === 0) return;
    const entries: ActiveCardFlight[] = specs.map((spec) => ({
      ...spec,
      id: ++flightIdRef.current,
    }));
    setActiveFlights((prev) => [...prev, ...entries]);
    for (const entry of entries) {
      const ttl = (entry.delayMs ?? 0) + entry.durationMs + 40;
      scheduleTransient(() => {
        setActiveFlights((prev) => prev.filter((f) => f.id !== entry.id));
      }, ttl);
    }
  };

  const triggerLandingSettle = (zoneKeys: string[]) => {
    if (zoneKeys.length === 0) return;
    setLandingZoneKeys((prev) => [...new Set([...prev, ...zoneKeys])]);
    scheduleTransient(() => {
      setLandingZoneKeys((prev) => prev.filter((k) => !zoneKeys.includes(k)));
    }, 190);
  };

  const resetPlaybackQueue = useCallback(() => {
    const pb = playbackRef.current;
    pb.generation += 1;
    if (pb.timerId !== null) {
      window.clearTimeout(pb.timerId);
      pb.timerId = null;
    }
    pb.beats = [];
    pb.index = 0;
    pb.deferredBlindDiscard = null;
    setEffectSpotlight(null);
    setGhostUnits({});
    setVisualHpOverrides(null);
    setResolvingClashPulse({});
    setHiddenFlightZones([]);
    setHiddenFlightHandIds([]);
    setPlaybackQueueBusy(false);
  }, []);

  // Clean up all playback, flight, VFX, and toast timers on unmount
  useEffect(() => {
    return () => {
      const pb = playbackRef.current;
      if (pb.timerId !== null) window.clearTimeout(pb.timerId);
      if (aiToastTimerRef.current !== null) {
        window.clearTimeout(aiToastTimerRef.current);
      }
      clearAllTransientTimers();
    };
  }, [clearAllTransientTimers]);

  const stepPlayback = (idx: number, gen: number) => {
    const pb = playbackRef.current;
    if (pb.generation !== gen) return;

    if (idx >= pb.beats.length) {
      pb.timerId = null;
      pb.beats = [];
      pb.index = 0;
      const deferred = pb.deferredBlindDiscard;
      pb.deferredBlindDiscard = null;
      setEffectSpotlight(null);
      setGhostUnits({});
      setVisualHpOverrides(null);
      setResolvingClashPulse({});
      setHiddenFlightZones([]);
      setHiddenFlightHandIds([]);
      setPlaybackQueueBusy(false);
      if (deferred) {
        setBlindDiscardReveal(deferred);
      }
      if (aiToastActiveRef.current) {
        scheduleAiToastClear(battleSpeed === 'FAST' ? 900 : 1400);
      }
      return;
    }

    pb.index = idx;
    const beat = pb.beats[idx];

    if (beat.kind !== 'SPOTLIGHT') {
      setEffectSpotlight(null);
    }
    if (beat.kind !== 'CLASH_UNWIND_STEP') {
      setResolvingClashPulse({});
    }
    if (beat.kind !== 'CARD_FLIGHT') {
      setHiddenFlightZones([]);
      setHiddenFlightHandIds([]);
    }

    switch (beat.kind) {
      case 'PHASE_SLICE': {
        playSfx('phaseShift');
        triggerPhaseSlice(beat.title, beat.subtitle, beat.tone, beat.durationMs);
        break;
      }

      case 'ACTION_CUE': {
        if (beat.sfx) {
          playSfx(
            beat.sfx,
            beat.sfxElement !== undefined ? { element: beat.sfxElement } : undefined,
          );
        }
        if (beat.haptic) triggerHaptic(beat.haptic);
        if (beat.vfx) {
          for (const v of beat.vfx) {
            spawnVfx(v.spec, v.durationMs);
          }
        }
        break;
      }

      case 'CARD_FLIGHT': {
        if (beat.sfx) playSfx(beat.sfx);
        if (beat.haptic) triggerHaptic(beat.haptic);
        if (beat.vfx) {
          for (const v of beat.vfx) {
            spawnVfx(v.spec, v.durationMs);
          }
        }
        if (beat.removeGhosts && beat.removeGhosts.length > 0) {
          const toRm = new Set(beat.removeGhosts);
          setGhostUnits((prev) => {
            const next = { ...prev };
            for (const k of toRm) delete next[k];
            return next;
          });
        }
        setHiddenFlightZones(beat.hideZoneKeys ?? []);
        setHiddenFlightHandIds(beat.hideHandIds ?? []);
        spawnFlights(beat.flights);

        if (beat.landZoneKeys && beat.landZoneKeys.length > 0) {
          const landKeys = beat.landZoneKeys;
          scheduleTransient(() => {
            setHiddenFlightZones((prev) =>
              prev.filter((k) => !landKeys.includes(k)),
            );
            triggerLandingSettle(landKeys);
          }, Math.max(0, beat.durationMs - 15));
        }
        break;
      }

      case 'SHUFFLE_STACK': {
        setReserveShuffleTick((prev) => {
          const next = { ...prev };
          for (const pId of beat.playerIds) {
            next[pId] = (next[pId] ?? 0) + 1;
          }
          return next;
        });
        break;
      }

      case 'ATTACK_DECLARE': {
        setLungeState({ zoneKey: beat.lungeZoneKey, dir: beat.lungeDir });
        scheduleTransient(() => {
          setLungeState((curr) =>
            curr?.zoneKey === beat.lungeZoneKey ? null : curr,
          );
        }, 250);
        playSfx('attackSlash', { element: beat.element });
        const arrowObj = beat.arrow;
        setTransientArrow(arrowObj);
        scheduleTransient(() => {
          setTransientArrow((curr) => (curr === arrowObj ? null : curr));
        }, 440);
        break;
      }

      case 'FLIP_UNIT': {
        if (beat.sfx) playSfx(beat.sfx);
        if (beat.mode === 'COMBAT_REVEAL') {
          setGhostUnits((prev) => {
            const existing = prev[beat.zoneKey];
            if (!existing) return prev;
            const next = { ...prev };
            if (beat.survived) {
              delete next[beat.zoneKey];
            } else {
              next[beat.zoneKey] = {
                ...existing,
                unit: { ...existing.unit, faceUp: true },
                overrideLive: false,
              };
            }
            return next;
          });
        }
        setFlipState({ zoneKey: beat.zoneKey, mode: beat.mode });
        scheduleTransient(() => {
          setFlipState((curr) => (curr?.zoneKey === beat.zoneKey ? null : curr));
        }, beat.mode === 'FORCE_CONCEAL' ? 420 : 460);
        break;
      }

      case 'SPOTLIGHT': {
        if (beat.sfx) playSfx(beat.sfx);
        if (beat.haptic) triggerHaptic(beat.haptic);
        if (beat.vfx) {
          for (const v of beat.vfx) {
            spawnVfx(v.spec, v.durationMs);
          }
        }
        if (beat.flights && beat.flights.length > 0) {
          spawnFlights(beat.flights);
        }
        const id = ++spotlightIdRef.current;
        setEffectSpotlight({ id, ...beat.spotlight });
        break;
      }

      case 'COMBAT_IMPACT': {
        setVisualHpOverrides(null);

        if (beat.outcome === 'BREAK') {
          playSfx('breakImpact');
          spawnVfx({ kind: 'BREAK_RING', targetKey: beat.targetKey }, 370);
          if (
            beat.hasPiercing &&
            beat.defenderDamage > 0 &&
            beat.targetKey.startsWith('deploy-')
          ) {
            spawnVfx(
              {
                kind: 'PIERCE_STREAK',
                fromKey: beat.targetKey,
                toKey: `commander-hp-${beat.defenderPlayer}`,
              },
              340,
            );
          }
        } else if (beat.outcome === 'FORTIFY') {
          playSfx('fortifyRing');
          spawnVfx({ kind: 'FORTIFY_SHIELD', targetKey: beat.targetKey }, 380);
        } else if (beat.outcome === 'OPEN_FLANK') {
          playSfx('openFlankCrack');
          spawnVfx({ kind: 'OPEN_FLANK_CRACK', targetKey: beat.targetKey }, 360);
        }

        if (beat.wasBlocked) {
          playSfx('attackBlocked');
          spawnVfx({ kind: 'BLOCKED_SPARK', targetKey: beat.targetKey }, 280);
        } else {
          triggerHitShake(beat.targetKey);
          playSfx('damageHit');
          triggerHaptic('hit');
          spawnVfx(
            {
              kind: 'SLASH',
              targetKey: beat.targetKey,
              element: beat.attackerElement,
            },
            280,
          );
          if (beat.boardDamageText) {
            spawnBoardDamagePill(beat.targetKey, beat.boardDamageText);
          }
        }

        for (const p of beat.damagePopups) {
          spawnDamagePopup(p.playerId, p.amount, p.kind);
        }
        break;
      }

      case 'DESTROY_UNITS': {
        if (beat.destroyed.length > 0) {
          const removeKeys = new Set(beat.destroyed.map((d) => d.zoneKey));
          setGhostUnits((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const k of removeKeys) {
              if (next[k]) {
                delete next[k];
                changed = true;
              }
            }
            return changed ? next : prev;
          });
          playSfx('destroyExplosion');
          triggerHaptic('explode');
          for (const d of beat.destroyed) {
            spawnVfx(
              {
                kind: 'DESTROY_EXPLOSION',
                targetKey: d.zoneKey,
                element: d.element,
              },
              360,
            );
          }
        }
        if (beat.discardFlights.length > 0) {
          spawnFlights(beat.discardFlights);
        }
        for (const snap of beat.relicSnaps) {
          scheduleTransient(() => {
            spawnVfx(
              { kind: 'RELIC_SNAP', fromKey: snap.fromKey, toKey: snap.toKey },
              300,
            );
          }, 100);
          if (!prefersReducedMotion()) {
            scheduleTransient(() => {
              spawnFlights([
                {
                  style: 'ASH_DISCARD',
                  from: { kind: 'ZONE', zoneKey: snap.toKey },
                  to: { kind: 'ZONE', zoneKey: `fallen-${snap.owner}` },
                  faceMode: 'FACE_ONLY',
                  cardId: snap.cardId,
                  durationMs: battleSpeed === 'FAST' ? 145 : 260,
                },
              ]);
            }, 220);
          }
        }
        break;
      }

      case 'HP_CHANGE': {
        setVisualHpOverrides(null);
        for (const p of beat.popups) {
          spawnDamagePopup(p.playerId, p.amount, p.kind);
        }
        if (beat.playHitSfx) {
          playSfx('damageHit');
          triggerHaptic('hit');
        }
        for (const k of beat.shakeKeys) {
          triggerHitShake(k);
        }
        break;
      }

      case 'CLASH_UNWIND_STEP': {
        setResolvingClashPulse({ [beat.zoneKey]: beat.linkNum });
        if (beat.canceledTargetKey) {
          spawnVfx(
            { kind: 'COUNTER_SHATTER', targetKey: beat.canceledTargetKey },
            400,
          );
        }
        if (beat.canceledDiscardFlight) {
          spawnFlights([beat.canceledDiscardFlight]);
        }
        break;
      }

      case 'LETHAL_FINISH': {
        if (beat.isHpZero) {
          setLethalShaking(true);
          spawnVfx({ kind: 'LETHAL_FLASH' }, 360);
          triggerHaptic('lethal');
          scheduleTransient(() => setLethalShaking(false), 270);
        }
        scheduleTransient(() => {
          playSfx(beat.playerWon ? 'victory' : 'defeat');
        }, 120);
        break;
      }
    }

    if (beat.durationMs <= 0) {
      stepPlayback(idx + 1, gen);
      return;
    }

    pb.timerId = window.setTimeout(() => {
      stepPlayback(idx + 1, gen);
    }, beat.durationMs);
  };

  const skipCurrentSpotlightBeat = () => {
    const pb = playbackRef.current;
    if (pb.beats.length === 0) {
      setEffectSpotlight(null);
      return;
    }
    if (pb.timerId !== null) {
      window.clearTimeout(pb.timerId);
      pb.timerId = null;
    }
    setEffectSpotlight(null);
    stepPlayback(pb.index + 1, pb.generation);
  };

  const applyEventsFeedback = (
    prevState: GameState,
    prevLogLen: number,
    next: GameState,
    action?: GameAction,
    aiActionSummary?: string,
  ) => {
    const newEvents = next.log.slice(prevLogLen);

    const prevClashLinks: Array<{
      zoneKey: string;
      linkNum: number;
      linkId: string;
    }> = [];
    if (prevState.clash && prevState.clash.stack.length > 0) {
      prevState.clash.stack.forEach((link, idx) => {
        const key = resolveClashLinkZoneKey(
          prevState,
          link.controller,
          link.instance.instanceId,
        );
        if (key) {
          prevClashLinks.push({ zoneKey: key, linkNum: idx + 1, linkId: link.id });
        }
      });
    }

    const plan = buildPresentationPlan({
      prevState,
      nextState: next,
      action,
      newEvents,
      activeUniverse,
      isVsAi,
      humanPlayerId,
      bottomPlayerId,
      prevClashLinks,
      speed: battleSpeed,
      reducedMotion: prefersReducedMotion(),
    });

    resetPlaybackQueue();

    const hasTimedBeats = plan.beats.some((b) => b.durationMs > 0);
    if (aiActionSummary) {
      showAiActionBanner(aiActionSummary, hasTimedBeats);
    }

    if (plan.beats.length === 0) {
      if (plan.blindDiscardReveal) {
        setBlindDiscardReveal(plan.blindDiscardReveal);
      }
      return;
    }

    const pb = playbackRef.current;
    const gen = pb.generation;
    pb.beats = plan.beats;
    pb.index = 0;
    pb.deferredBlindDiscard = plan.blindDiscardReveal;

    setGhostUnits(plan.initialGhosts);
    setVisualHpOverrides(plan.holdHpOverrides);
    setPlaybackQueueBusy(true);
    stepPlayback(0, gen);
  };

  const runAction = (action: GameAction) => {
    try {
      const prevState = state;
      const prevLogLen = state.log.length;
      const next = dispatch(state, action);
      setState(next);
      setErrorToast(null);
      setTargeting(null);
      setPendingAttack(null);
      clearSelection();

      applyEventsFeedback(prevState, prevLogLen, next, action);

      // In Hotseat Sandbox mode only, auto-swap viewpoint when control switches
      if (!isVsAi) {
        const nextController: PlayerId =
          next.pendingPrompt?.playerId ?? next.activePlayer;
        if (autoFollowActive && nextController !== viewingPlayer) {
          setViewingPlayer(nextController);
          const reason =
            next.pendingPrompt?.type === 'CLASH_RESPONSE'
              ? 'Trap Clash Response'
              : next.pendingPrompt
                ? 'Effect Choice'
                : `Turn ${next.turnNumber}`;
          showSwapNotice(nextController, reason);
        }
      }
    } catch (err) {
      if (err instanceof EngineError) {
        showToast(err.message);
      } else if (err instanceof Error) {
        showToast(err.message);
      }
    }
  };

  // Synchronized AI Turn Execution: waits until the Event Presentation Queue drains,
  // then applies a context-sensitive lead-in delay (~350ms draw / ~450ms deploy / ~600ms attack/spell)
  useEffect(() => {
    if (
      screen !== 'BATTLE' ||
      !isVsAi ||
      setupOpen ||
      pauseMenuOpen ||
      codexModalOpen ||
      state.winner !== null ||
      blindDiscardReveal !== null ||
      playbackQueueBusy ||
      controllingPlayer !== aiPlayerId
    ) {
      return;
    }

    let plannedAction: GameAction;
    try {
      plannedAction = chooseBotAction(state, aiPlayerId);
    } catch (err) {
      showToast(
        err instanceof Error ? `AI error: ${err.message}` : 'AI error',
      );
      return;
    }

    const delayMs = getAiLeadInDelayMs(
      plannedAction,
      battleSpeed,
      prefersReducedMotion(),
    );

    const timer = window.setTimeout(() => {
      try {
        const prevState = state;
        const summary = describeBotAction(state, plannedAction);
        const prevLogLen = state.log.length;
        const next = dispatch(state, plannedAction);
        setState(next);
        setTargeting(null);
        setPendingAttack(null);
        applyEventsFeedback(prevState, prevLogLen, next, plannedAction, summary);
      } catch (err) {
        showToast(
          err instanceof Error ? `AI error: ${err.message}` : 'AI error',
        );
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    screen,
    isVsAi,
    setupOpen,
    pauseMenuOpen,
    codexModalOpen,
    state,
    controllingPlayer,
    aiPlayerId,
    blindDiscardReveal,
    playbackQueueBusy,
    battleSpeed,
  ]);

  const handleStartConfiguredMatch = (nextConfig: MatchConfig) => {
    const latestDecks = loadCustomDecks();
    setSavedDecks(latestDecks);
    const built = buildMatch(nextConfig, latestDecks);
    setConfig(nextConfig);
    setState(built.state);
    setHumanPlayerId(built.humanPlayerId);
    setViewingPlayer(built.humanPlayerId);
    setSetupOpen(false);
    setPauseMenuOpen(false);
    setCodexModalOpen(false);
    setHoveredCard(null);
    setScreen('BATTLE');
    setHasStartedMatch(true);
    resetPlaybackQueue();
    clearAllTransientTimers();
    clearAiToastTimer();
    aiToastActiveRef.current = false;
    clearSelection();
    setTargeting(null);
    setPendingAttack(null);
    setZoneBrowser(null);
    setErrorToast(null);
    setBlindDiscardReveal(null);
    setAiToast(null);
    setDamagePopups({ 0: [], 1: [] });
    setBoardDamagePills([]);
    setTransientArrow(null);
    setFlipState(null);
    setHitShakeKey(null);
    setVfxItems([]);
    setActiveFlights([]);
    setLandingZoneKeys([]);
    setLungeState(null);
    setLethalShaking(false);

    // Run Opening 4-Card Staggered Deal (card-back only) -> Turn 1 Phase Slice
    const dealPlan = buildOpeningDealPlan({
      state: built.state,
      bottomPlayerId: built.humanPlayerId,
      isVsAi: nextConfig.mode === 'VS_AI',
      humanPlayerId: built.humanPlayerId,
      speed: battleSpeed,
      reducedMotion: prefersReducedMotion(),
    });
    const pb = playbackRef.current;
    const gen = pb.generation;
    pb.beats = dealPlan.beats;
    pb.index = 0;
    pb.deferredBlindDiscard = null;
    setPlaybackQueueBusy(true);
    scheduleTransient(() => {
      stepPlayback(0, gen);
    }, 30);
  };

  const handleQuickRematch = () => {
    handleStartConfiguredMatch(config);
  };

  // Compute active Relic tethers whenever an equipped unit or face-up Relic is selected
  const activeTethers: ActiveRelicTether[] = useMemo(() => {
    if (!inspected) return [];
    if (inspected.kind === 'DEPLOYMENT') {
      return findRelicTethersForUnit(state, inspected.playerId, inspected.slot);
    }
    if (inspected.kind === 'STRATEGY') {
      return findRelicTetherForStrategy(state, inspected.playerId, inspected.slot);
    }
    return [];
  }, [inspected, state]);

  const isUnitTetherHighlighted = (pId: PlayerId, slot: ZoneSlotIndex) =>
    activeTethers.some((t) => t.unitPlayerId === pId && t.unitSlot === slot);

  const isStrategyTetherHighlighted = (pId: PlayerId, slot: ZoneSlotIndex) =>
    activeTethers.some((t) => t.relicOwner === pId && t.relicSlot === slot);

  // Numbered LIFO Clash Rings mapped to board zone keys
  const clashLinkByZone = useMemo(() => {
    const map: Record<string, number> = { ...resolvingClashPulse };
    if (state.clash) {
      state.clash.stack.forEach((link, idx) => {
        const key = resolveClashLinkZoneKey(
          state,
          link.controller,
          link.instance.instanceId,
        );
        if (key) {
          map[key] = idx + 1;
        }
      });
    }
    return map;
  }, [state, resolvingClashPulse]);

  // Curved SVG Attack Arrow (active during Attack Preview confirmation OR transient on Attack Declaration)
  const activeCombatArrow: CombatArrowTarget | null = useMemo(() => {
    if (pendingAttack) {
      const defPlayer = opponentId(pendingAttack.playerId);
      return {
        fromKey: `deploy-${pendingAttack.playerId}-${pendingAttack.attackerSlot}`,
        toKey:
          pendingAttack.targetSlot !== null
            ? `deploy-${defPlayer}-${pendingAttack.targetSlot}`
            : `commander-hp-${defPlayer}`,
        isDirect: pendingAttack.targetSlot === null,
      };
    }
    return transientArrow;
  }, [pendingAttack, transientArrow]);

  // Targetability helpers for visual highlights on board slots
  const isDeploymentSlotTargetable = (
    pId: PlayerId,
    slot: ZoneSlotIndex,
  ): boolean => {
    if (!targeting) return false;
    const isOccupied = state.players[pId].deploymentZones[slot] !== null;

    switch (targeting.kind) {
      case 'DEPLOY_SLOT':
        return pId === targeting.playerId && !isOccupied;
      case 'PROMOTE_SACRIFICES':
        return pId === targeting.playerId && isOccupied;
      case 'PROMOTE_TARGET_SLOT':
        return (
          pId === targeting.playerId &&
          (!isOccupied || targeting.sacrificeSlots.includes(slot))
        );
      case 'RELIC_TARGET_UNIT':
        return targeting.eligibleTargets.some(
          (t) => t.playerId === pId && t.slot === slot,
        );
      case 'UNIT_EFFECT_TARGET':
        return targeting.eligibleTargets.some(
          (t) => t.playerId === pId && t.slot === slot,
        );
      case 'ATTACK_TARGET':
        return (
          pId === opponentId(targeting.playerId) &&
          targeting.eligibleEnemySlots.includes(slot)
        );
      default:
        return false;
    }
  };

  const isStrategySlotTargetable = (
    pId: PlayerId,
    slot: ZoneSlotIndex,
  ): boolean => {
    if (!targeting) return false;
    if (targeting.kind === 'SET_TRAP_SLOT') {
      return (
        pId === targeting.playerId &&
        state.players[pId].strategyZones[slot] === null
      );
    }
    if (targeting.kind === 'SPELL_TARGET_BACKROW') {
      return targeting.eligibleTargets.some(
        (t) => t.owner === pId && t.slot === slot,
      );
    }
    return false;
  };

  // Board tap handlers
  const handleDeploymentSlotClick = (pId: PlayerId, slot: ZoneSlotIndex) => {
    const unit = state.players[pId].deploymentZones[slot];

    if (targeting && !isAiControlling) {
      if (targeting.kind === 'DEPLOY_SLOT') {
        if (pId === targeting.playerId && !unit) {
          runAction({
            type: targeting.mode === 'DEPLOY' ? 'DEPLOY_UNIT' : 'CONCEAL_UNIT',
            playerId: targeting.playerId,
            handInstanceId: targeting.handInstanceId,
            slot,
          });
        }
        return;
      }

      if (targeting.kind === 'PROMOTE_SACRIFICES') {
        if (pId !== targeting.playerId || !unit) return;
        const exists = targeting.selectedSacrifices.includes(slot);
        const nextSac = exists
          ? targeting.selectedSacrifices.filter((s) => s !== slot)
          : [...targeting.selectedSacrifices, slot];

        if (nextSac.length === targeting.requiredCount) {
          const empty = getEmptyDeploymentSlots(state, targeting.playerId);
          const validTargetSlots = ([0, 1, 2] as const).filter(
            (s) => empty.includes(s) || nextSac.includes(s),
          );
          if (validTargetSlots.length === 1) {
            runAction({
              type: 'PROMOTE_UNIT',
              playerId: targeting.playerId,
              handInstanceId: targeting.handInstanceId,
              sacrificeSlots: nextSac,
              targetSlot: validTargetSlots[0],
            });
          } else {
            setTargeting({
              kind: 'PROMOTE_TARGET_SLOT',
              playerId: targeting.playerId,
              handInstanceId: targeting.handInstanceId,
              sacrificeSlots: nextSac,
            });
          }
        } else {
          setTargeting({ ...targeting, selectedSacrifices: nextSac });
        }
        return;
      }

      if (targeting.kind === 'PROMOTE_TARGET_SLOT') {
        if (
          pId === targeting.playerId &&
          (!unit || targeting.sacrificeSlots.includes(slot))
        ) {
          runAction({
            type: 'PROMOTE_UNIT',
            playerId: targeting.playerId,
            handInstanceId: targeting.handInstanceId,
            sacrificeSlots: targeting.sacrificeSlots,
            targetSlot: slot,
          });
        }
        return;
      }

      if (targeting.kind === 'RELIC_TARGET_UNIT') {
        if (
          targeting.eligibleTargets.some(
            (t) => t.playerId === pId && t.slot === slot,
          )
        ) {
          const stratSlot = getEmptyStrategySlots(state, targeting.playerId)[0];
          runAction({
            type: 'ACTIVATE_SPELL',
            playerId: targeting.playerId,
            handInstanceId: targeting.handInstanceId,
            strategySlot: stratSlot,
            targetPlayer: pId,
            targetSlot: slot,
          });
        }
        return;
      }

      if (targeting.kind === 'UNIT_EFFECT_TARGET') {
        if (
          targeting.eligibleTargets.some(
            (t) => t.playerId === pId && t.slot === slot,
          )
        ) {
          runAction({
            type: 'ACTIVATE_UNIT_EFFECT',
            playerId: targeting.playerId,
            slot: targeting.sourceSlot,
            targetPlayer: pId,
            targetSlot: slot,
          });
        }
        return;
      }

      if (targeting.kind === 'ATTACK_TARGET') {
        if (
          pId === opponentId(targeting.playerId) &&
          targeting.eligibleEnemySlots.includes(slot)
        ) {
          setPendingAttack({
            playerId: targeting.playerId,
            attackerSlot: targeting.attackerSlot,
            targetSlot: slot,
          });
          setTargeting(null);
        }
        return;
      }

      return;
    }

    if (unit) {
      const sameSelected =
        inspected?.kind === 'DEPLOYMENT' &&
        inspected.playerId === pId &&
        inspected.slot === slot;
      if (sameSelected && !drawerOpen) {
        clearSelection();
      } else {
        setInspected({ kind: 'DEPLOYMENT', playerId: pId, slot });
        setDrawerOpen(false);
      }
    } else {
      clearSelection();
    }
  };

  const handleStrategySlotClick = (pId: PlayerId, slot: ZoneSlotIndex) => {
    const strat = state.players[pId].strategyZones[slot];

    if (targeting && !isAiControlling) {
      if (targeting.kind === 'SET_TRAP_SLOT') {
        if (pId === targeting.playerId && !strat) {
          runAction({
            type: 'SET_TRAP',
            playerId: targeting.playerId,
            handInstanceId: targeting.handInstanceId,
            strategySlot: slot,
          });
        }
        return;
      }

      if (targeting.kind === 'SPELL_TARGET_BACKROW') {
        if (
          targeting.eligibleTargets.some(
            (t) => t.owner === pId && t.slot === slot,
          )
        ) {
          runAction({
            type: 'ACTIVATE_SPELL',
            playerId: targeting.playerId,
            handInstanceId: targeting.handInstanceId,
            targetStrategyOwner: pId,
            targetStrategySlot: slot,
          });
        }
        return;
      }
      return;
    }

    if (strat) {
      const sameSelected =
        inspected?.kind === 'STRATEGY' &&
        inspected.playerId === pId &&
        inspected.slot === slot;
      if (sameSelected && !drawerOpen) {
        clearSelection();
      } else {
        setInspected({ kind: 'STRATEGY', playerId: pId, slot });
        setDrawerOpen(false);
      }
    } else {
      clearSelection();
    }
  };

  // Start targeting flows from Floating Action Pills or Full Card Inspector
  const handleStartDeploy = (
    handInstanceId: string,
    mode: 'DEPLOY' | 'CONCEAL',
  ) => {
    const pId = state.activePlayer;
    const empty = getEmptyDeploymentSlots(state, pId);
    clearSelection();
    if (empty.length === 1) {
      runAction({
        type: mode === 'DEPLOY' ? 'DEPLOY_UNIT' : 'CONCEAL_UNIT',
        playerId: pId,
        handInstanceId,
        slot: empty[0],
      });
      return;
    }
    setTargeting({ kind: 'DEPLOY_SLOT', playerId: pId, handInstanceId, mode });
  };

  const handleStartPromote = (handInstanceId: string, requiredCount: number) => {
    clearSelection();
    setTargeting({
      kind: 'PROMOTE_SACRIFICES',
      playerId: state.activePlayer,
      handInstanceId,
      requiredCount,
      selectedSacrifices: [],
    });
  };

  const handleStartSetTrap = (handInstanceId: string) => {
    const pId = state.activePlayer;
    const empty = getEmptyStrategySlots(state, pId);
    clearSelection();
    if (empty.length === 1) {
      runAction({
        type: 'SET_TRAP',
        playerId: pId,
        handInstanceId,
        strategySlot: empty[0],
      });
      return;
    }
    setTargeting({ kind: 'SET_TRAP_SLOT', playerId: pId, handInstanceId });
  };

  const handleStartSpell = (handInstanceId: string) => {
    const pId = state.activePlayer;
    const inst = state.players[pId].hand.find(
      (c) => c.instanceId === handInstanceId,
    );
    if (!inst) return;
    const card = requireCardById(inst.cardId);
    clearSelection();

    const spec = getSpellTargetSpec(state, pId, card);
    if (spec.kind === 'EVOLVE') {
      setTargeting({ kind: 'EVOLVE_SELECT', playerId: pId, handInstanceId });
      return;
    }
    if (spec.kind === 'UNIT' && spec.unitTargets.length > 0) {
      setTargeting({
        kind: 'RELIC_TARGET_UNIT',
        playerId: pId,
        handInstanceId,
        eligibleTargets: spec.unitTargets,
        label:
          card.subtype === 'Relic / Gear'
            ? `${card.name}: Tap 1 face-up unit to equip`
            : `${card.name}: Tap 1 eligible unit target`,
      });
      return;
    }
    if (spec.kind === 'BACKROW' && spec.backrowTargets.length > 0) {
      setTargeting({
        kind: 'SPELL_TARGET_BACKROW',
        playerId: pId,
        handInstanceId,
        eligibleTargets: spec.backrowTargets,
        label: `${card.name}: Tap 1 eligible backrow card`,
      });
      return;
    }
    if (spec.kind !== 'UNIMPLEMENTED') {
      runAction({
        type: 'ACTIVATE_SPELL',
        playerId: pId,
        handInstanceId,
      });
    }
  };

  const handleStartUnitEffect = (slot: ZoneSlotIndex) => {
    const pId = state.activePlayer;
    const u = state.players[pId].deploymentZones[slot];
    if (!u) return;
    const card = requireCardById(u.instance.cardId);
    const { eligible, requiresTarget } = getActiveUnitEffectTargets(state, pId, slot);
    clearSelection();
    if (requiresTarget === false) {
      runAction({
        type: 'ACTIVATE_UNIT_EFFECT',
        playerId: pId,
        slot,
      });
      return;
    }
    setTargeting({
      kind: 'UNIT_EFFECT_TARGET',
      playerId: pId,
      sourceSlot: slot,
      eligibleTargets: eligible,
      label:
        card.effectId === 'PYRE_TACTICIAN_ACTIVE'
          ? 'Pyre Tactician: Tap 1 other Fire/Wind ally (+300 ATK)'
          : card.effectId === 'INFERNO_GRYPHON_KNIGHT_ACTIVE'
            ? 'Inferno Gryphon Knight: Tap 1 face-up enemy unit (-400 ATK)'
            : `${card.name}: Tap 1 eligible target unit`,
    });
  };

  const handleStartAttack = (attackerSlot: ZoneSlotIndex) => {
    const pId = state.activePlayer;
    const oppSlots = getOccupiedDeploymentSlots(state, opponentId(pId));
    clearSelection();
    if (oppSlots.length === 0) {
      setPendingAttack({ playerId: pId, attackerSlot, targetSlot: null });
      return;
    }
    setTargeting({
      kind: 'ATTACK_TARGET',
      playerId: pId,
      attackerSlot,
      eligibleEnemySlots: oppSlots,
    });
  };

  const actionCallbacks = {
    onStartDeploy: handleStartDeploy,
    onStartPromote: handleStartPromote,
    onSwitchStance: (slot: ZoneSlotIndex) =>
      runAction({
        type: 'SWITCH_STANCE',
        playerId: state.activePlayer,
        slot,
      }),
    onStartSetTrap: handleStartSetTrap,
    onStartSpell: handleStartSpell,
    onActivateField: (handInstanceId: string) =>
      runAction({
        type: 'ACTIVATE_DIVINE_INTERVENTION',
        playerId: state.activePlayer,
        handInstanceId,
      }),
    onStartUnitEffect: handleStartUnitEffect,
    onStartAttack: handleStartAttack,
  };

  // Floating one-thumb action pills directly above the hand fan for selected hand or board card
  const floatingActions = useMemo(() => {
    if (!inspected || drawerOpen || targeting || isAiControlling) return [];
    if (inspected.kind !== 'HAND' && inspected.kind !== 'DEPLOYMENT') return [];
    return buildContextualCardActions(
      state,
      bottomPlayerId,
      inspected,
      actionCallbacks,
      activeUniverse,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspected, drawerOpen, targeting, isAiControlling, state, bottomPlayerId, activeUniverse]);

  const targetingBannerText = useMemo(() => {
    if (!targeting) return null;
    const deployVerb = activeUniverse.formatVerb('deploy');
    const concealVerb = activeUniverse.formatVerb('conceal');
    const trapLabel = activeUniverse.formatCategory('Trap Card');
    switch (targeting.kind) {
      case 'DEPLOY_SLOT':
        return targeting.mode === 'DEPLOY'
          ? `Tap a glowing Unit Zone to ${deployVerb} (ATK)`
          : `Tap a glowing Unit Zone to ${concealVerb} (DEF)`;
      case 'PROMOTE_SACRIFICES':
        return `Sacrifice ${targeting.requiredCount} unit(s) (${targeting.selectedSacrifices.length}/${targeting.requiredCount})`;
      case 'PROMOTE_TARGET_SLOT':
        return 'Tap a glowing Unit Zone for Promoted Unit';
      case 'SET_TRAP_SLOT':
        return `Tap a glowing Strategy Zone to Set ${trapLabel}`;
      case 'RELIC_TARGET_UNIT':
      case 'SPELL_TARGET_BACKROW':
      case 'UNIT_EFFECT_TARGET':
        return targeting.label;
      case 'ATTACK_TARGET':
        return 'Tap a glowing enemy unit to Attack';
      default:
        return null;
    }
  }, [targeting, activeUniverse]);

  const oppSlotOrder: ZoneSlotIndex[] = [2, 1, 0];
  const playerSlotOrder: ZoneSlotIndex[] = [0, 1, 2];

  const showHumanPromptModal =
    !playbackQueueBusy &&
    !isAiControlling &&
    state.pendingPrompt !== null &&
    (!isVsAi || state.pendingPrompt.playerId === humanPlayerId);

  // Dynamic Neutral Nexus Field Aura tint based on active Field Zone card
  const activeFieldCardId = state.divineIntervention?.instance.cardId ?? null;
  const oppOwnsField =
    state.divineIntervention !== null &&
    state.divineIntervention.controller === topPlayerId;
  const playerOwnsField =
    state.divineIntervention !== null &&
    state.divineIntervention.controller === bottomPlayerId;
  const topFallenTopId =
    topPlayer.fallenZone.length > 0
      ? topPlayer.fallenZone[topPlayer.fallenZone.length - 1].cardId
      : null;
  const bottomFallenTopId =
    bottomPlayer.fallenZone.length > 0
      ? bottomPlayer.fallenZone[bottomPlayer.fallenZone.length - 1].cardId
      : null;

  const activeFieldTint = useMemo<string | null>(() => {
    if (!activeFieldCardId) return null;
    const fieldCard = activeUniverse.getCardById(activeFieldCardId);
    if (!fieldCard) return null;
    const cardTint = (fieldCard as { terrainTint?: string }).terrainTint;
    if (cardTint) return cardTint;
    const fieldEff = getEffectById(fieldCard.effectId);
    if (fieldEff && fieldEff.mode === 'BLOCK') {
      for (const step of fieldEff.steps) {
        if (
          step.action === 'MODIFY_STATS' &&
          step.affinityIndices &&
          step.affinityIndices.length > 0
        ) {
          return activeUniverse.theme.terrainTints[step.affinityIndices[0]] ?? null;
        }
      }
    }
    return null;
  }, [activeFieldCardId, activeUniverse]);

  const affinityCycleTitle = useMemo(() => {
    const a = activeUniverse.glossary.affinities;
    return `${a[0].label} > ${a[1].label} > ${a[2].label} > ${a[3].label} > ${a[0].label}`;
  }, [activeUniverse]);

  const getPlayerPrimaryAffinity = (pId: PlayerId): AffinityIndex | null => {
    const counts: [number, number, number, number] = [0, 0, 0, 0];
    const p = state.players[pId];
    for (const inst of [...p.reserveZone, ...p.hand, ...p.fallenZone]) {
      const c = activeUniverse.getCardById(inst.cardId);
      if (c && isUnitCard(c)) counts[c.affinityIndex] += 1;
    }
    let best: AffinityIndex | null = null;
    let max = 0;
    ([0, 1, 2, 3] as const).forEach((idx) => {
      if (counts[idx] > max) {
        max = counts[idx];
        best = idx;
      }
    });
    return best;
  };

  const topPrimaryAffinity = getPlayerPrimaryAffinity(topPlayerId);
  const bottomPrimaryAffinity = getPlayerPrimaryAffinity(bottomPlayerId);

  const handleUniverseSwitched = () => {
    resetPlaybackQueue();
    clearAllTransientTimers();
    clearAiToastTimer();
    aiToastActiveRef.current = false;
    setActiveFlights([]);
    setVfxItems([]);
    setBoardDamagePills([]);
    setLandingZoneKeys([]);
    setFlipState(null);
    const latestDecks = loadCustomDecks();
    setSavedDecks(latestDecks);
    const firstDeckId = activeUniverse.starterDecks[0]?.id ?? STARTER_DECKS[0].id;
    const secondDeckId =
      activeUniverse.starterDecks[1]?.id ?? firstDeckId;
    setConfig((prev) => ({
      ...prev,
      player1Deck: { kind: 'STARTER', id: firstDeckId },
      player2Deck: { kind: 'STARTER', id: secondDeckId },
    }));
    setHasStartedMatch(false);
    setSetupOpen(false);
    setPauseMenuOpen(false);
    setHoveredCard(null);
    setScreen('HUB');
    setActiveHubNav('PLAY');
    clearSelection();
    setTargeting(null);
    setPendingAttack(null);
    setZoneBrowser(null);
  };

  const tetherLayoutTick =
    state.log.length +
    (inspected ? 1000 : 0) +
    (targeting ? 2000 : 0) +
    (activeFieldCardId ? 3000 : 0) +
    (matWidth ?? 0);

  const validUniverseCustomDecks = useMemo(
    () =>
      savedDecks.filter(
        (d) =>
          d.universeId === activeUniverse.id &&
          validateCustomDeck(d, activeUniverse.getCardById).valid,
      ),
    [savedDecks, activeUniverse],
  );

  // Ensure config's deck refs belong to the active universe in Hub Play console
  const resolvedHubConfig = useMemo<MatchConfig>(() => {
    const validStarterIds = new Set(activeUniverse.starterDecks.map((d) => d.id));
    const validCustomIds = new Set(validUniverseCustomDecks.map((d) => d.id));
    const fixRef = (ref: DeckSelectionRef, fallbackIdx: number): DeckSelectionRef => {
      if (ref.kind === 'STARTER' && validStarterIds.has(ref.id)) return ref;
      if (ref.kind === 'CUSTOM' && validCustomIds.has(ref.id)) return ref;
      const fallback =
        activeUniverse.starterDecks[fallbackIdx] ?? activeUniverse.starterDecks[0];
      return { kind: 'STARTER', id: fallback.id };
    };
    return {
      ...config,
      player1Deck: fixRef(config.player1Deck, 0),
      player2Deck: fixRef(config.player2Deck, 1),
    };
  }, [config, activeUniverse, validUniverseCustomDecks]);

  // =========================================================================
  // NON-BATTLE LANDSCAPE HUB SHELL (Left Rail ~18–20% | Main Workspace ~80–82%)
  // =========================================================================
  if (screen === 'HUB') {
    const renderDeckChoices = (
      label: string,
      selected: DeckSelectionRef,
      onPick: (ref: DeckSelectionRef) => void,
    ) => (
      <div className="flex min-h-0 flex-col rounded-2xl border border-slate-800/90 bg-slate-950/75 p-3 [@media(max-height:480px)]:p-2">
        <div className="text-[9.5px] font-black uppercase tracking-[0.16em] text-amber-300/90">
          {label}
        </div>
        <div className="hand-scroll mt-2 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
          {activeUniverse.starterDecks.map((deck) => {
            const isPicked = selected.kind === 'STARTER' && selected.id === deck.id;
            const primaryIdx = deck.affinityIndices[0] ?? 0;
            const accent = activeUniverse.getAffinityColor(primaryIdx);
            const reserveCount = deck.reserveZone.reduce((s, e) => s + e.quantity, 0);
            const evoCount = deck.evolutionZone.reduce((s, e) => s + e.quantity, 0);
            return (
              <button
                key={deck.id}
                type="button"
                onClick={() => onPick({ kind: 'STARTER', id: deck.id })}
                style={
                  isPicked
                    ? {
                        borderColor: accent,
                        background: `linear-gradient(90deg, ${accent}30, rgba(15,23,42,0.92))`,
                      }
                    : undefined
                }
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition [@media(max-height:480px)]:py-1.5 ${
                  isPicked
                    ? 'shadow-[0_0_14px_rgba(0,0,0,0.65)]'
                    : 'border-slate-800 bg-slate-900/65 hover:border-slate-600'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-extrabold text-white [@media(max-height:480px)]:text-[11px]">
                    {deck.name}
                  </div>
                  <div className="mt-0.5 truncate text-[9.5px] text-slate-400 [@media(max-height:480px)]:text-[8.5px]">
                    {deck.affinityIndices
                      .map((idx) => activeUniverse.getAffinityLabel(idx))
                      .join(' • ')}{' '}
                    — {reserveCount} Resv / {evoCount} Evo
                  </div>
                </div>
                {isPicked && (
                  <span className="shrink-0 rounded-full border border-amber-300/70 bg-amber-500/20 px-1.5 py-0.5 text-[8px] font-black uppercase text-amber-200">
                    Picked
                  </span>
                )}
              </button>
            );
          })}

          {validUniverseCustomDecks.map((deck) => {
            const isPicked = selected.kind === 'CUSTOM' && selected.id === deck.id;
            return (
              <button
                key={deck.id}
                type="button"
                onClick={() => onPick({ kind: 'CUSTOM', id: deck.id })}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition [@media(max-height:480px)]:py-1.5 ${
                  isPicked
                    ? 'border-violet-400 bg-violet-950/60'
                    : 'border-slate-800 bg-slate-900/65 hover:border-slate-600'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-extrabold text-violet-100">
                    ★ {deck.name}
                  </div>
                  <div className="mt-0.5 text-[9.5px] text-slate-400">
                    Custom — {deck.reserveCardIds.length} Resv /{' '}
                    {deck.evolutionCardIds.length} Evo
                  </div>
                </div>
                {isPicked && (
                  <span className="shrink-0 rounded-full border border-violet-300/70 bg-violet-500/20 px-1.5 py-0.5 text-[8px] font-black uppercase text-violet-100">
                    Picked
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );

    return (
      <>
        <HubShell
          activeNav={activeHubNav}
          hasActiveMatch={hasStartedMatch && state.winner === null}
          onSelectNav={(nav) => {
            if (nav === 'DECKS') {
              setSavedDecks(loadCustomDecks());
            }
            if (nav === 'MULTIVERSE') {
              setHubOpen(true);
            }
            setActiveHubNav(nav);
          }}
          onResumeBattle={() => setScreen('BATTLE')}
        >
          {activeHubNav === 'DECKS' ? (
            <div className="h-full w-full overflow-hidden">
              <DeckEditorApp
                onBackToBattle={(updatedDecks) => {
                  setSavedDecks(updatedDecks);
                  setActiveHubNav('PLAY');
                }}
              />
            </div>
          ) : activeHubNav === 'CODEX' ? (
            <CodexRulesView />
          ) : activeHubNav === 'MULTIVERSE' ? (
            <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
              <div className="max-w-md rounded-2xl border border-amber-500/35 bg-slate-950/85 p-5 shadow-2xl">
                <p className="text-[9.5px] font-black uppercase tracking-[0.2em] text-amber-300">
                  Multiverse Hub
                </p>
                <h2 className="mt-1 text-lg font-black text-white">
                  Active Universe: {activeUniverse.manifest.title}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {activeUniverse.manifest.tagline}
                </p>
                <div className="mt-4 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHubOpen(true)}
                    className="rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 px-4 py-2 text-xs font-black uppercase tracking-wider text-white shadow hover:from-amber-500 hover:to-orange-500"
                  >
                    Switch Universe ✦
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveHubNav('PLAY')}
                    className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-200 hover:border-slate-500"
                  >
                    Back to Play
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* PLAY / BATTLE LAUNCH CONSOLE */
            <div className="hand-scroll flex h-full w-full flex-col justify-between overflow-y-auto p-4 [@media(max-height:480px)]:p-2.5">
              <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-3 [@media(max-height:480px)]:gap-2">
                {/* Header Row */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-2 [@media(max-height:480px)]:pb-1.5">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.22em] text-amber-300/90">
                      Nexus War Table • {activeUniverse.manifest.title}
                    </p>
                    <h1 className="text-xl font-black tracking-tight text-white [@media(max-height:480px)]:text-sm">
                      Prepare Your Duel
                    </h1>
                  </div>
                  <div className="flex items-center gap-2">
                    {/* Mode Switcher */}
                    <div className="flex rounded-xl border border-slate-800 bg-slate-950/90 p-0.5 text-[10px] font-extrabold">
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, mode: 'VS_AI' }))
                        }
                        className={`rounded-lg px-2.5 py-1 transition ${
                          resolvedHubConfig.mode === 'VS_AI'
                            ? 'bg-amber-500/25 text-amber-200 shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Solo vs. AI
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, mode: 'HOTSEAT' }))
                        }
                        className={`rounded-lg px-2.5 py-1 transition ${
                          resolvedHubConfig.mode === 'HOTSEAT'
                            ? 'bg-cyan-500/25 text-cyan-200 shadow'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Hotseat
                      </button>
                    </div>

                    {/* Turn Order Selector (VS AI) */}
                    {resolvedHubConfig.mode === 'VS_AI' && (
                      <div className="flex rounded-xl border border-slate-800 bg-slate-950/90 p-0.5 text-[9.5px] font-extrabold">
                        {(
                          [
                            ['FIRST', '1st'],
                            ['SECOND', '2nd'],
                            ['RANDOM', 'Rand'],
                          ] as const
                        ).map(([id, lbl]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              setConfig((prev) => ({ ...prev, turnOrder: id }))
                            }
                            className={`rounded-lg px-2 py-1 transition ${
                              resolvedHubConfig.turnOrder === id
                                ? 'bg-slate-800 text-amber-200'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 2-Column Deck Selection Grid */}
                <div className="grid min-h-0 flex-1 grid-cols-2 gap-3 [@media(max-height:480px)]:gap-2">
                  {renderDeckChoices(
                    resolvedHubConfig.mode === 'VS_AI'
                      ? 'Your Deck'
                      : 'Player 1 Deck',
                    resolvedHubConfig.player1Deck,
                    (ref) =>
                      setConfig((prev) => ({ ...prev, player1Deck: ref })),
                  )}
                  {renderDeckChoices(
                    resolvedHubConfig.mode === 'VS_AI'
                      ? 'Opponent AI Deck'
                      : 'Player 2 Deck',
                    resolvedHubConfig.player2Deck,
                    (ref) =>
                      setConfig((prev) => ({ ...prev, player2Deck: ref })),
                  )}
                </div>

                {/* Launch Footer */}
                <div className="flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-slate-950/85 px-3.5 py-2.5 [@media(max-height:480px)]:py-1.5">
                  <div className="flex items-center gap-2.5 text-[10px] text-slate-300">
                    <AffinityCycleWheel compact tooltipAlign="left" />
                    <div className="yiny-compact-hide">
                      <div className="font-extrabold text-slate-100">
                        4,000 HP • 5×2 Equal-Zone Neutral Nexus Mat
                      </div>
                      <div className="text-[9.5px] text-slate-400">
                        1 Shared Standard Deployment / Turn • 6-Step Combat • LIFO Trap Clash
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {hasStartedMatch && state.winner === null && (
                      <button
                        type="button"
                        onClick={() => setScreen('BATTLE')}
                        className="rounded-xl border border-emerald-400/65 bg-emerald-950/70 px-3.5 py-2 text-xs font-black uppercase tracking-wider text-emerald-100 hover:bg-emerald-900/80 [@media(max-height:480px)]:py-1.5 [@media(max-height:480px)]:text-[10px]"
                      >
                        Resume Duel
                      </button>
                    )}
                    <button
                      type="button"
                      data-begin-duel="true"
                      onClick={() => handleStartConfiguredMatch(resolvedHubConfig)}
                      className="rounded-xl border-2 border-amber-300/85 bg-gradient-to-r from-amber-600 via-orange-600 to-amber-600 px-5 py-2 text-xs font-black uppercase tracking-[0.14em] text-white shadow-[0_0_24px_rgba(245,158,11,0.42)] transition hover:from-amber-500 hover:to-orange-500 active:scale-95 [@media(max-height:480px)]:px-4 [@media(max-height:480px)]:py-1.5 [@media(max-height:480px)]:text-[10.5px]"
                    >
                      Begin Duel ⚔
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </HubShell>

        <MultiverseHubModal
          open={hubOpen}
          matchInProgress={hasStartedMatch && state.winner === null}
          onClose={() => setHubOpen(false)}
          onUniverseSwitched={handleUniverseSwitched}
        />
      </>
    );
  }

  // =========================================================================
  // IN-BATTLE 3-COLUMN LANDSCAPE TABLE (18% Left | 56% Center | 26% Right)
  // =========================================================================
  const recentLogEvents = state.log.slice(-40);

  return (
    <div
      ref={shellRef}
      data-battle-table="landscape"
      className={`yiny-battle-grid relative h-full w-full overflow-hidden bg-[#04070f] text-slate-100 transition-colors duration-500 ${
        lethalShaking ? 'vfx-lethal-shake' : ''
      }`}
    >
      {/* === CROSS-COLUMN OVERLAYS (Mounted on shellRef so arrows/flights reach Left Column HUD & Hand Anchors) === */}
      <CombatArrowOverlay
        containerRef={shellRef}
        arrow={activeCombatArrow}
      />
      <VfxOverlay
        containerRef={shellRef}
        items={vfxItems}
        damagePills={boardDamagePills}
      />
      <CardFlightLayer containerRef={shellRef} flights={activeFlights} />

      {/* =====================================================================
          LEFT COLUMN (18%): ☰ Utility Strip + Opponent HUD + Action Log + Player HUD
         ===================================================================== */}
      <aside
        data-battle-col="left"
        className={`relative z-20 flex h-full min-h-0 flex-col justify-between gap-1.5 border-r border-amber-500/20 bg-gradient-to-b from-[#0b1020] via-[#070b15] to-[#050810] ${
          isCompactHeight ? 'p-1.5' : 'p-2'
        }`}
      >
        {/* Top Row: Compact ☰ Pause/Settings Trigger + Command Status / Hotseat Toggle */}
        <div className="relative flex shrink-0 items-center justify-between gap-1">
          <button
            type="button"
            data-pause-menu-trigger="true"
            onClick={() => setPauseMenuOpen((v) => !v)}
            aria-label="Open Battle Menu"
            aria-expanded={pauseMenuOpen}
            className={`flex shrink-0 items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-slate-900/95 font-black text-amber-200 shadow hover:border-amber-300 hover:bg-slate-800 ${
              isCompactHeight
                ? 'min-h-[28px] min-w-[28px] px-1.5 py-0.5 text-[11px]'
                : 'min-h-[30px] px-2 py-1 text-xs'
            }`}
          >
            <span>☰</span>
            {!isCompactHeight && (
              <span className="text-[9px] tracking-[0.16em]">YINY</span>
            )}
          </button>

          {isVsAi ? (
            <div
              className={`min-w-0 truncate rounded-full border px-2 py-0.5 text-[8.5px] font-extrabold ${
                isAiControlling
                  ? 'animate-pulse border-amber-400/60 bg-amber-950/70 text-amber-200'
                  : 'border-emerald-500/50 bg-emerald-950/50 text-emerald-200'
              }`}
            >
              {state.winner !== null
                ? 'Duel End'
                : isAiControlling
                  ? 'AI Turn…'
                  : state.pendingPrompt?.type === 'CLASH_RESPONSE'
                    ? '⚡ Clash!'
                    : 'Your Turn'}
            </div>
          ) : (
            <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900/90 p-0.5">
              {([0, 1] as const).map((pId) => {
                const isViewing = viewingPlayer === pId;
                const isTurn = state.activePlayer === pId;
                return (
                  <button
                    key={pId}
                    type="button"
                    onClick={() => {
                      setViewingPlayer(pId);
                      clearSelection();
                    }}
                    className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[8.5px] font-extrabold transition ${
                      isViewing
                        ? pId === 0
                          ? 'bg-cyan-600/80 text-white'
                          : 'bg-orange-600/80 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isTurn && (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
                    )}
                    <span>{pId === 0 ? 'P1' : 'P2'}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setAutoFollowActive((v) => !v)}
                title="Toggle Auto-Swap view"
                className={`rounded px-1 py-0.5 text-[7.5px] font-bold uppercase ${
                  autoFollowActive
                    ? 'bg-emerald-950/80 text-emerald-300'
                    : 'text-slate-500'
                }`}
              >
                A
              </button>
            </div>
          )}

          {/* Pause / Settings Popover */}
          {pauseMenuOpen && (
            <div
              data-pause-menu="true"
              className="absolute left-0 top-full z-50 mt-1.5 w-52 rounded-xl border border-amber-400/55 bg-[#090e1c]/98 p-2 shadow-[0_14px_36px_rgba(0,0,0,0.95)] backdrop-blur-md"
            >
              <div className="mb-1.5 flex items-center justify-between border-b border-slate-800 pb-1.5">
                <span className="text-[9px] font-black uppercase tracking-[0.16em] text-amber-300">
                  Duel Menu
                </span>
                <button
                  type="button"
                  onClick={() => setPauseMenuOpen(false)}
                  className="rounded px-1 text-[10px] font-bold text-slate-400 hover:text-white"
                >
                  ✕
                </button>
              </div>
              <div className="mb-2 flex items-center justify-between gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 px-2 py-1">
                <span className="text-[9px] font-bold text-slate-400">
                  Speed &amp; Audio
                </span>
                <div className="flex items-center gap-1">
                  <SpeedToggleButton />
                  <MuteToggleButton />
                </div>
              </div>
              <div className="flex flex-col gap-1 text-left text-[10.5px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setPauseMenuOpen(false);
                    setScreen('HUB');
                    setActiveHubNav('PLAY');
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-left text-slate-100 hover:border-amber-400/50"
                >
                  ⌂ Return to Hub
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPauseMenuOpen(false);
                    setCodexModalOpen(true);
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-left text-slate-100 hover:border-amber-400/50"
                >
                  📖 Codex / Rules
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPauseMenuOpen(false);
                    setSetupOpen(true);
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-left text-slate-100 hover:border-amber-400/50"
                >
                  ⚙ Match Setup / New Match
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPauseMenuOpen(false);
                    setHubOpen(true);
                  }}
                  className="rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-left text-slate-100 hover:border-amber-400/50"
                >
                  ✦ Multiverse Hub
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPauseMenuOpen(false);
                    setHasStartedMatch(false);
                    setScreen('HUB');
                    setActiveHubNav('PLAY');
                  }}
                  className="rounded-lg border border-rose-500/45 bg-rose-950/55 px-2.5 py-1.5 text-left text-rose-200 hover:bg-rose-900/70"
                >
                  ✕ Concede &amp; Exit
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Opponent Player HUD (Rail Layout) */}
        <CommanderHud
          playerId={topPlayerId}
          name={topPlayer.name}
          playerTitle={activeUniverse.glossary.playerTitle}
          primaryAffinity={topPrimaryAffinity}
          hp={visualHpOverrides?.[topPlayerId] ?? topPlayer.hp}
          handCount={topPlayer.hand.length}
          isActive={state.activePlayer === topPlayerId}
          position="top"
          layout="rail"
          compact={isCompactHeight}
          damagePopups={damagePopups[topPlayerId]}
          isHitShaking={hitShakeKey === `commander-hp-${topPlayerId}`}
        />

        {/* Compact Scrollable Live Action / Effect Log */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-[#050811]/90">
          <button
            type="button"
            onClick={() => setLogOpen(true)}
            title="Expand full Battle Log"
            className="flex shrink-0 items-center justify-between border-b border-slate-800/80 px-2 py-1 text-left hover:bg-slate-900/80"
          >
            <span className="text-[8px] font-black uppercase tracking-[0.14em] text-amber-300/90">
              Action Log
            </span>
            <span className="font-mono text-[7.5px] font-bold text-slate-400">
              {state.log.length} ↗
            </span>
          </button>
          <div
            ref={actionLogScrollRef}
            data-action-log="true"
            className="hand-scroll min-h-0 flex-1 space-y-1 overflow-y-auto px-1.5 py-1 text-[8.5px] leading-snug"
          >
            {recentLogEvents.length === 0 ? (
              <div className="py-2 text-center text-[8px] text-slate-600">
                Duel events appear here
              </div>
            ) : (
              recentLogEvents.map((ev, idx) => (
                <div
                  key={idx}
                  className="rounded border border-slate-800/70 bg-slate-900/55 px-1.5 py-0.5 text-slate-200"
                >
                  <span className="mr-1 font-mono text-[7px] font-bold text-amber-400/85">
                    T{ev.turn}
                  </span>
                  <span>{ev.message}</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Player HUD (Rail Layout) */}
        <CommanderHud
          playerId={bottomPlayerId}
          name={bottomPlayer.name}
          playerTitle={activeUniverse.glossary.playerTitle}
          primaryAffinity={bottomPrimaryAffinity}
          hp={visualHpOverrides?.[bottomPlayerId] ?? bottomPlayer.hp}
          handCount={bottomPlayer.hand.length}
          isActive={state.activePlayer === bottomPlayerId}
          position="bottom"
          layout="rail"
          compact={isCompactHeight}
          damagePopups={damagePopups[bottomPlayerId]}
          isHitShaking={hitShakeKey === `commander-hp-${bottomPlayerId}`}
          showSwapToActive={!isVsAi && viewingPlayer !== controllingPlayer}
          onSwapToActive={() => setViewingPlayer(controllingPlayer)}
        />
      </aside>

      {/* =====================================================================
          CENTER COLUMN (56%): Height-Driven Flat 5×2 Nexus Mat + Bottom Hand Dock
         ===================================================================== */}
      <main
        data-battle-col="center"
        onContextMenu={(e) => {
          e.preventDefault();
          if (pendingAttack) {
            setPendingAttack(null);
          } else if (targeting) {
            setTargeting(null);
          }
        }}
        className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden"
        style={{
          background: activeFieldTint
            ? `radial-gradient(ellipse at center, ${activeFieldTint} 0%, rgba(7, 10, 18, 0.94) 68%, rgba(4, 6, 12, 0.99) 100%)`
            : 'radial-gradient(ellipse at center, color-mix(in srgb, var(--yiny-mat-bg) 72%, rgba(10, 14, 26, 0.9)) 0%, rgba(7, 10, 18, 0.95) 68%, rgba(4, 6, 12, 0.99) 100%)',
        }}
      >
        {/* Non-blocking Combat & Effect Banners scoped cleanly inside Center Column */}
        {errorToast && (
          <div className="pointer-events-none absolute inset-x-4 top-2 z-40 mx-auto max-w-md rounded-lg border border-rose-400/70 bg-rose-950/95 px-3 py-1.5 text-center text-[10.5px] font-bold text-rose-100 shadow-lg">
            ⚠ {errorToast}
          </div>
        )}
        {!errorToast && effectSpotlight && (
          <EffectSpotlightBanner
            spotlight={effectSpotlight}
            onSkip={skipCurrentSpotlightBeat}
          />
        )}
        {!errorToast && !effectSpotlight && aiToast && (
          <div className="pointer-events-none absolute inset-x-6 top-2 z-30 mx-auto max-w-sm rounded-full border border-orange-400/55 bg-slate-950/92 px-3 py-1 text-center text-[9.5px] font-extrabold tracking-wide text-orange-200 shadow-lg backdrop-blur">
            {aiToast}
          </div>
        )}
        {!errorToast && !effectSpotlight && !aiToast && swapBanner && (
          <div className="pointer-events-none absolute inset-x-6 top-2 z-30 mx-auto max-w-sm rounded-full border border-amber-400/50 bg-amber-950/90 px-3 py-1 text-center text-[9.5px] font-extrabold tracking-wide text-amber-200 shadow-lg">
            ⇄ {swapBanner}
          </div>
        )}

        {/* Phase / Turn Kinetic Midline Slice Banner (~650ms) */}
        {phaseSliceBanner && (
          <div
            key={phaseSliceBanner.id}
            className="phase-slice-anim pointer-events-none absolute inset-x-0 top-[40%] z-40 flex flex-col items-center justify-center py-2 text-center backdrop-blur-[2px]"
          >
            <div
              className={`w-full border-y-2 py-1.5 shadow-[0_0_32px_rgba(0,0,0,0.9)] ${
                phaseSliceBanner.tone === 'combat'
                  ? 'border-rose-400/80 bg-gradient-to-r from-transparent via-rose-950/90 to-transparent'
                  : phaseSliceBanner.tone === 'turn-you'
                    ? 'border-amber-300/85 bg-gradient-to-r from-transparent via-amber-950/90 to-transparent'
                    : 'border-orange-400/80 bg-gradient-to-r from-transparent via-slate-950/92 to-transparent'
              }`}
            >
              <div className="text-base font-black uppercase tracking-[0.26em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                {phaseSliceBanner.title}
              </div>
              <div className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-amber-200/90">
                {phaseSliceBanner.subtitle}
              </div>
            </div>
          </div>
        )}

        {/* === HEIGHT-DRIVEN BOARD STAGE (Centers flat 5×2 Nexus Mat + Flank Affinity Cycle Wheel) === */}
        <div
          ref={boardStageRef}
          className={`relative flex min-h-0 flex-1 items-center justify-center overflow-visible ${
            isCompactHeight ? 'px-1 py-0.5' : 'px-2 py-1'
          }`}
        >
          {/* Flat Unified Neutral Nexus Playmat Surface (height-driven matWidth, zero 3D tilt) */}
          <div
            ref={boardRef}
            style={{
              width: matWidth ? `${matWidth}px` : '100%',
            }}
            className={`playmat-surface relative z-10 flex shrink-0 flex-col rounded-2xl border transition-[border-color,background-color] duration-500 ${
              isCompactHeight ? 'p-1' : 'p-1.5'
            }`}
          >
            {/* Universal 0 > 1 > 2 > 3 > 0 Affinity Cycle Wheel docked cleanly beside the Midline outer rim */}
            <div
              className={`absolute right-full top-1/2 z-30 -translate-y-1/2 ${
                isCompactHeight ? 'mr-1.5' : 'mr-2.5'
              }`}
            >
              <AffinityCycleWheel compact={isCompactHeight} tooltipAlign="right" />
            </div>

            {/* Flat Relic Tether Overlay anchored directly to equal-size 5×2 slots */}
            <RelicTetherOverlay
              boardRef={boardRef}
              tethers={activeTethers}
              layoutTick={tetherLayoutTick}
            />

            {/* Edge-to-Edge Active Field Aura Wash (when a Field card is active) */}
            {activeFieldTint && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 rounded-[inherit] transition-opacity duration-500"
                style={{
                  background: `radial-gradient(ellipse at center, ${activeFieldTint} 0%, rgba(5, 8, 16, 0.18) 72%, transparent 100%)`,
                }}
              />
            )}

            {/* Neutral Nexus Geometric Inlay + Optional Center Emblem + Ambient Atmosphere */}
            <AmbientFxLayer
              preset={activeUniverse.theme.ambientFx}
              centerEmblemPath={activeUniverse.theme.centerEmblemPath}
            />

            {/* Crisp Inner Hairline Border */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-[3px] z-0 rounded-[13px] border"
              style={{
                borderColor:
                  'color-mix(in srgb, var(--yiny-mat-border) 20%, transparent)',
              }}
            />

            {/* === OPPONENT HALF: EQUAL 5×2 ZONE GRID (10 identical zones) === */}
            <div
              className={`relative z-10 grid w-full grid-cols-5 grid-rows-2 ${
                isCompactHeight ? 'gap-1' : 'gap-1.5'
              }`}
            >
              {/* ROW 1: OPPONENT BACKROW [Opp Resv] [Opp S3, S2, S1] [Opp Evo] */}
              <CardStackSlot
                kind="reserve"
                count={topPlayer.reserveZone.length}
                heightClass="aspect-[4/5]"
                label="Resv"
                zoneKey={`reserve-${topPlayerId}`}
                shuffleTick={reserveShuffleTick[topPlayerId]}
                title={`${topPlayer.name}'s Reserve Zone (${topPlayer.reserveZone.length} cards)`}
              />

              {oppSlotOrder.map((slot) => {
                const strat = topPlayer.strategyZones[slot];
                const targetable = isStrategySlotTargetable(topPlayerId, slot);
                const zoneKey = `strat-${topPlayerId}-${slot}`;
                return (
                  <div
                    key={`top-strat-${slot}`}
                    data-zone-key={zoneKey}
                    onClick={() => handleStrategySlotClick(topPlayerId, slot)}
                    className={`flex aspect-[4/5] w-full items-center justify-center rounded-md transition ${
                      targetable
                        ? 'zone-legal-pulse cursor-pointer border-2 bg-amber-950/35'
                        : 'stone-slot'
                    }`}
                  >
                    {strat ? (
                      <CardTile
                        cardId={strat.instance.cardId}
                        variant="field"
                        zoneKind="strategy"
                        faceUp={strat.faceUp}
                        isTetherHighlighted={isStrategyTetherHighlighted(
                          topPlayerId,
                          slot,
                        )}
                        isTargetable={targetable}
                        isLanding={landingZoneKeys.includes(zoneKey)}
                        isFlightHidden={hiddenFlightZones.includes(zoneKey)}
                        clashLinkNumber={clashLinkByZone[zoneKey] ?? null}
                        isSelected={
                          inspected?.kind === 'STRATEGY' &&
                          inspected.playerId === topPlayerId &&
                          inspected.slot === slot
                        }
                        onMouseEnter={() =>
                          setHoveredCard({
                            kind: 'STRATEGY',
                            playerId: topPlayerId,
                            slot,
                          })
                        }
                        onMouseLeave={() => setHoveredCard(null)}
                        onClick={() =>
                          handleStrategySlotClick(topPlayerId, slot)
                        }
                      />
                    ) : (
                      <span className="text-[7px] font-bold uppercase tracking-[0.2em] text-amber-200/20">
                        S{slot + 1}
                      </span>
                    )}
                  </div>
                );
              })}

              <CardStackSlot
                kind="evolution"
                count={topPlayer.evolutionZone.length}
                heightClass="aspect-[4/5]"
                label="Evo"
                zoneKey={`evo-${topPlayerId}`}
                title="Opponent Evolution Zone (Count Only)"
              />

              {/* ROW 2: OPPONENT FRONTLINE [Opp Discard + Void] [Opp U3, U2, U1] [Opp Field] */}
              <CardStackSlot
                kind="fallen"
                count={topPlayer.fallenZone.length}
                topCardId={topFallenTopId}
                heightClass="aspect-[4/5]"
                label="Discard"
                title={`Open ${topPlayer.name}'s Discard Zone`}
                zoneKey={`fallen-${topPlayerId}`}
                voidCount={topPlayer.voidZone.length}
                voidBadgeSide="right"
                voidBadgeKey={`void-${topPlayerId}`}
                onOpenZone={() =>
                  setZoneBrowser({ zone: 'FALLEN', playerId: topPlayerId })
                }
                onOpenVoid={() =>
                  setZoneBrowser({ zone: 'VOID', playerId: topPlayerId })
                }
              />

              {oppSlotOrder.map((slot) => {
                const zoneKey = `deploy-${topPlayerId}-${slot}`;
                const liveUnit = topPlayer.deploymentZones[slot];
                const ghost = ghostUnits[zoneKey];
                const useGhost = Boolean(ghost && (ghost.overrideLive || !liveUnit));
                const unit = useGhost ? ghost!.unit : liveUnit;
                const stats = useGhost
                  ? ghost!.stats
                  : liveUnit
                    ? getEffectiveStats(state, topPlayerId, slot)
                    : null;
                const targetable = isDeploymentSlotTargetable(
                  topPlayerId,
                  slot,
                );

                let matchupBadge: ElementalOutcome | null = null;
                if (
                  targeting?.kind === 'ATTACK_TARGET' &&
                  liveUnit &&
                  liveUnit.faceUp &&
                  targetable
                ) {
                  matchupBadge = previewCombat(
                    state,
                    targeting.playerId,
                    targeting.attackerSlot,
                    topPlayerId,
                    slot,
                  ).outcome;
                }

                return (
                  <div
                    key={`top-deploy-${slot}`}
                    data-zone-key={zoneKey}
                    onClick={() =>
                      handleDeploymentSlotClick(topPlayerId, slot)
                    }
                    className={`flex aspect-[4/5] w-full items-center justify-center rounded-md transition ${
                      targetable
                        ? 'zone-legal-pulse cursor-pointer border-2 bg-amber-950/35'
                        : 'stone-slot'
                    }`}
                  >
                    {unit ? (
                      <CardTile
                        cardId={unit.instance.cardId}
                        variant="field"
                        zoneKind="unit"
                        faceUp={unit.faceUp}
                        stance={unit.stance}
                        stats={stats}
                        hasRelic={(stats?.equippedRelicIds.length ?? 0) > 0}
                        isTetherHighlighted={isUnitTetherHighlighted(
                          topPlayerId,
                          slot,
                        )}
                        isTargetable={targetable}
                        matchupBadge={matchupBadge}
                        clashLinkNumber={clashLinkByZone[zoneKey] ?? null}
                        flipMode={
                          flipState?.zoneKey === zoneKey ? flipState.mode : null
                        }
                        isLanding={landingZoneKeys.includes(zoneKey)}
                        isFlightHidden={hiddenFlightZones.includes(zoneKey)}
                        isHitShaking={hitShakeKey === zoneKey}
                        lungeDirection={
                          lungeState?.zoneKey === zoneKey
                            ? lungeState.dir
                            : null
                        }
                        isSelected={
                          inspected?.kind === 'DEPLOYMENT' &&
                          inspected.playerId === topPlayerId &&
                          inspected.slot === slot
                        }
                        onMouseEnter={() =>
                          setHoveredCard({
                            kind: 'DEPLOYMENT',
                            playerId: topPlayerId,
                            slot,
                          })
                        }
                        onMouseLeave={() => setHoveredCard(null)}
                        onClick={() =>
                          handleDeploymentSlotClick(topPlayerId, slot)
                        }
                      />
                    ) : (
                      <span className="text-[7px] font-bold uppercase tracking-[0.2em] text-amber-200/20">
                        U{slot + 1}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* Opponent Mirrored Field Zone */}
              <div
                data-zone-key={oppOwnsField ? 'field' : `divine-${topPlayerId}`}
                className="flex aspect-[4/5] w-full items-center justify-center rounded-md border border-teal-400/25 bg-teal-950/15 shadow-inner"
              >
                {oppOwnsField && state.divineIntervention ? (
                  <CardTile
                    cardId={state.divineIntervention.instance.cardId}
                    variant="field"
                    zoneKind="field"
                    isSelected={inspected?.kind === 'DIVINE_INTERVENTION'}
                    isLanding={landingZoneKeys.includes('field')}
                    isFlightHidden={hiddenFlightZones.includes('field')}
                    clashLinkNumber={clashLinkByZone['field'] ?? null}
                    onMouseEnter={() =>
                      setHoveredCard({ kind: 'DIVINE_INTERVENTION' })
                    }
                    onMouseLeave={() => setHoveredCard(null)}
                    onClick={() => {
                      if (inspected?.kind === 'DIVINE_INTERVENTION' && !drawerOpen) {
                        clearSelection();
                      } else {
                        setInspected({ kind: 'DIVINE_INTERVENTION' });
                        setDrawerOpen(false);
                      }
                    }}
                  />
                ) : (
                  <div
                    title={affinityCycleTitle}
                    className="flex flex-col items-center justify-center gap-0.5 text-center"
                  >
                    <div className="text-[10px] text-teal-400/45">✦</div>
                    <span className="text-[6px] font-extrabold uppercase tracking-wider text-teal-300/55">
                      Field
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* === MIDLINE DIVIDER + FLAT PHASE BAR (In-flow between the two 5×2 grids; zero card overlap) === */}
            <div
              className={`relative z-20 flex items-center justify-center ${
                isCompactHeight ? 'my-1' : 'my-1.5'
              }`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/2 h-[1.5px] -translate-y-1/2"
                style={{
                  background:
                    'linear-gradient(90deg, transparent, color-mix(in srgb, var(--yiny-midline-glow) 55%, transparent), transparent)',
                }}
              />
              <div className="w-full">
                <PhaseBar
                  state={state}
                  compact={isCompactHeight}
                  isAiTurn={isVsAi && state.activePlayer === aiPlayerId}
                  targetingBannerText={targetingBannerText}
                  onCancelTargeting={() => setTargeting(null)}
                  onDrawCard={() =>
                    runAction({ type: 'DRAW_CARD', playerId: state.activePlayer })
                  }
                  onEnterCombat={() =>
                    runAction({
                      type: 'ENTER_COMBAT',
                      playerId: state.activePlayer,
                    })
                  }
                  onEndTurn={() =>
                    runAction({ type: 'END_TURN', playerId: state.activePlayer })
                  }
                  onOpenLog={() => setLogOpen(true)}
                />
              </div>
            </div>

            {/* === PLAYER HALF: EQUAL 5×2 ZONE GRID (10 identical zones, mirrored) === */}
            <div
              className={`relative z-10 grid w-full grid-cols-5 grid-rows-2 ${
                isCompactHeight ? 'gap-1' : 'gap-1.5'
              }`}
            >
              {/* ROW 1: PLAYER FRONTLINE [Player Field] [Player U1, U2, U3] [Player Discard + Void] */}
              <div
                data-zone-key={
                  playerOwnsField || !state.divineIntervention
                    ? 'field'
                    : `divine-${bottomPlayerId}`
                }
                className="flex aspect-[4/5] w-full items-center justify-center rounded-md border border-teal-400/35 bg-teal-950/20 shadow-inner"
              >
                {playerOwnsField && state.divineIntervention ? (
                  <CardTile
                    cardId={state.divineIntervention.instance.cardId}
                    variant="field"
                    zoneKind="field"
                    isSelected={inspected?.kind === 'DIVINE_INTERVENTION'}
                    isLanding={landingZoneKeys.includes('field')}
                    isFlightHidden={hiddenFlightZones.includes('field')}
                    clashLinkNumber={clashLinkByZone['field'] ?? null}
                    onMouseEnter={() =>
                      setHoveredCard({ kind: 'DIVINE_INTERVENTION' })
                    }
                    onMouseLeave={() => setHoveredCard(null)}
                    onClick={() => {
                      if (inspected?.kind === 'DIVINE_INTERVENTION' && !drawerOpen) {
                        clearSelection();
                      } else {
                        setInspected({ kind: 'DIVINE_INTERVENTION' });
                        setDrawerOpen(false);
                      }
                    }}
                  />
                ) : (
                  <div className="text-center">
                    <div className="text-[10px] text-teal-400/50">✦</div>
                    <div className="text-[6px] font-extrabold uppercase tracking-wider text-teal-300/60">
                      Field
                    </div>
                  </div>
                )}
              </div>

              {playerSlotOrder.map((slot) => {
                const zoneKey = `deploy-${bottomPlayerId}-${slot}`;
                const liveUnit = bottomPlayer.deploymentZones[slot];
                const ghost = ghostUnits[zoneKey];
                const useGhost = Boolean(ghost && (ghost.overrideLive || !liveUnit));
                const unit = useGhost ? ghost!.unit : liveUnit;
                const stats = useGhost
                  ? ghost!.stats
                  : liveUnit
                    ? getEffectiveStats(state, bottomPlayerId, slot)
                    : null;
                const targetable = isDeploymentSlotTargetable(
                  bottomPlayerId,
                  slot,
                );
                const selectedTarget =
                  targeting?.kind === 'PROMOTE_SACRIFICES' &&
                  targeting.selectedSacrifices.includes(slot);
                const hasReadyActiveEffect = (() => {
                  if (
                    state.phase !== 'ACTION' ||
                    !liveUnit ||
                    !liveUnit.faceUp
                  ) {
                    return false;
                  }
                  const c = activeUniverse.getCardById(liveUnit.instance.cardId);
                  if (
                    !c ||
                    (c.category !== 'Special Unit' &&
                      c.category !== 'Evolved Unit') ||
                    c.subtype !== 'Active (Once per turn)'
                  ) {
                    return false;
                  }
                  const eff = getActiveUnitEffectTargets(
                    state,
                    bottomPlayerId,
                    slot,
                  );
                  return Boolean(eff.canActivate ?? eff.eligible.length > 0);
                })();
                const canActNow =
                  !isAiControlling &&
                  !playbackQueueBusy &&
                  state.winner === null &&
                  state.pendingPrompt === null &&
                  state.clash === null &&
                  state.activePlayer === bottomPlayerId &&
                  liveUnit !== null &&
                  ((state.phase === 'COMBAT' &&
                    liveUnit.faceUp &&
                    liveUnit.stance === 'ATTACK' &&
                    !liveUnit.hasAttackedThisTurn) ||
                    (state.phase === 'ACTION' &&
                      (((!liveUnit.faceUp || liveUnit.stance === 'DEFENSE') &&
                        canSwitchStance(state, bottomPlayerId, slot)) ||
                        hasReadyActiveEffect)));

                return (
                  <div
                    key={`bot-deploy-${slot}`}
                    data-zone-key={zoneKey}
                    onClick={() =>
                      handleDeploymentSlotClick(bottomPlayerId, slot)
                    }
                    className={`flex aspect-[4/5] w-full items-center justify-center rounded-md transition ${
                      targetable
                        ? 'zone-legal-pulse cursor-pointer border-2 bg-cyan-950/30'
                        : 'stone-slot'
                    }`}
                  >
                    {unit ? (
                      <CardTile
                        cardId={unit.instance.cardId}
                        variant="field"
                        zoneKind="unit"
                        faceUp={unit.faceUp}
                        stance={unit.stance}
                        stats={stats}
                        hasRelic={(stats?.equippedRelicIds.length ?? 0) > 0}
                        hasAttacked={unit.hasAttackedThisTurn}
                        canActIndicator={canActNow}
                        isTetherHighlighted={isUnitTetherHighlighted(
                          bottomPlayerId,
                          slot,
                        )}
                        isTargetable={targetable}
                        isSelectedTarget={selectedTarget}
                        clashLinkNumber={clashLinkByZone[zoneKey] ?? null}
                        flipMode={
                          flipState?.zoneKey === zoneKey ? flipState.mode : null
                        }
                        isLanding={landingZoneKeys.includes(zoneKey)}
                        isFlightHidden={hiddenFlightZones.includes(zoneKey)}
                        isHitShaking={hitShakeKey === zoneKey}
                        lungeDirection={
                          lungeState?.zoneKey === zoneKey
                            ? lungeState.dir
                            : null
                        }
                        isSelected={
                          inspected?.kind === 'DEPLOYMENT' &&
                          inspected.playerId === bottomPlayerId &&
                          inspected.slot === slot
                        }
                        onMouseEnter={() =>
                          setHoveredCard({
                            kind: 'DEPLOYMENT',
                            playerId: bottomPlayerId,
                            slot,
                          })
                        }
                        onMouseLeave={() => setHoveredCard(null)}
                        onClick={() =>
                          handleDeploymentSlotClick(bottomPlayerId, slot)
                        }
                      />
                    ) : (
                      <span className="text-[7px] font-bold uppercase tracking-[0.2em] text-amber-200/25">
                        U{slot + 1}
                      </span>
                    )}
                  </div>
                );
              })}

              <CardStackSlot
                kind="fallen"
                count={bottomPlayer.fallenZone.length}
                topCardId={bottomFallenTopId}
                heightClass="aspect-[4/5]"
                label="Discard"
                title={`Open ${bottomPlayer.name}'s Discard Zone`}
                zoneKey={`fallen-${bottomPlayerId}`}
                voidCount={bottomPlayer.voidZone.length}
                voidBadgeSide="left"
                voidBadgeKey={`void-${bottomPlayerId}`}
                onOpenZone={() =>
                  setZoneBrowser({ zone: 'FALLEN', playerId: bottomPlayerId })
                }
                onOpenVoid={() =>
                  setZoneBrowser({ zone: 'VOID', playerId: bottomPlayerId })
                }
              />

              {/* ROW 2: PLAYER BACKROW [Player Evo] [Player S1, S2, S3] [Player Resv] */}
              <CardStackSlot
                kind="evolution"
                count={bottomPlayer.evolutionZone.length}
                heightClass="aspect-[4/5]"
                label="Evo"
                zoneKey={`evo-${bottomPlayerId}`}
                title={`Open ${bottomPlayer.name}'s Evolution Zone`}
                onOpenZone={() =>
                  setZoneBrowser({
                    zone: 'EVOLUTION',
                    playerId: bottomPlayerId,
                  })
                }
              />

              {playerSlotOrder.map((slot) => {
                const strat = bottomPlayer.strategyZones[slot];
                const targetable = isStrategySlotTargetable(
                  bottomPlayerId,
                  slot,
                );
                const zoneKey = `strat-${bottomPlayerId}-${slot}`;
                return (
                  <div
                    key={`bot-strat-${slot}`}
                    data-zone-key={zoneKey}
                    onClick={() =>
                      handleStrategySlotClick(bottomPlayerId, slot)
                    }
                    className={`flex aspect-[4/5] w-full items-center justify-center rounded-md transition ${
                      targetable
                        ? 'zone-legal-pulse cursor-pointer border-2 bg-cyan-950/30'
                        : 'stone-slot'
                    }`}
                  >
                    {strat ? (
                      <CardTile
                        cardId={strat.instance.cardId}
                        variant="field"
                        zoneKind="strategy"
                        faceUp={strat.faceUp}
                        isSameTurnLockedTrap={
                          !strat.faceUp && strat.setTurn >= state.turnNumber
                        }
                        isTetherHighlighted={isStrategyTetherHighlighted(
                          bottomPlayerId,
                          slot,
                        )}
                        isTargetable={targetable}
                        isLanding={landingZoneKeys.includes(zoneKey)}
                        isFlightHidden={hiddenFlightZones.includes(zoneKey)}
                        clashLinkNumber={clashLinkByZone[zoneKey] ?? null}
                        isSelected={
                          inspected?.kind === 'STRATEGY' &&
                          inspected.playerId === bottomPlayerId &&
                          inspected.slot === slot
                        }
                        onMouseEnter={() =>
                          setHoveredCard({
                            kind: 'STRATEGY',
                            playerId: bottomPlayerId,
                            slot,
                          })
                        }
                        onMouseLeave={() => setHoveredCard(null)}
                        onClick={() =>
                          handleStrategySlotClick(bottomPlayerId, slot)
                        }
                      />
                    ) : (
                      <span className="text-[7px] font-bold uppercase tracking-[0.2em] text-amber-200/20">
                        S{slot + 1}
                      </span>
                    )}
                  </div>
                );
              })}

              <CardStackSlot
                kind="reserve"
                count={bottomPlayer.reserveZone.length}
                heightClass="aspect-[4/5]"
                label="Resv"
                zoneKey={`reserve-${bottomPlayerId}`}
                shuffleTick={reserveShuffleTick[bottomPlayerId]}
                title={`${bottomPlayer.name}'s Reserve Zone (${bottomPlayer.reserveZone.length} cards)`}
              />
            </div>
          </div>
        </div>

        {/* === COMPACT LANDSCAPE HAND DOCK (Actions unified in Right PersistentCardInspector — zero mat/hand overlap) === */}
        <section className="yiny-hand-dock relative flex shrink-0 flex-col justify-end border-t border-amber-500/20 bg-gradient-to-t from-[#03050a] via-[#060912] to-[#0a0f1c]/95 px-2 pb-1">
          {/* Responsive Overlapping Horizontal Hand Fan */}
          <div
            data-hand-anchor="bottom"
            className="hand-scroll flex h-full items-end justify-center overflow-x-auto overflow-y-hidden px-2 pb-0.5 pt-2 [@media(max-height:480px)]:pt-1"
          >
            {bottomPlayer.hand.length === 0 ? (
              <div className="flex h-[54px] w-full max-w-sm items-center justify-center rounded-lg border border-dashed border-slate-800 text-[11px] text-slate-600">
                Hand is empty
              </div>
            ) : (
              <div className="flex items-end">
                {bottomPlayer.hand.map((inst, idx) => {
                  const isLifted =
                    inspected?.kind === 'HAND' &&
                    inspected.instance.instanceId === inst.instanceId;
                  const isIncomingFlight = hiddenFlightHandIds.includes(
                    inst.instanceId,
                  );
                  const count = bottomPlayer.hand.length;
                  const mid = (count - 1) / 2;
                  const fanAngle = isLifted ? 0 : (idx - mid) * 1.8;
                  const overlapCls =
                    count >= 7
                      ? '-ml-4 first:ml-0'
                      : count >= 5
                        ? '-ml-2.5 first:ml-0'
                        : count >= 4
                          ? '-ml-1 first:ml-0'
                          : 'ml-1 first:ml-0';
                  return (
                    <div
                      key={inst.instanceId}
                      data-hand-instance-id={inst.instanceId}
                      style={{
                        transform: `rotate(${fanAngle}deg)`,
                        zIndex: isLifted ? 30 : idx + 1,
                      }}
                      className={`relative transition-all duration-200 ease-out motion-reduce:transition-none ${overlapCls} ${
                        isIncomingFlight
                          ? 'pointer-events-none opacity-0'
                          : 'hand-card-enter'
                      }`}
                    >
                      <CardTile
                        cardId={inst.cardId}
                        variant="hand"
                        isLifted={isLifted}
                        isSelected={isLifted}
                        onMouseEnter={() =>
                          setHoveredCard({
                            kind: 'HAND',
                            playerId: bottomPlayerId,
                            instance: inst,
                          })
                        }
                        onMouseLeave={() => setHoveredCard(null)}
                        onClick={() => {
                          setTargeting(null);
                          if (isLifted && !drawerOpen) {
                            clearSelection();
                          } else {
                            setInspected({
                              kind: 'HAND',
                              playerId: bottomPlayerId,
                              instance: inst,
                            });
                            setDrawerOpen(false);
                          }
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* =====================================================================
          RIGHT COLUMN (26%): Always-Visible Persistent Card Inspector
         ===================================================================== */}
      <div
        data-battle-col="right"
        className="relative z-20 h-full min-h-0 min-w-0 overflow-hidden"
      >
        <PersistentCardInspector
          state={state}
          viewingPlayer={bottomPlayerId}
          hovered={hoveredCard}
          locked={inspected}
          actions={floatingActions}
          compact={isCompactHeight}
          onOpenFullDrawer={() => setDrawerOpen(true)}
          onClearLock={clearSelection}
        />
      </div>

      {/* === FULL INSPECT DRAWER (Opened via PersistentCardInspector's Details button or ZoneBrowser) === */}
      {drawerOpen && (
        <CardInspectorDrawer
          state={state}
          viewingPlayer={bottomPlayerId}
          isVsAi={isVsAi}
          inspected={inspected}
          onClose={clearSelection}
          {...actionCallbacks}
        />
      )}

      {showHumanPromptModal && (
        <ClashModal
          state={state}
          onActivateTrap={(strategySlot) => {
            if (state.pendingPrompt?.type === 'CLASH_RESPONSE') {
              runAction({
                type: 'ACTIVATE_TRAP',
                playerId: state.pendingPrompt.playerId,
                strategySlot,
              });
            }
          }}
          onPassClash={() => {
            if (state.pendingPrompt?.type === 'CLASH_RESPONSE') {
              runAction({
                type: 'PASS_CLASH',
                playerId: state.pendingPrompt.playerId,
              });
            }
          }}
        />
      )}

      {showHumanPromptModal && (
        <PromptModal
          state={state}
          onResolveSelection={(payload) => {
            if (state.pendingPrompt) {
              runAction({
                type: 'RESOLVE_PROMPT',
                playerId: state.pendingPrompt.playerId,
                ...payload,
              });
            }
          }}
        />
      )}

      {targeting?.kind === 'EVOLVE_SELECT' && (
        <EvolutionModal
          state={state}
          playerId={targeting.playerId}
          onConfirm={(payload) =>
            runAction({
              type: 'ACTIVATE_SPELL',
              playerId: targeting.playerId,
              handInstanceId: targeting.handInstanceId,
              ...payload,
            })
          }
          onCancel={() => setTargeting(null)}
        />
      )}

      {pendingAttack && (
        <CombatPreviewModal
          state={state}
          playerId={pendingAttack.playerId}
          attackerSlot={pendingAttack.attackerSlot}
          targetSlot={pendingAttack.targetSlot}
          onConfirm={() =>
            runAction({
              type: 'DECLARE_ATTACK',
              playerId: pendingAttack.playerId,
              attackerSlot: pendingAttack.attackerSlot,
              targetSlot: pendingAttack.targetSlot,
            })
          }
          onCancel={() => setPendingAttack(null)}
        />
      )}

      <ZoneBrowserModal
        state={state}
        browser={zoneBrowser}
        onClose={() => setZoneBrowser(null)}
        onInspectCard={(zone, playerId, instance) => {
          setInspected({ kind: zone, playerId, instance });
          setDrawerOpen(true);
        }}
      />

      <BattleLogDrawer
        open={logOpen}
        events={state.log}
        onClose={() => setLogOpen(false)}
      />

      {/* In-Battle Codex Overlay Modal (opened from ☰ Pause Menu) */}
      {codexModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative flex h-[90%] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-400/50 bg-[#070b15] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-4 py-2">
              <span className="text-xs font-black uppercase tracking-[0.18em] text-amber-300">
                Codex &amp; Quick Rules
              </span>
              <button
                type="button"
                onClick={() => setCodexModalOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:text-white"
              >
                Close ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <CodexRulesView />
            </div>
          </div>
        </div>
      )}

      {/* Blind Opponent Discard Reveal Modal */}
      {blindDiscardReveal && (
        <div
          data-blind-discard-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,580px)] overflow-y-auto rounded-2xl border border-pink-400/70 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-4 shadow-[0_0_35px_rgba(236,72,153,0.35)] [@media(max-height:480px)]:p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-widest text-pink-300">
              ❖ Blind Discard Revealed
            </p>
            <h3 className="mt-1 text-base font-extrabold text-white">
              Sent to {blindDiscardReveal.targetPlayerName}&apos;s Discard Zone
            </h3>
            <div className="mt-3 space-y-2">
              {blindDiscardReveal.cards.map((c, idx) => {
                const card = activeUniverse.requireCardById(c.cardId);
                return (
                  <div
                    key={`${c.cardId}-${idx}`}
                    className="rounded-xl border border-pink-500/40 bg-slate-900/90 p-3 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-amber-200">
                        {card.name}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                        {activeUniverse.formatCategory(card.category)}
                      </span>
                    </div>
                    {isUnitCard(card) && (
                      <div className="mt-1 flex items-center gap-1.5 font-mono text-xs font-bold text-slate-300">
                        <LevelCrest level={card.level} compact />
                        <span>
                          {activeUniverse.getAffinityLabel(card.affinityIndex)} • ATK {card.atk} / DEF {card.def}
                        </span>
                      </div>
                    )}
                    <p className="mt-1.5 text-[11px] leading-snug text-slate-300">
                      {activeUniverse.formatCardText(card)}
                    </p>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setBlindDiscardReveal(null)}
              className="mt-4 w-full rounded-xl bg-pink-600 py-2 text-xs font-extrabold text-white hover:bg-pink-500"
            >
              Continue
            </button>
          </div>
        </div>
      )}

      {/* Match Setup Modal */}
      <MatchSetupModal
        open={setupOpen}
        initialConfig={resolvedHubConfig}
        savedDecks={savedDecks}
        canResume={hasStartedMatch}
        onStart={handleStartConfiguredMatch}
        onOpenDeckEditor={() => {
          setSavedDecks(loadCustomDecks());
          setSetupOpen(false);
          setScreen('HUB');
          setActiveHubNav('DECKS');
        }}
        onOpenMultiverseHub={() => setHubOpen(true)}
        onClose={() => setSetupOpen(false)}
      />

      {/* Multiverse Hub Modal */}
      <MultiverseHubModal
        open={hubOpen}
        matchInProgress={hasStartedMatch && state.winner === null}
        onClose={() => setHubOpen(false)}
        onUniverseSwitched={handleUniverseSwitched}
      />

      {/* Victory / Rematch Overlay (waits cleanly for Event Presentation Queue + Lethal beat to finish) */}
      {state.winner !== null && !setupOpen && !playbackQueueBusy && (
        <div
          data-victory-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
        >
          <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(90vw,500px)] overflow-y-auto rounded-2xl border border-amber-400/70 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-6 text-center shadow-[0_0_50px_rgba(251,191,36,0.35)] [@media(max-height:480px)]:p-4">
            <div className="text-3xl [@media(max-height:480px)]:text-2xl">🏆</div>
            <p className="mt-2 text-xs font-bold uppercase tracking-widest text-amber-300 [@media(max-height:480px)]:mt-1">
              {state.winReason === 'DECK_OUT'
                ? 'Deck-Out Victory'
                : 'Match Complete'}
            </p>
            <h2 className="mt-1 text-xl font-black text-white [@media(max-height:480px)]:text-lg">
              {state.winner === 'DRAW'
                ? 'Draw Match'
                : `${state.players[state.winner].name} Wins!`}
            </h2>
            <div className="mt-3 flex justify-center gap-4 font-mono text-xs text-slate-300 [@media(max-height:480px)]:mt-2">
              <span>P1: {state.players[0].hp.toLocaleString()} HP</span>
              <span>•</span>
              <span>P2: {state.players[1].hp.toLocaleString()} HP</span>
            </div>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row [@media(max-height:480px)]:mt-3">
              <button
                type="button"
                onClick={handleQuickRematch}
                className="flex-1 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 py-2.5 text-sm font-extrabold text-white shadow hover:from-amber-500 hover:to-orange-500"
              >
                Rematch
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavedDecks(loadCustomDecks());
                  setScreen('HUB');
                  setActiveHubNav('PLAY');
                }}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-bold text-slate-300 hover:text-white"
              >
                Hub / Setup
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavedDecks(loadCustomDecks());
                  setScreen('HUB');
                  setActiveHubNav('DECKS');
                }}
                className="flex-1 rounded-xl border border-violet-400/60 bg-violet-950/70 py-2 text-xs font-extrabold text-violet-100 hover:bg-violet-900/80"
              >
                Deck Editor
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

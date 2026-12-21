import { useEffect, useMemo, useRef, useState } from 'react';
import { chooseBotAction, describeBotAction } from '../ai';
import {
  STARTER_DECKS,
  affinityIndexToElement,
  getEffectById,
  getStarterDeckById,
  isUnitCard,
  requireCardById,
  type AffinityIndex,
  type StarterDeckDefinition,
} from '../data';
import {
  loadCustomDecks,
  type CustomDeck,
  type DeckSelectionRef,
} from '../decks';
import {
  EngineError,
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
import { AmbientFxLayer } from './components/AmbientFxLayer';
import { ElementIcon, LevelCrest } from './components/CardIcons';
import {
  CardInspectorDrawer,
  buildContextualCardActions,
} from './components/CardInspectorDrawer';
import { CardStackSlot } from './components/CardStackSlot';
import { CardTile } from './components/CardTile';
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
import { FloatingCardInspector } from './components/FloatingCardInspector';
import {
  MatchSetupModal,
  type MatchConfig,
} from './components/MatchSetupModal';
import { MultiverseHubModal } from './components/MultiverseHubModal';
import { MuteToggleButton } from './components/MuteToggleButton';
import { PhaseBar } from './components/PhaseBar';
import { EvolutionModal, PromptModal } from './components/PromptModal';
import { RelicTetherOverlay } from './components/RelicTetherOverlay';
import { VfxOverlay, type VfxItem } from './components/VfxOverlay';
import { BattleLogDrawer, ZoneBrowserModal } from './components/ZoneBrowserModal';
import { useUniverse } from './context/UniverseContext';
import { DeckEditorApp } from './deck-editor/DeckEditorApp';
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

const AI_STEP_DELAY_MS = 550;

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
  const { activeUniverse, activeOverrideId } = useUniverse();
  const [screen, setScreen] = useState<'BATTLE' | 'DECK_EDITOR'>('BATTLE');
  const [savedDecks, setSavedDecks] = useState<CustomDeck[]>(() =>
    loadCustomDecks(),
  );
  const [config, setConfig] = useState<MatchConfig>(DEFAULT_CONFIG);
  const [setupOpen, setSetupOpen] = useState<boolean>(true);
  const [hubOpen, setHubOpen] = useState<boolean>(false);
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
  const [revealBanner, setRevealBanner] = useState<{
    cardName: string;
    subtype: string;
    text: string;
    activatesOnFlip: boolean;
  } | null>(null);
  const [blindDiscardReveal, setBlindDiscardReveal] = useState<{
    targetPlayerName: string;
    cards: Array<{ cardId: string; cardName: string }>;
  } | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  // Selection vs. full Inspector Drawer (tapping lifts card + opens anchored FloatingCardInspector + floating pills)
  const [inspected, setInspected] = useState<InspectedLocation | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [targeting, setTargeting] = useState<TargetingMode>(null);
  const [pendingAttack, setPendingAttack] =
    useState<PendingAttackConfirmation | null>(null);
  const [zoneBrowser, setZoneBrowser] = useState<ZoneBrowserState | null>(null);
  const [logOpen, setLogOpen] = useState<boolean>(false);

  // Kinetic Visual Feedback States
  const [phaseSliceBanner, setPhaseSliceBanner] = useState<{
    id: number;
    title: string;
    subtitle: string;
    tone: 'turn-you' | 'turn-enemy' | 'combat';
  } | null>(null);
  const [transientArrow, setTransientArrow] =
    useState<CombatArrowTarget | null>(null);
  const [flippingZoneKey, setFlippingZoneKey] = useState<string | null>(null);
  const [hitShakeKey, setHitShakeKey] = useState<string | null>(null);
  const [damagePopups, setDamagePopups] = useState<
    Record<PlayerId, DamagePopupItem[]>
  >({ 0: [], 1: [] });
  const [resolvingClashPulse, setResolvingClashPulse] = useState<
    Record<string, number>
  >({});
  const [vfxItems, setVfxItems] = useState<VfxItem[]>([]);
  const [lungeState, setLungeState] = useState<{
    zoneKey: string;
    dir: 'up' | 'down';
  } | null>(null);
  const [lethalShaking, setLethalShaking] = useState<boolean>(false);
  const [victoryDelayActive, setVictoryDelayActive] = useState<boolean>(false);

  const popupIdRef = useRef<number>(1);
  const sliceIdRef = useRef<number>(1);
  const vfxIdRef = useRef<number>(1);
  const prevClashStackRef = useRef<Array<{ zoneKey: string; linkNum: number }>>(
    [],
  );

  const shellRef = useRef<HTMLDivElement | null>(null);
  const tableContainerRef = useRef<HTMLDivElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);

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
    isVsAi &&
    !setupOpen &&
    state.winner === null &&
    controllingPlayer === aiPlayerId;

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

  const showAiActionBanner = (msg: string) => {
    setAiToast(msg);
    window.setTimeout(() => {
      setAiToast((curr) => (curr === msg ? null : curr));
    }, 2200);
  };

  const triggerPhaseSlice = (
    title: string,
    subtitle: string,
    tone: 'turn-you' | 'turn-enemy' | 'combat',
  ) => {
    const id = ++sliceIdRef.current;
    setPhaseSliceBanner({ id, title, subtitle, tone });
    window.setTimeout(() => {
      setPhaseSliceBanner((curr) => (curr?.id === id ? null : curr));
    }, 700);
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
    window.setTimeout(() => {
      setDamagePopups((prev) => ({
        ...prev,
        [playerId]: prev[playerId].filter((p) => p.id !== id),
      }));
    }, 950);
  };

  const triggerHitShake = (zoneKey: string) => {
    setHitShakeKey(zoneKey);
    window.setTimeout(() => {
      setHitShakeKey((curr) => (curr === zoneKey ? null : curr));
    }, 240);
  };

  const spawnVfx = (
    item:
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
      | Omit<Extract<VfxItem, { kind: 'LETHAL_FLASH' }>, 'id'>,
    durationMs = 360,
  ) => {
    const id = ++vfxIdRef.current;
    const entry = { ...item, id } as VfxItem;
    setVfxItems((prev) => [...prev, entry]);
    window.setTimeout(() => {
      setVfxItems((prev) => prev.filter((v) => v.id !== id));
    }, durationMs);
  };

  // Track active Clash links and pulse them in reverse LIFO order as the stack unwinds
  useEffect(() => {
    if (state.clash && state.clash.stack.length > 0) {
      const captured: Array<{ zoneKey: string; linkNum: number }> = [];
      state.clash.stack.forEach((link, idx) => {
        const key = resolveClashLinkZoneKey(
          state,
          link.controller,
          link.instance.instanceId,
        );
        if (key) {
          captured.push({ zoneKey: key, linkNum: idx + 1 });
        }
      });
      prevClashStackRef.current = captured;
      return;
    }

    if (!state.clash && prevClashStackRef.current.length > 0) {
      const toPulse = [...prevClashStackRef.current].reverse(); // LIFO order: N -> 1
      prevClashStackRef.current = [];
      const timers: number[] = [];

      toPulse.forEach((entry, stepIdx) => {
        const tStart = window.setTimeout(() => {
          setResolvingClashPulse({ [entry.zoneKey]: entry.linkNum });
        }, stepIdx * 210);
        timers.push(tStart);
      });
      const tEnd = window.setTimeout(() => {
        setResolvingClashPulse({});
      }, toPulse.length * 210 + 260);
      timers.push(tEnd);

      return () => {
        timers.forEach((t) => window.clearTimeout(t));
      };
    }
  }, [state]);

  const applyEventsFeedback = (
    prevState: GameState,
    prevLogLen: number,
    next: GameState,
    aiActionSummary?: string,
  ) => {
    const newEvents = next.log.slice(prevLogLen);

    if (aiActionSummary) {
      showAiActionBanner(aiActionSummary);
    }

    // 1. Phase & Turn Slice Banners + Soft Phase Bell
    const turnStarted = newEvents.find((ev) => ev.type === 'TURN_STARTED');
    if (turnStarted && turnStarted.actor !== undefined) {
      playSfx('phaseShift');
      const actor = turnStarted.actor;
      if (isVsAi) {
        const isYourTurn = actor === humanPlayerId;
        triggerPhaseSlice(
          isYourTurn ? 'YOUR TURN' : 'ENEMY TURN',
          `Turn ${next.turnNumber}`,
          isYourTurn ? 'turn-you' : 'turn-enemy',
        );
      } else {
        triggerPhaseSlice(
          `${next.players[actor].name.toUpperCase()}`,
          `Turn ${next.turnNumber}`,
          actor === 0 ? 'turn-you' : 'turn-enemy',
        );
      }
    } else if (prevState.phase !== 'COMBAT' && next.phase === 'COMBAT') {
      playSfx('phaseShift');
      triggerPhaseSlice(
        'COMBAT PHASE',
        'Break +300 • Fortify +500',
        'combat',
      );
    }

    // 1b. Core Action SFX & Tiered Entry / Trap / Negate VFX
    let playedSfxDraw = false;
    for (const ev of newEvents) {
      switch (ev.type) {
        case 'DRAW_CARD':
          if (!playedSfxDraw) {
            playSfx('draw');
            playedSfxDraw = true;
          }
          break;
        case 'UNIT_DEPLOYED':
          playSfx('deploy');
          triggerHaptic('light');
          break;
        case 'UNIT_CONCEALED':
          playSfx('conceal');
          break;
        case 'TRAP_SET':
          playSfx('setTrap');
          break;
        case 'UNIT_PROMOTED': {
          playSfx('promote');
          triggerHaptic('light');
          if (ev.actor !== undefined && ev.details?.slot !== undefined) {
            spawnVfx(
              {
                kind: 'PROMOTE_CONVERGE',
                targetKey: `deploy-${ev.actor}-${ev.details.slot}`,
              },
              380,
            );
          }
          break;
        }
        case 'UNIT_EVOLVED': {
          playSfx('evolve');
          triggerHaptic('hit');
          if (ev.actor !== undefined && ev.details?.slot !== undefined) {
            spawnVfx(
              {
                kind: 'EVOLVE_VORTEX',
                targetKey: `deploy-${ev.actor}-${ev.details.slot}`,
              },
              460,
            );
          }
          break;
        }
        case 'STANCE_SWITCHED':
        case 'UNIT_FLIPPED_MANUAL':
          playSfx('stanceSwitch');
          break;
        case 'SPELL_ACTIVATED':
          playSfx('spellCast');
          break;
        case 'RELIC_EQUIPPED':
          playSfx('relicEquip');
          triggerHaptic('light');
          break;
        case 'DIVINE_INTERVENTION_ACTIVATED':
        case 'DIVINE_INTERVENTION_ACTIVE':
          playSfx('fieldCast');
          break;
        case 'TRAP_ACTIVATED': {
          const subtype = String(ev.details?.subtype ?? '');
          if (subtype === 'Counter') {
            playSfx('trapCounter');
            triggerHaptic('hit');
          } else {
            playSfx('trapSnare');
            triggerHaptic('light');
            if (ev.actor !== undefined) {
              for (const s of [0, 1, 2] as const) {
                const prevSt = prevState.players[ev.actor].strategyZones[s];
                const nextSt = next.players[ev.actor].strategyZones[s];
                if (prevSt && !prevSt.faceUp && (!nextSt || nextSt.faceUp)) {
                  spawnVfx(
                    { kind: 'SNARE_RING', targetKey: `strat-${ev.actor}-${s}` },
                    360,
                  );
                  break;
                }
              }
            }
          }
          break;
        }
        case 'CLASH_CANCELED': {
          const canceledId = String(ev.details?.canceledLinkId ?? '');
          const prevLink = prevState.clash?.stack.find(
            (l) => l.id === canceledId,
          );
          if (prevLink) {
            const targetKey =
              prevLink.strategySlot !== null
                ? `strat-${prevLink.controller}-${prevLink.strategySlot}`
                : 'field';
            spawnVfx({ kind: 'COUNTER_SHATTER', targetKey }, 400);
          }
          break;
        }
        case 'CARD_DISCARDED':
          playSfx('discard');
          break;
        case 'UNIT_TO_FALLEN': {
          const cause = String(ev.details?.cause ?? '');
          const instId = String(ev.details?.instanceId ?? '');
          const actor = ev.actor;
          if (actor !== undefined && instId) {
            let prevSlot: ZoneSlotIndex | null = null;
            let unitEl = null;
            for (const s of [0, 1, 2] as const) {
              const u = prevState.players[actor].deploymentZones[s];
              if (u && u.instance.instanceId === instId) {
                prevSlot = s;
                const c = requireCardById(u.instance.cardId);
                unitEl = isUnitCard(c) ? affinityIndexToElement(c.affinityIndex) : null;
                break;
              }
            }
            if (prevSlot !== null) {
              const lowerCause = cause.toLowerCase();
              const isNonDestruction =
                lowerCause.startsWith('sacrificed') ||
                lowerCause.startsWith('evolution material');
              if (isNonDestruction) {
                spawnVfx(
                  {
                    kind: 'FALLEN_FADE',
                    fromKey: `deploy-${actor}-${prevSlot}`,
                    toKey: `fallen-${actor}`,
                  },
                  300,
                );
              } else {
                playSfx('destroyExplosion');
                triggerHaptic('explode');
                spawnVfx(
                  {
                    kind: 'DESTROY_EXPLOSION',
                    targetKey: `deploy-${actor}-${prevSlot}`,
                    element: unitEl,
                  },
                  340,
                );
              }
            }
          }
          break;
        }
        case 'RELIC_SENT_TO_FALLEN': {
          const relicInstId = String(ev.details?.instanceId ?? '');
          if (relicInstId) {
            outer: for (const rOwner of [0, 1] as const) {
              for (const rSlot of [0, 1, 2] as const) {
                const st = prevState.players[rOwner].strategyZones[rSlot];
                if (
                  st &&
                  st.instance.instanceId === relicInstId &&
                  st.equippedToInstanceId
                ) {
                  const uInstId = st.equippedToInstanceId;
                  for (const uOwner of [0, 1] as const) {
                    for (const uSlot of [0, 1, 2] as const) {
                      const u = prevState.players[uOwner].deploymentZones[uSlot];
                      if (u && u.instance.instanceId === uInstId) {
                        const fromKey = `deploy-${uOwner}-${uSlot}`;
                        const toKey = `strat-${rOwner}-${rSlot}`;
                        window.setTimeout(() => {
                          spawnVfx({ kind: 'RELIC_SNAP', fromKey, toKey }, 280);
                        }, 100);
                        break outer;
                      }
                    }
                  }
                }
              }
            }
          }
          break;
        }
      }
    }

    // Check Void Zone growth (exile shimmer)
    for (const pId of [0, 1] as const) {
      if (
        next.players[pId].voidZone.length >
        prevState.players[pId].voidZone.length
      ) {
        playSfx('exile');
      }
    }

    // 2. Attack Arrow + Attack Lunge + Element-Tuned Slash SFX
    const attackDecl = newEvents.find((ev) => ev.type === 'ATTACK_DECLARED');
    let attackerElement = null;
    if (attackDecl && attackDecl.actor !== undefined) {
      const atkPlayer = attackDecl.actor;
      const defPlayer = opponentId(atkPlayer);
      const atkSlot = attackDecl.details?.attackerSlot as
        | ZoneSlotIndex
        | undefined;
      const tgtSlot =
        (attackDecl.details?.targetSlot as ZoneSlotIndex | null | undefined) ??
        null;
      if (atkSlot !== undefined) {
        const atkUnit =
          prevState.players[atkPlayer].deploymentZones[atkSlot] ??
          next.players[atkPlayer].deploymentZones[atkSlot];
        if (atkUnit) {
          const atkCard = requireCardById(atkUnit.instance.cardId);
          attackerElement = isUnitCard(atkCard) ? affinityIndexToElement(atkCard.affinityIndex) : null;
        }

        const lungeKey = `deploy-${atkPlayer}-${atkSlot}`;
        const lungeDir: 'up' | 'down' =
          atkPlayer === bottomPlayerId ? 'up' : 'down';
        setLungeState({ zoneKey: lungeKey, dir: lungeDir });
        window.setTimeout(() => {
          setLungeState((curr) => (curr?.zoneKey === lungeKey ? null : curr));
        }, 250);

        playSfx('attackSlash', { element: attackerElement });

        const arrowObj: CombatArrowTarget = {
          fromKey: lungeKey,
          toKey:
            tgtSlot !== null
              ? `deploy-${defPlayer}-${tgtSlot}`
              : `commander-hp-${defPlayer}`,
          isDirect: tgtSlot === null,
        };
        setTransientArrow(arrowObj);
        window.setTimeout(() => {
          setTransientArrow((curr) => (curr === arrowObj ? null : curr));
        }, 440);
      }
    }

    // 3. Concealed Unit 3D Flip Animation
    const flipEv = newEvents.find((ev) => ev.type === 'CONCEALED_FLIPPED');
    if (
      flipEv &&
      flipEv.actor !== undefined &&
      flipEv.details?.slot !== undefined
    ) {
      const flipKey = `deploy-${flipEv.actor}-${flipEv.details.slot}`;
      setFlippingZoneKey(flipKey);
      window.setTimeout(() => {
        setFlippingZoneKey((curr) => (curr === flipKey ? null : curr));
      }, 480);
    }

    // 4. Special Unit Reveal Banner (Gold-Edged Slide-In) + Alert Ping
    const revealEvent = newEvents.find(
      (ev) => ev.type === 'SPECIAL_UNIT_REVEALED',
    );
    if (revealEvent && revealEvent.details) {
      playSfx('specialReveal');
      const bannerData = {
        cardName: String(revealEvent.details.cardName ?? ''),
        subtype: String(revealEvent.details.subtype ?? ''),
        text: String(revealEvent.details.text ?? ''),
        activatesOnFlip: Boolean(revealEvent.details.activatesOnFlip),
      };
      setRevealBanner(bannerData);
      window.setTimeout(() => {
        setRevealBanner((curr) => (curr === bannerData ? null : curr));
      }, 2200);
    }

    // 5. Combat Hit Impact Shake + Break/Fortify/Open Flank Cues + Slash vs Blocked Spark
    const combatCalc = newEvents.find((ev) => ev.type === 'COMBAT_CALCULATED');
    if (combatCalc) {
      const atkPlayer =
        combatCalc.actor ?? prevState.combat?.attackerPlayer ?? bottomPlayerId;
      const defPlayer = opponentId(atkPlayer);
      const atkSlot =
        (attackDecl?.details?.attackerSlot as ZoneSlotIndex | undefined) ??
        prevState.combat?.attackerSlot;
      if (!attackerElement && atkSlot !== undefined) {
        const u = prevState.players[atkPlayer].deploymentZones[atkSlot];
        if (u) {
          const c = requireCardById(u.instance.cardId);
          attackerElement = isUnitCard(c) ? affinityIndexToElement(c.affinityIndex) : null;
        }
      }

      const targetSlotFromDecl =
        (attackDecl?.details?.targetSlot as ZoneSlotIndex | null | undefined) ??
        prevState.combat?.targetSlot ??
        null;
      const targetKey =
        targetSlotFromDecl !== null && targetSlotFromDecl !== undefined
          ? `deploy-${defPlayer}-${targetSlotFromDecl}`
          : `commander-hp-${defPlayer}`;

      const outcome = String(combatCalc.details?.outcome ?? 'NEUTRAL');
      const defenderDefeated = Boolean(combatCalc.details?.defenderDefeated);
      const defenderDamage = Number(combatCalc.details?.defenderDamage ?? 0);
      const hasPiercing = Boolean(combatCalc.details?.hasPiercing);

      if (outcome === 'BREAK') {
        playSfx('breakImpact');
        spawnVfx({ kind: 'BREAK_RING', targetKey }, 350);
        if (hasPiercing && defenderDamage > 0 && targetSlotFromDecl !== null) {
          spawnVfx(
            {
              kind: 'PIERCE_STREAK',
              fromKey: targetKey,
              toKey: `commander-hp-${defPlayer}`,
            },
            320,
          );
        }
      } else if (outcome === 'FORTIFY') {
        playSfx('fortifyRing');
        spawnVfx({ kind: 'FORTIFY_SHIELD', targetKey }, 360);
      } else if (outcome === 'OPEN_FLANK') {
        playSfx('openFlankCrack');
        spawnVfx({ kind: 'OPEN_FLANK_CRACK', targetKey }, 300);
      }

      const wasBlocked =
        targetSlotFromDecl !== null &&
        !defenderDefeated &&
        defenderDamage === 0;

      if (wasBlocked) {
        playSfx('attackBlocked');
        spawnVfx({ kind: 'BLOCKED_SPARK', targetKey }, 260);
      } else {
        triggerHitShake(targetKey);
        playSfx('damageHit');
        triggerHaptic('hit');
        spawnVfx(
          {
            kind: 'SLASH',
            targetKey,
            element: attackerElement,
            damageText:
              targetSlotFromDecl !== null && defenderDamage > 0
                ? `−${defenderDamage.toLocaleString()}`
                : undefined,
          },
          280,
        );
      }
    }

    // 6. Floating Damage & Cost Popups
    for (const ev of newEvents) {
      if (
        (ev.type === 'COMBAT_DAMAGE' ||
          ev.type === 'EFFECT_DAMAGE' ||
          ev.type === 'PAY_HP_COST') &&
        ev.actor !== undefined
      ) {
        const amount = Number(ev.details?.amount ?? 0);
        const kind =
          ev.type === 'COMBAT_DAMAGE'
            ? 'COMBAT'
            : ev.type === 'PAY_HP_COST'
              ? 'COST'
              : 'EFFECT';
        spawnDamagePopup(ev.actor, amount, kind);
        if (ev.type === 'EFFECT_DAMAGE') {
          playSfx('damageHit');
          triggerHaptic('hit');
          triggerHitShake(`commander-hp-${ev.actor}`);
        }
      }
    }

    // 7. Lethal Finisher (0 HP shake + wider flash + Victory/Defeat fanfare)
    if (prevState.winner === null && next.winner !== null) {
      if (next.winReason === 'HP_ZERO') {
        setLethalShaking(true);
        setVictoryDelayActive(true);
        spawnVfx({ kind: 'LETHAL_FLASH' }, 340);
        triggerHaptic('lethal');
        window.setTimeout(() => setLethalShaking(false), 270);
        window.setTimeout(() => setVictoryDelayActive(false), 300);
      }
      const playerWon = isVsAi
        ? next.winner === humanPlayerId
        : next.winner !== 'DRAW';
      window.setTimeout(() => {
        playSfx(playerWon ? 'victory' : 'defeat');
      }, 120);
    }

    // 8. Blind Discard Reveal Modal
    const blindDiscardEvents = newEvents.filter(
      (ev) => ev.type === 'CARD_DISCARDED' && ev.details?.blindReveal === true,
    );
    if (blindDiscardEvents.length > 0) {
      const targetPId = Number(
        blindDiscardEvents[0].details?.targetPlayerId ?? 0,
      ) as PlayerId;
      setBlindDiscardReveal({
        targetPlayerName: next.players[targetPId].name,
        cards: blindDiscardEvents.map((ev) => ({
          cardId: String(ev.details?.cardId ?? ''),
          cardName: String(ev.details?.cardName ?? ''),
        })),
      });
    }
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

      applyEventsFeedback(prevState, prevLogLen, next);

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

  // Paced AI Turn Execution (~550ms per action); pauses cleanly on human Trap Clash,
  // Blind Discard reveals, Special Unit reveal banners, and Deck Editor view!
  useEffect(() => {
    if (
      screen !== 'BATTLE' ||
      !isVsAi ||
      setupOpen ||
      state.winner !== null ||
      blindDiscardReveal !== null ||
      revealBanner !== null ||
      controllingPlayer !== aiPlayerId
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      try {
        const prevState = state;
        const aiAction = chooseBotAction(state, aiPlayerId);
        const summary = describeBotAction(state, aiAction);
        const prevLogLen = state.log.length;
        const next = dispatch(state, aiAction);
        setState(next);
        setTargeting(null);
        setPendingAttack(null);
        applyEventsFeedback(prevState, prevLogLen, next, summary);
      } catch (err) {
        showToast(
          err instanceof Error ? `AI error: ${err.message}` : 'AI error',
        );
      }
    }, AI_STEP_DELAY_MS);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    screen,
    isVsAi,
    setupOpen,
    state,
    controllingPlayer,
    aiPlayerId,
    blindDiscardReveal,
    revealBanner,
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
    setHasStartedMatch(true);
    clearSelection();
    setTargeting(null);
    setPendingAttack(null);
    setZoneBrowser(null);
    setErrorToast(null);
    setRevealBanner(null);
    setBlindDiscardReveal(null);
    setAiToast(null);
    setDamagePopups({ 0: [], 1: [] });
    setTransientArrow(null);
    setFlippingZoneKey(null);
    setHitShakeKey(null);
    setResolvingClashPulse({});
    setVfxItems([]);
    setLungeState(null);
    setLethalShaking(false);
    setVictoryDelayActive(false);
    prevClashStackRef.current = [];
    playSfx('phaseShift');

    if (nextConfig.mode === 'VS_AI') {
      const goesFirst = built.humanPlayerId === 0;
      triggerPhaseSlice(
        goesFirst ? 'YOUR TURN' : 'ENEMY TURN',
        'Turn 1 • Duel Start',
        goesFirst ? 'turn-you' : 'turn-enemy',
      );
    } else {
      triggerPhaseSlice(
        built.state.players[0].name.toUpperCase(),
        'Turn 1 • Hotseat Start',
        'turn-you',
      );
    }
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
    const latestDecks = loadCustomDecks();
    setSavedDecks(latestDecks);
    setHasStartedMatch(false);
    setSetupOpen(true);
    clearSelection();
    setTargeting(null);
    setPendingAttack(null);
    setZoneBrowser(null);
  };

  const tetherLayoutTick =
    state.log.length +
    (inspected ? 1000 : 0) +
    (targeting ? 2000 : 0) +
    (activeFieldCardId ? 3000 : 0);

  if (screen === 'DECK_EDITOR') {
    return (
      <DeckEditorApp
        onBackToBattle={(updatedDecks) => {
          setSavedDecks(updatedDecks);
          setScreen('BATTLE');
          setSetupOpen(true);
        }}
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-[#03050a] text-slate-100">
      {/* Centered Portrait Nexus Table (max-w-[430px], fills safe viewport) */}
      <div
        ref={shellRef}
        className={`relative flex h-full w-full max-w-[430px] flex-col overflow-hidden border-x bg-[#070a13] shadow-[0_0_65px_rgba(0,0,0,0.96)] transition-colors duration-500 ${lethalShaking ? 'vfx-lethal-shake' : ''}`}
        style={{
          borderColor:
            'color-mix(in srgb, var(--yiny-mat-border) 28%, transparent)',
        }}
      >
        {/* Top Mode & Control Bar */}
        <header className="z-20 flex shrink-0 items-center justify-between gap-1.5 border-b border-amber-500/25 bg-[#070b14]/95 px-2.5 py-1.5 backdrop-blur">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="text-xs font-black tracking-[0.22em] text-amber-300 drop-shadow">
              YINY
            </span>
            <button
              type="button"
              onClick={() => setHubOpen(true)}
              title={`Active Universe: ${activeUniverse.manifest.title} — Tap to open Multiverse Hub`}
              className="inline-flex min-w-0 items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[8px] font-extrabold text-slate-200 hover:border-amber-400/60"
            >
              <span
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: activeUniverse.theme.borderAccent }}
              />
              <span className="max-w-[68px] truncate">
                {activeUniverse.manifest.title}
              </span>
              {activeOverrideId && (
                <span className="rounded bg-fuchsia-600/80 px-1 text-[6.5px] font-black text-white">
                  DEV
                </span>
              )}
            </button>
          </div>

          {isVsAi ? (
            <div
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[9px] font-extrabold ${
                isAiControlling
                  ? 'border-amber-400/60 bg-amber-950/70 text-amber-200 animate-pulse'
                  : 'border-emerald-500/50 bg-emerald-950/50 text-emerald-200'
              }`}
            >
              <span>
                {state.winner !== null
                  ? 'Duel Complete'
                  : isAiControlling
                    ? 'AI Thinking…'
                    : state.pendingPrompt?.type === 'CLASH_RESPONSE'
                      ? '⚡ Your Trap Window!'
                      : 'Your Command'}
              </span>
            </div>
          ) : (
            /* Hotseat Commander Perspective Toggle */
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-0.5">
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
                    className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[9px] font-extrabold transition ${
                      isViewing
                        ? pId === 0
                          ? 'bg-cyan-600/80 text-white shadow'
                          : 'bg-orange-600/80 text-white shadow'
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
            </div>
          )}

          <div className="flex items-center gap-1">
            {!isVsAi && (
              <button
                type="button"
                onClick={() => setAutoFollowActive((v) => !v)}
                title="Toggle Auto-Swap view on turn/prompt change"
                className={`rounded border px-1.5 py-0.5 text-[8px] font-bold uppercase ${
                  autoFollowActive
                    ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                    : 'border-slate-700 bg-slate-900 text-slate-500'
                }`}
              >
                Auto
              </button>
            )}
            <MuteToggleButton />
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              title="Match Setup / Change Mode"
              className="rounded border border-amber-500/35 bg-slate-900 px-2 py-0.5 text-[9px] font-bold text-amber-100 hover:border-amber-400 hover:text-white"
            >
              Setup
            </button>
          </div>
        </header>

        {/* Combat & System Trigger Banners (strictly separate from card-inspect state) */}
        {errorToast && (
          <div className="pointer-events-none absolute inset-x-3 top-[52px] z-40 rounded-lg border border-rose-400/70 bg-rose-950/95 px-3 py-1.5 text-center text-[11px] font-bold text-rose-100 shadow-lg">
            ⚠ {errorToast}
          </div>
        )}
        {!errorToast && revealBanner && (
          <div className="effect-banner-slide pointer-events-none absolute inset-x-2.5 top-[52px] z-40 rounded-xl border-2 border-amber-300/85 bg-gradient-to-r from-[#2c1a05]/95 via-[#131726]/95 to-[#1f1035]/95 px-3 py-2 text-left shadow-[0_0_28px_rgba(251,191,36,0.45)] backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9.5px] font-black uppercase tracking-[0.14em] text-amber-300">
                ✦{' '}
                {revealBanner.activatesOnFlip
                  ? `${revealBanner.subtype.toUpperCase()}: ${revealBanner.cardName.toUpperCase()}`
                  : `REVEALED: ${revealBanner.cardName.toUpperCase()}`}
              </span>
              <span
                className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[8px] font-black uppercase ${
                  revealBanner.activatesOnFlip
                    ? 'border-emerald-300/60 bg-emerald-500/25 text-emerald-100'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {revealBanner.activatesOnFlip ? 'Active' : 'No Flip Trigger'}
              </span>
            </div>
            <p className="mt-0.5 text-[10.5px] leading-snug text-amber-50/95">
              {revealBanner.text}
            </p>
          </div>
        )}
        {!errorToast && !revealBanner && aiToast && (
          <div className="pointer-events-none absolute inset-x-4 top-[52px] z-30 rounded-full border border-orange-400/55 bg-slate-950/92 px-3 py-1 text-center text-[10px] font-extrabold tracking-wide text-orange-200 shadow-lg backdrop-blur">
            {aiToast}
          </div>
        )}
        {!errorToast && !revealBanner && !aiToast && swapBanner && (
          <div className="pointer-events-none absolute inset-x-4 top-[52px] z-30 rounded-full border border-amber-400/50 bg-amber-950/90 px-3 py-1 text-center text-[10px] font-extrabold tracking-wide text-amber-200 shadow-lg">
            ⇄ {swapBanner}
          </div>
        )}

        {/* Phase / Turn Kinetic Midline Slice Banner (~650ms) */}
        {phaseSliceBanner && (
          <div
            key={phaseSliceBanner.id}
            className="phase-slice-anim pointer-events-none absolute inset-x-0 top-[44%] z-40 flex flex-col items-center justify-center py-2.5 text-center backdrop-blur-[2px]"
          >
            <div
              className={`w-full border-y-2 py-2 shadow-[0_0_32px_rgba(0,0,0,0.9)] ${
                phaseSliceBanner.tone === 'combat'
                  ? 'border-rose-400/80 bg-gradient-to-r from-transparent via-rose-950/90 to-transparent'
                  : phaseSliceBanner.tone === 'turn-you'
                    ? 'border-amber-300/85 bg-gradient-to-r from-transparent via-amber-950/90 to-transparent'
                    : 'border-orange-400/80 bg-gradient-to-r from-transparent via-slate-950/92 to-transparent'
              }`}
            >
              <div className="text-lg font-black uppercase tracking-[0.26em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                {phaseSliceBanner.title}
              </div>
              <div className="text-[9.5px] font-extrabold uppercase tracking-[0.2em] text-amber-200/90">
                {phaseSliceBanner.subtitle}
              </div>
            </div>
          </div>
        )}

        {/* === TABLE CONTAINER (Top HUD + 3D War Table + Bottom HUD + Attack Arrow Overlay) === */}
        <div
          ref={tableContainerRef}
          className="relative flex min-h-0 flex-1 flex-col"
        >
          {/* Curved SVG Attack Arrow Overlay (arcs to enemy unit OR directly to Opponent HP Bar) */}
          <CombatArrowOverlay
            containerRef={tableContainerRef}
            arrow={activeCombatArrow}
          />

          {/* Lightweight Pointer-Events-None Combat & Destruction VFX Overlay */}
          <VfxOverlay containerRef={tableContainerRef} items={vfxItems} />

          {/* Top Opponent Player HUD */}
          <CommanderHud
            playerId={topPlayerId}
            name={topPlayer.name}
            playerTitle={activeUniverse.glossary.playerTitle}
            primaryAffinity={topPrimaryAffinity}
            hp={topPlayer.hp}
            handCount={topPlayer.hand.length}
            isActive={state.activePlayer === topPlayerId}
            position="top"
            damagePopups={damagePopups[topPlayerId]}
            isHitShaking={hitShakeKey === `commander-hp-${topPlayerId}`}
          />

          {/* === FLAT UNIFIED 5×2 EQUAL-ZONE NEUTRAL NEXUS PLAYMAT === */}
          <div
            ref={boardRef}
            className="relative flex min-h-0 flex-1 items-center justify-center overflow-visible px-1.5 py-1.5 transition-all duration-500"
            style={{
              background: activeFieldTint
                ? `radial-gradient(ellipse at center, ${activeFieldTint} 0%, rgba(7, 10, 18, 0.94) 68%, rgba(4, 6, 12, 0.99) 100%)`
                : 'radial-gradient(ellipse at center, color-mix(in srgb, var(--yiny-mat-bg) 72%, rgba(10, 14, 26, 0.9)) 0%, rgba(7, 10, 18, 0.95) 68%, rgba(4, 6, 12, 0.99) 100%)',
            }}
          >
            {/* Flat Relic Tether Overlay anchored directly to equal-size 5×2 slots */}
            <RelicTetherOverlay
              boardRef={boardRef}
              tethers={activeTethers}
              layoutTick={tetherLayoutTick}
            />

            {/* Flat Unified Neutral Nexus Playmat Surface (2 mirrored 5×2 equal-zone grids + in-flow midline) */}
            <div className="playmat-surface relative z-10 flex w-full flex-col rounded-2xl border p-1.5 transition-all duration-500">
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
              <div className="relative z-10 grid w-full grid-cols-5 grid-rows-2 gap-1.5">
                {/* ROW 1: OPPONENT BACKROW [Opp Resv] [Opp S3, S2, S1] [Opp Evo] */}
                <CardStackSlot
                  kind="reserve"
                  count={topPlayer.reserveZone.length}
                  heightClass="aspect-[4/5]"
                  label="Resv"
                  zoneKey={`reserve-${topPlayerId}`}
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
                          clashLinkNumber={clashLinkByZone[zoneKey] ?? null}
                          isSelected={
                            inspected?.kind === 'STRATEGY' &&
                            inspected.playerId === topPlayerId &&
                            inspected.slot === slot
                          }
                          onClick={() =>
                            handleStrategySlotClick(topPlayerId, slot)
                          }
                        />
                      ) : (
                        <span className="text-[7.5px] font-bold uppercase tracking-[0.2em] text-amber-200/20">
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
                  onOpenZone={() =>
                    setZoneBrowser({ zone: 'FALLEN', playerId: topPlayerId })
                  }
                  onOpenVoid={() =>
                    setZoneBrowser({ zone: 'VOID', playerId: topPlayerId })
                  }
                />

                {oppSlotOrder.map((slot) => {
                  const unit = topPlayer.deploymentZones[slot];
                  const stats = unit
                    ? getEffectiveStats(state, topPlayerId, slot)
                    : null;
                  const targetable = isDeploymentSlotTargetable(
                    topPlayerId,
                    slot,
                  );
                  const zoneKey = `deploy-${topPlayerId}-${slot}`;

                  // Live Break / Fortify / Open Flank badge directly on face-up target units during attack selection
                  let matchupBadge: ElementalOutcome | null = null;
                  if (
                    targeting?.kind === 'ATTACK_TARGET' &&
                    unit &&
                    unit.faceUp &&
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
                          isFlipping={flippingZoneKey === zoneKey}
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
                          onClick={() =>
                            handleDeploymentSlotClick(topPlayerId, slot)
                          }
                        />
                      ) : (
                        <span className="text-[7.5px] font-bold uppercase tracking-[0.2em] text-amber-200/20">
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
                      clashLinkNumber={clashLinkByZone['field'] ?? null}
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
                      <span className="text-[6.5px] font-extrabold uppercase tracking-wider text-teal-300/50">
                        Field
                      </span>
                      <div className="flex items-center gap-0.5 text-[7px] text-slate-500">
                        <ElementIcon element="Water" className="h-2.5 w-2.5 text-sky-400/80" />
                        <span>›</span>
                        <ElementIcon element="Fire" className="h-2.5 w-2.5 text-orange-400/80" />
                      </div>
                      <div className="flex items-center gap-0.5 text-[7px] text-slate-500">
                        <ElementIcon element="Fire" className="h-2.5 w-2.5 text-orange-400/80" />
                        <span>›</span>
                        <ElementIcon element="Wind" className="h-2.5 w-2.5 text-emerald-400/80" />
                      </div>
                      <div className="flex items-center gap-0.5 text-[7px] text-slate-500">
                        <ElementIcon element="Wind" className="h-2.5 w-2.5 text-emerald-400/80" />
                        <span>›</span>
                        <ElementIcon element="Earth" className="h-2.5 w-2.5 text-amber-400/80" />
                      </div>
                      <div className="flex items-center gap-0.5 text-[7px] text-slate-500">
                        <ElementIcon element="Earth" className="h-2.5 w-2.5 text-amber-400/80" />
                        <span>›</span>
                        <ElementIcon element="Water" className="h-2.5 w-2.5 text-sky-400/80" />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* === MIDLINE DIVIDER + FLAT PHASE BAR (In-flow between the two 5×2 grids; zero card overlap) === */}
              <div className="relative z-20 my-2.5 flex items-center justify-center">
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
              <div className="relative z-10 grid w-full grid-cols-5 grid-rows-2 gap-1.5">
                {/* ROW 1: PLAYER FRONTLINE [Player Divine] [Player D1, D2, D3] [Player Fallen + Void] */}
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
                      clashLinkNumber={clashLinkByZone['field'] ?? null}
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
                      <div className="text-[11px] text-teal-400/50">✦</div>
                      <div className="text-[6.5px] font-extrabold uppercase tracking-wider text-teal-300/60">
                        Field
                      </div>
                    </div>
                  )}
                </div>

                {playerSlotOrder.map((slot) => {
                  const unit = bottomPlayer.deploymentZones[slot];
                  const stats = unit
                    ? getEffectiveStats(state, bottomPlayerId, slot)
                    : null;
                  const targetable = isDeploymentSlotTargetable(
                    bottomPlayerId,
                    slot,
                  );
                  const selectedTarget =
                    targeting?.kind === 'PROMOTE_SACRIFICES' &&
                    targeting.selectedSacrifices.includes(slot);
                  const canActNow =
                    !isAiControlling &&
                    state.activePlayer === bottomPlayerId &&
                    unit !== null &&
                    ((state.phase === 'COMBAT' &&
                      unit.faceUp &&
                      unit.stance === 'ATTACK' &&
                      !unit.hasAttackedThisTurn) ||
                      (state.phase === 'ACTION' &&
                        (!unit.faceUp || unit.stance === 'DEFENSE') &&
                        canSwitchStance(state, bottomPlayerId, slot)));
                  const zoneKey = `deploy-${bottomPlayerId}-${slot}`;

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
                          isFlipping={flippingZoneKey === zoneKey}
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
                          onClick={() =>
                            handleDeploymentSlotClick(bottomPlayerId, slot)
                          }
                        />
                      ) : (
                        <span className="text-[7.5px] font-bold uppercase tracking-[0.2em] text-amber-200/25">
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
                          clashLinkNumber={clashLinkByZone[zoneKey] ?? null}
                          isSelected={
                            inspected?.kind === 'STRATEGY' &&
                            inspected.playerId === bottomPlayerId &&
                            inspected.slot === slot
                          }
                          onClick={() =>
                            handleStrategySlotClick(bottomPlayerId, slot)
                          }
                        />
                      ) : (
                        <span className="text-[7.5px] font-bold uppercase tracking-[0.2em] text-amber-200/20">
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
                  title={`${bottomPlayer.name}'s Reserve Zone (${bottomPlayer.reserveZone.length} cards)`}
                />
              </div>
            </div>
          </div>

          {/* Bottom Player HUD */}
          <CommanderHud
            playerId={bottomPlayerId}
            name={bottomPlayer.name}
            playerTitle={activeUniverse.glossary.playerTitle}
            primaryAffinity={bottomPrimaryAffinity}
            hp={bottomPlayer.hp}
            handCount={bottomPlayer.hand.length}
            isActive={state.activePlayer === bottomPlayerId}
            position="bottom"
            damagePopups={damagePopups[bottomPlayerId]}
            isHitShaking={hitShakeKey === `commander-hp-${bottomPlayerId}`}
            showSwapToActive={!isVsAi && viewingPlayer !== controllingPlayer}
            onSwapToActive={() => setViewingPlayer(controllingPlayer)}
          />
        </div>

        {/* === ONE-THUMB OVERLAPPING HAND FAN + FLOATING CONTEXTUAL ACTION PILLS === */}
        <section className="relative z-20 shrink-0 bg-gradient-to-t from-[#03050a] via-[#060912] to-[#0a0f1c] px-1.5 pb-1.5 pt-1">
          {/* Floating High-Contrast Action Pills Directly Above the Lifted Card (never covers Commander HUD) */}
          {floatingActions.length > 0 && (
            <div
              data-floating-actions="true"
              className="pointer-events-auto absolute inset-x-2 top-0.5 z-40 flex flex-col items-center gap-0.5"
            >
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {floatingActions.map((act) => {
                  const pillStyle =
                    act.variant === 'primary'
                      ? 'border-cyan-300 bg-gradient-to-r from-cyan-600 to-sky-600 text-white shadow-[0_4px_14px_rgba(6,182,212,0.45)] hover:from-cyan-500 hover:to-sky-500'
                      : act.variant === 'gold'
                        ? 'border-amber-300 bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-[0_4px_14px_rgba(245,158,11,0.45)] hover:from-amber-500 hover:to-orange-500'
                        : act.variant === 'danger'
                          ? 'border-rose-300 bg-gradient-to-r from-rose-600 to-red-600 text-white shadow-[0_4px_14px_rgba(244,63,94,0.5)] hover:from-rose-500 hover:to-red-500'
                          : 'border-slate-400/70 bg-gradient-to-r from-slate-800 to-slate-700 text-slate-100 shadow-[0_4px_12px_rgba(0,0,0,0.75)] hover:from-slate-700 hover:to-slate-600';
                  return (
                    <button
                      key={act.id}
                      type="button"
                      disabled={act.disabled}
                      title={act.disabledReason ?? act.sublabel}
                      onClick={act.onTrigger}
                      className={`rounded-full border-2 px-3 py-0.5 text-[9.5px] font-black uppercase tracking-wider transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${pillStyle}`}
                    >
                      {act.pillLabel}
                    </button>
                  );
                })}
              </div>
              {floatingActions.every((a) => a.disabled && a.disabledReason) && (
                <span className="rounded-full border border-slate-700/90 bg-slate-950/95 px-2 py-0.5 text-[8.5px] font-bold text-slate-300 shadow">
                  {floatingActions[0].disabledReason}
                </span>
              )}
            </div>
          )}

          {/* Overlapping Horizontal Hand Fan */}
          <div className="hand-scroll flex min-h-[156px] items-end justify-center overflow-x-auto px-3 pb-1 pt-12">
            {bottomPlayer.hand.length === 0 ? (
              <div className="flex h-[104px] w-full items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-slate-600">
                Hand is empty
              </div>
            ) : (
              <div className="flex items-end">
                {bottomPlayer.hand.map((inst, idx) => {
                  const isLifted =
                    inspected?.kind === 'HAND' &&
                    inspected.instance.instanceId === inst.instanceId;
                  const count = bottomPlayer.hand.length;
                  const mid = (count - 1) / 2;
                  const fanAngle = isLifted ? 0 : (idx - mid) * 2.2;
                  const overlapCls =
                    count >= 6
                      ? '-ml-4 first:ml-0'
                      : count >= 5
                        ? '-ml-3 first:ml-0'
                        : count >= 4
                          ? '-ml-2 first:ml-0'
                          : 'ml-1 first:ml-0';
                  return (
                    <div
                      key={inst.instanceId}
                      data-hand-instance-id={inst.instanceId}
                      style={{
                        transform: `rotate(${fanAngle}deg)`,
                        zIndex: isLifted ? 30 : idx + 1,
                      }}
                      className={`relative transition-transform duration-150 ${overlapCls}`}
                    >
                      <CardTile
                        cardId={inst.cardId}
                        variant="hand"
                        isLifted={isLifted}
                        isSelected={isLifted}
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

        {/* === ANCHORED FLOATING CARD INSPECTOR (Viewport-clamped inside max-w-[430px] / 100dvh) === */}
        {!drawerOpen && inspected && (
          <FloatingCardInspector
            containerRef={shellRef}
            state={state}
            viewingPlayer={bottomPlayerId}
            selected={inspected}
            hasFloatingActions={floatingActions.length > 0}
            onOpenFullDrawer={() => setDrawerOpen(true)}
            onDismiss={clearSelection}
          />
        )}

        {/* === FULL INSPECT DRAWER (Opened via FloatingCardInspector's Expand button or ZoneBrowser) === */}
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

        {/* Blind Opponent Discard Reveal Modal */}
        {blindDiscardReveal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div className="w-full max-w-[380px] rounded-2xl border border-fuchsia-400/70 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-4 shadow-[0_0_35px_rgba(232,121,249,0.35)]">
              <p className="text-[10px] font-extrabold uppercase tracking-widest text-fuchsia-300">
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
                      className="rounded-xl border border-fuchsia-500/40 bg-slate-900/90 p-3 text-left"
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
                className="mt-4 w-full rounded-xl bg-fuchsia-600 py-2 text-xs font-extrabold text-white hover:bg-fuchsia-500"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {/* Match Setup Modal */}
        <MatchSetupModal
          open={setupOpen}
          initialConfig={config}
          savedDecks={savedDecks}
          canResume={hasStartedMatch}
          onStart={handleStartConfiguredMatch}
          onOpenDeckEditor={() => {
            setSavedDecks(loadCustomDecks());
            setScreen('DECK_EDITOR');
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

        {/* Victory / Rematch Overlay (briefly delayed on 0 HP lethal for dramatic flash + shake) */}
        {state.winner !== null && !setupOpen && !victoryDelayActive && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
            <div className="w-full max-w-[360px] rounded-2xl border border-amber-400/70 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-6 text-center shadow-[0_0_50px_rgba(251,191,36,0.35)]">
              <div className="text-3xl">🏆</div>
              <p className="mt-2 text-xs font-bold uppercase tracking-widest text-amber-300">
                {state.winReason === 'DECK_OUT'
                  ? 'Deck-Out Victory'
                  : 'Match Complete'}
              </p>
              <h2 className="mt-1 text-xl font-black text-white">
                {state.winner === 'DRAW'
                  ? 'Draw Match'
                  : `${state.players[state.winner].name} Wins!`}
              </h2>
              <div className="mt-3 flex justify-center gap-4 font-mono text-xs text-slate-300">
                <span>P1: {state.players[0].hp.toLocaleString()} HP</span>
                <span>•</span>
                <span>P2: {state.players[1].hp.toLocaleString()} HP</span>
              </div>
              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleQuickRematch}
                  className="w-full rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 py-2.5 text-sm font-extrabold text-white shadow hover:from-amber-500 hover:to-orange-500"
                >
                  Rematch
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSavedDecks(loadCustomDecks());
                      setSetupOpen(true);
                    }}
                    className="rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-bold text-slate-300 hover:text-white"
                  >
                    Mode / Deck
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSavedDecks(loadCustomDecks());
                      setScreen('DECK_EDITOR');
                    }}
                    className="rounded-xl border border-violet-400/60 bg-violet-950/70 py-2 text-xs font-extrabold text-violet-100 hover:bg-violet-900/80"
                  >
                    Deck Editor
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

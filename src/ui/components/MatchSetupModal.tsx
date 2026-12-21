import { useEffect, useMemo, useState } from 'react';
import {
  validateCustomDeck,
  type CustomDeck,
  type DeckSelectionRef,
} from '../../decks';
import {
  useUniverse,
  type ResolvedUniverseView,
} from '../context/UniverseContext';

export type GameMode = 'VS_AI' | 'HOTSEAT';
export type TurnOrderChoice = 'FIRST' | 'SECOND' | 'RANDOM';

export interface MatchConfig {
  mode: GameMode;
  player1Deck: DeckSelectionRef;
  player2Deck: DeckSelectionRef;
  turnOrder: TurnOrderChoice;
}

interface MatchSetupModalProps {
  open: boolean;
  initialConfig: MatchConfig;
  savedDecks: CustomDeck[];
  canResume: boolean;
  onStart: (config: MatchConfig) => void;
  onOpenDeckEditor: () => void;
  onOpenMultiverseHub: () => void;
  onClose?: () => void;
}

function serializeRef(ref: DeckSelectionRef): string {
  return `${ref.kind}:${ref.id}`;
}

function getDefaultStarterId(
  universe: ResolvedUniverseView,
  index: number,
): string {
  return (universe.starterDecks[index] ?? universe.starterDecks[0]).id;
}

function parseRef(
  val: string,
  universe: ResolvedUniverseView,
): DeckSelectionRef {
  if (val.startsWith('CUSTOM:')) {
    return { kind: 'CUSTOM', id: val.slice('CUSTOM:'.length) };
  }
  const id = val.slice('STARTER:'.length);
  const found = universe.starterDecks.find((d) => d.id === id);
  return {
    kind: 'STARTER',
    id: found ? found.id : getDefaultStarterId(universe, 0),
  };
}

function isSelectionValid(
  ref: DeckSelectionRef,
  savedDecks: CustomDeck[],
  universe: ResolvedUniverseView,
): boolean {
  if (ref.kind === 'STARTER') {
    return universe.starterDecks.some((d) => d.id === ref.id);
  }
  const found = savedDecks.find(
    (d) => d.id === ref.id && d.universeId === universe.id,
  );
  if (!found) return false;
  return validateCustomDeck(found, universe.getCardById).valid;
}

function DeckPickerList({
  label,
  selected,
  savedDecks,
  universe,
  onSelect,
}: {
  label: string;
  selected: DeckSelectionRef;
  savedDecks: CustomDeck[];
  universe: ResolvedUniverseView;
  onSelect: (ref: DeckSelectionRef) => void;
}) {
  const selectedKey = serializeRef(selected);

  return (
    <div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
        {label}
      </div>
      <div className="hand-scroll mt-1 max-h-[144px] space-y-1.5 overflow-y-auto pr-0.5 [@media(max-height:480px)]:max-h-[100px]">
        {/* Active Universe Starter Decks */}
        {universe.starterDecks.map((deck) => {
          const key = `STARTER:${deck.id}`;
          const isPicked = selectedKey === key;
          const primaryIdx = deck.affinityIndices[0] ?? 0;
          const accentColor = universe.getAffinityColor(primaryIdx);
          const affinityLabels = deck.affinityIndices.map((idx) =>
            universe.getAffinityLabel(idx),
          );
          const reserveCount = deck.reserveZone.reduce((s, e) => s + e.quantity, 0);
          const evoCount = deck.evolutionZone.reduce((s, e) => s + e.quantity, 0);
          return (
            <button
              key={deck.id}
              type="button"
              onClick={() => onSelect({ kind: 'STARTER', id: deck.id })}
              style={
                isPicked
                  ? {
                      borderColor: accentColor,
                      background: `linear-gradient(90deg, color-mix(in srgb, ${accentColor} 22%, #0f172a), #0f172a)`,
                    }
                  : undefined
              }
              className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                isPicked
                  ? 'text-white'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <div
                  className="flex items-center gap-1.5 truncate text-[11px] font-extrabold"
                  style={{ color: accentColor }}
                >
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                  <span className="truncate">{deck.name}</span>
                </div>
                <div className="truncate text-[9px] text-slate-400">
                  Starter • {affinityLabels.join(' + ')} ({reserveCount}+{evoCount})
                </div>
              </div>
              {isPicked && (
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-extrabold"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${accentColor} 24%, transparent)`,
                    color: accentColor,
                  }}
                >
                  Picked
                </span>
              )}
            </button>
          );
        })}

        {/* Saved Custom Decks scoped to Active Universe */}
        {savedDecks.map((deck) => {
          const validation = validateCustomDeck(deck, universe.getCardById);
          const key = `CUSTOM:${deck.id}`;
          const isPicked = selectedKey === key;
          return (
            <button
              key={deck.id}
              type="button"
              disabled={!validation.valid}
              title={
                validation.valid
                  ? `${deck.name} (${deck.reserveCardIds.length}+${deck.evolutionCardIds.length})`
                  : validation.shortReason ?? 'Invalid custom deck'
              }
              onClick={() => onSelect(parseRef(key, universe))}
              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                isPicked
                  ? 'border-amber-400 bg-gradient-to-r from-amber-950/80 to-slate-900 text-white'
                  : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <div className="truncate text-[11px] font-extrabold text-amber-200">
                  ✦ {deck.name}
                </div>
                <div className="truncate text-[9px] text-slate-400">
                  {validation.valid
                    ? `Custom • ${deck.reserveCardIds.length} Reserve + ${deck.evolutionCardIds.length} Evo`
                    : `⚠ ${validation.shortReason}`}
                </div>
              </div>
              {isPicked ? (
                <span className="shrink-0 rounded bg-amber-500/25 px-1.5 py-0.5 text-[8.5px] font-extrabold text-amber-200">
                  Picked
                </span>
              ) : !validation.valid ? (
                <span className="shrink-0 rounded border border-rose-500/40 bg-rose-950/60 px-1.5 py-0.5 text-[8px] font-bold text-rose-300">
                  Invalid
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function MatchSetupModal({
  open,
  initialConfig,
  savedDecks,
  canResume,
  onStart,
  onOpenDeckEditor,
  onOpenMultiverseHub,
  onClose,
}: MatchSetupModalProps) {
  const { activeUniverse, activeOverrideId } = useUniverse();

  const [mode, setMode] = useState<GameMode>(initialConfig.mode);
  const [player1Deck, setPlayer1Deck] = useState<DeckSelectionRef>(
    initialConfig.player1Deck,
  );
  const [player2Deck, setPlayer2Deck] = useState<DeckSelectionRef>(
    initialConfig.player2Deck,
  );
  const [turnOrder, setTurnOrder] = useState<TurnOrderChoice>(
    initialConfig.turnOrder,
  );

  const universeDecks = useMemo(
    () => savedDecks.filter((d) => d.universeId === activeUniverse.id),
    [savedDecks, activeUniverse.id],
  );

  // If a previously selected deck is not valid in the active Universe, fall back cleanly
  useEffect(() => {
    if (!isSelectionValid(player1Deck, universeDecks, activeUniverse)) {
      setPlayer1Deck({
        kind: 'STARTER',
        id: getDefaultStarterId(activeUniverse, 0),
      });
    }
    if (!isSelectionValid(player2Deck, universeDecks, activeUniverse)) {
      setPlayer2Deck({
        kind: 'STARTER',
        id: getDefaultStarterId(activeUniverse, 1),
      });
    }
  }, [universeDecks, activeUniverse, player1Deck, player2Deck]);

  if (!open) return null;

  const canLaunch =
    isSelectionValid(player1Deck, universeDecks, activeUniverse) &&
    isSelectionValid(player2Deck, universeDecks, activeUniverse);

  return (
    <div
      data-match-setup-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm"
    >
      <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,700px)] overflow-y-auto rounded-2xl border border-amber-400/50 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-4 shadow-[0_0_50px_rgba(245,158,11,0.25)] [@media(max-height:480px)]:p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black tracking-[0.28em] text-amber-400">
                YINY
              </span>
              <button
                type="button"
                onClick={onOpenMultiverseHub}
                title="Open Multiverse Hub"
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-slate-900/90 px-2 py-0.5 text-[9px] font-extrabold text-amber-200 transition hover:border-amber-300 hover:bg-slate-800"
              >
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: activeUniverse.theme.borderAccent }}
                />
                <span>{activeUniverse.manifest.title}</span>
                {activeOverrideId && (
                  <span className="rounded bg-fuchsia-600/80 px-1 text-[7px] font-black text-white">
                    DEV
                  </span>
                )}
              </button>
            </div>
            <h2 className="mt-0.5 text-lg font-extrabold text-white">
              Duel Setup
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenDeckEditor}
            className="rounded-xl border border-violet-400/60 bg-violet-950/70 px-3 py-1.5 text-[11px] font-extrabold text-violet-100 shadow transition hover:bg-violet-900/80 active:scale-95"
          >
            🛠 Deck Editor
          </button>
        </div>

        {/* Mode & Turn Order Row (Side-by-side in landscape) */}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 [@media(max-height:480px)]:mt-2 [@media(max-height:480px)]:gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Game Mode
            </div>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('VS_AI')}
                className={`rounded-xl border p-2 text-left transition [@media(max-height:480px)]:p-1.5 ${
                  mode === 'VS_AI'
                    ? 'border-amber-400 bg-amber-950/50 text-white shadow-[0_0_14px_rgba(251,191,36,0.2)]'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-extrabold">🤖 Solo vs. AI</div>
                <div className="mt-0.5 text-[9.5px] leading-tight opacity-80">
                  Battle the tactical YINY bot
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMode('HOTSEAT')}
                className={`rounded-xl border p-2 text-left transition [@media(max-height:480px)]:p-1.5 ${
                  mode === 'HOTSEAT'
                    ? 'border-cyan-400 bg-cyan-950/50 text-white shadow-[0_0_14px_rgba(34,211,238,0.2)]'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-extrabold">⇄ Hotseat</div>
                <div className="mt-0.5 text-[9.5px] leading-tight opacity-80">
                  Control both players
                </div>
              </button>
            </div>
          </div>

          {/* Turn Order (Solo vs AI) */}
          {mode === 'VS_AI' ? (
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Turn Order
              </div>
              <div className="mt-1 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'FIRST', label: 'Go First', sub: 'Turn 1' },
                    { id: 'SECOND', label: 'Go Second', sub: 'Turn 2' },
                    { id: 'RANDOM', label: 'Random', sub: 'Coin Flip' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTurnOrder(opt.id)}
                    className={`rounded-lg border px-2 py-1.5 text-center transition [@media(max-height:480px)]:py-1 ${
                      turnOrder === opt.id
                        ? 'border-amber-400 bg-amber-950/60 text-amber-100'
                        : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-[10.5px] font-extrabold">{opt.label}</div>
                    <div className="text-[8.5px] opacity-75">{opt.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-[10.5px] text-slate-400">
              Hotseat Sandbox lets both commanders swap perspective each turn and during Trap Clash windows.
            </div>
          )}
        </div>

        {/* Deck Pickers for Both Sides (2-Column Landscape Grid) */}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 [@media(max-height:480px)]:mt-2 [@media(max-height:480px)]:gap-2">
          <DeckPickerList
            label={mode === 'VS_AI' ? 'Your Deck' : 'Player 1 Deck'}
            selected={player1Deck}
            savedDecks={universeDecks}
            universe={activeUniverse}
            onSelect={setPlayer1Deck}
          />
          <DeckPickerList
            label={mode === 'VS_AI' ? 'AI Bot Deck' : 'Player 2 Deck'}
            selected={player2Deck}
            savedDecks={universeDecks}
            universe={activeUniverse}
            onSelect={setPlayer2Deck}
          />
        </div>

        {/* Start / Resume Buttons */}
        <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2 [@media(max-height:480px)]:mt-2.5">
          {canResume && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-300 hover:text-white"
            >
              Resume Current Match
            </button>
          )}
          <button
            type="button"
            disabled={!canLaunch}
            onClick={() =>
              onStart({ mode, player1Deck, player2Deck, turnOrder })
            }
            className="min-w-[180px] flex-1 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 px-5 py-2 text-sm font-extrabold text-white shadow-lg transition hover:from-amber-500 hover:to-orange-500 active:scale-[0.99] disabled:opacity-40 sm:flex-none"
          >
            Start Duel ⚔
          </button>
        </div>
      </div>
    </div>
  );
}

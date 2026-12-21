import { useMemo, useState } from 'react';
import {
  ALL_AFFINITY_INDICES,
  isUnitCard,
  type AffinityIndex,
  type CardDefinition,
  type EffectDefinition,
  type StarterDeckDefinition,
  type StarterDeckEntry,
} from '../../../../src/data/types';
import { buildUniverseCardIndex } from '../../../../src/data/universeLoader';
import { validateDeckList } from '../../../../src/engine/deck';
import {
  runUniverseSmokeTest,
  type SmokeTestResponse,
  type StudioUniverseBundle,
} from '../api';

interface DecksTabProps {
  activeUniverse: StudioUniverseBundle;
  sharedCards: CardDefinition[];
  effects: Record<string, EffectDefinition>;
  onChangeDecks: (next: StarterDeckDefinition[]) => void;
  onSaveDecks: () => Promise<void>;
  savingDecks: boolean;
  dirtyDecks: boolean;
}

function expandEntries(entries: StarterDeckEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    for (let i = 0; i < e.quantity; i += 1) out.push(e.cardId);
  }
  return out;
}

export function DecksTab({
  activeUniverse,
  sharedCards,
  effects,
  onChangeDecks,
  onSaveDecks,
  savingDecks,
  dirtyDecks,
}: DecksTabProps) {
  const { manifest, glossary, decks } = activeUniverse;
  const [selectedDeckId, setSelectedDeckId] = useState<string>(decks[0]?.id ?? '');
  const [poolSearch, setPoolSearch] = useState('');
  const [smokeSeed, setSmokeSeed] = useState(4201);
  const [runningSmoke, setRunningSmoke] = useState(false);
  const [smokeResult, setSmokeResult] = useState<SmokeTestResponse | null>(null);
  const [smokeError, setSmokeError] = useState<string | null>(null);

  const poolIndex = useMemo(
    () => buildUniverseCardIndex(activeUniverse, sharedCards),
    [activeUniverse, sharedCards],
  );
  const resolvedPool = poolIndex.pool;

  const selectedDeck =
    decks.find((d) => d.id === selectedDeckId) ?? decks[0] ?? null;

  const updateDeck = (next: StarterDeckDefinition) => {
    onChangeDecks(decks.map((d) => (d.id === next.id ? next : d)));
  };

  const handleCreateDeck = () => {
    const id = `${manifest.id}-deck-${decks.length + 1}`;
    const created: StarterDeckDefinition = {
      id,
      universeId: manifest.id,
      name: `New Deck ${decks.length + 1}`,
      affinityIndices: [0, 3],
      playstyle: 'Balanced starter deck.',
      reserveZone: [],
      evolutionZone: [],
    };
    onChangeDecks([...decks, created]);
    setSelectedDeckId(id);
  };

  const handleCloneDeck = () => {
    if (!selectedDeck) return;
    const id = `${selectedDeck.id}-copy-${Date.now().toString(36).slice(-3)}`;
    const cloned: StarterDeckDefinition = {
      ...structuredClone(selectedDeck),
      id,
      name: `${selectedDeck.name} (Copy)`,
    };
    onChangeDecks([...decks, cloned]);
    setSelectedDeckId(id);
  };

  const handleDeleteDeck = () => {
    if (!selectedDeck) return;
    if (!window.confirm(`Delete starter deck "${selectedDeck.name}"?`)) return;
    const next = decks.filter((d) => d.id !== selectedDeck.id);
    onChangeDecks(next);
    setSelectedDeckId(next[0]?.id ?? '');
  };

  const getCanonicalCopies = (deck: StarterDeckDefinition, cardId: string): number => {
    const r = deck.reserveZone.find((e) => e.cardId === cardId)?.quantity ?? 0;
    const ev = deck.evolutionZone.find((e) => e.cardId === cardId)?.quantity ?? 0;
    return r + ev;
  };

  const adjustCardQuantity = (card: CardDefinition, delta: 1 | -1) => {
    if (!selectedDeck) return;
    const isEvo = card.deckZone === 'Evolution Zone';
    const totalCopies = getCanonicalCopies(selectedDeck, card.id);
    if (delta > 0 && totalCopies >= 3) return;

    const list = isEvo ? [...selectedDeck.evolutionZone] : [...selectedDeck.reserveZone];
    const currentZoneCount = list.reduce((sum, e) => sum + e.quantity, 0);
    if (delta > 0 && isEvo && currentZoneCount >= 5) return;
    if (delta > 0 && !isEvo && currentZoneCount >= 30) return;

    const idx = list.findIndex((e) => e.cardId === card.id);
    if (idx === -1) {
      if (delta > 0) {
        list.push({ cardId: card.id, printId: card.id, quantity: 1 });
      }
    } else {
      const nextQty = list[idx].quantity + delta;
      if (nextQty <= 0) list.splice(idx, 1);
      else list[idx] = { ...list[idx], quantity: nextQty };
    }

    updateDeck({
      ...selectedDeck,
      ...(isEvo ? { evolutionZone: list } : { reserveZone: list }),
    });
  };

  const deckValidation = useMemo(() => {
    if (!selectedDeck) return null;
    const reserveCardIds = expandEntries(selectedDeck.reserveZone);
    const evolutionCardIds = expandEntries(selectedDeck.evolutionZone);
    const base = validateDeckList(
      { universeId: manifest.id, reserveCardIds, evolutionCardIds },
      (id) => poolIndex.byIdOrPrintId.get(id),
    );
    const customCodeNames = [...new Set([...reserveCardIds, ...evolutionCardIds])]
      .map((id) => poolIndex.byIdOrPrintId.get(id))
      .filter((c): c is CardDefinition => Boolean(c))
      .filter((c) => {
        if (!c.effectId) return false;
        const eff = effects[c.effectId];
        return !eff || eff.mode === 'CUSTOM_CODE';
      })
      .map((c) => c.name);
    return { ...base, customCodeNames, reserveCount: reserveCardIds.length, evoCount: evolutionCardIds.length };
  }, [selectedDeck, manifest.id, poolIndex, effects]);

  const balanceStats = useMemo(() => {
    const affCounts: Record<AffinityIndex, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    let units = 0;
    let spells = 0;
    let fields = 0;
    let traps = 0;
    let lv14 = 0;
    let lv56 = 0;
    let lv7p = 0;
    if (selectedDeck) {
      for (const entry of selectedDeck.reserveZone) {
        const c = poolIndex.byIdOrPrintId.get(entry.cardId);
        if (!c) continue;
        if (isUnitCard(c)) {
          units += entry.quantity;
          affCounts[c.affinityIndex] += entry.quantity;
          if (c.level <= 4) lv14 += entry.quantity;
          else if (c.level <= 6) lv56 += entry.quantity;
          else lv7p += entry.quantity;
        } else if (c.category === 'Spell Card') {
          spells += entry.quantity;
        } else if (c.category === 'Divine Intervention') {
          fields += entry.quantity;
        } else {
          traps += entry.quantity;
        }
      }
    }
    return { affCounts, units, spells, fields, traps, lv14, lv56, lv7p };
  }, [selectedDeck, poolIndex]);

  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return resolvedPool.filter((c) => {
      if (!q) return true;
      return `${c.id} ${c.name} ${c.category}`.toLowerCase().includes(q);
    });
  }, [resolvedPool, poolSearch]);

  const handleRunSmokeTest = async () => {
    setRunningSmoke(true);
    setSmokeError(null);
    try {
      if (dirtyDecks) {
        await onSaveDecks();
      }
      const res = await runUniverseSmokeTest(manifest.id, smokeSeed);
      setSmokeResult(res);
    } catch (err) {
      setSmokeError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningSmoke(false);
    }
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[290px_minmax(0,1fr)_315px] gap-3 p-3">
      {/* === COLUMN 1: DECK LIST + 1-CLICK BOT SMOKE TEST === */}
      <aside className="flex min-h-0 flex-col gap-3">
        <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-amber-500/20 bg-[#0a0e1a] shadow-lg">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 p-2.5">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
              Starter Decks ({decks.length})
            </span>
            <button
              type="button"
              onClick={handleCreateDeck}
              className="rounded-md border border-amber-400/60 bg-amber-600/80 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 hover:bg-amber-500"
            >
              + New Deck
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
            {decks.length === 0 ? (
              <p className="p-3 text-center text-xs text-slate-500">
                No starter decks yet. Click &ldquo;+ New Deck&rdquo; to create one.
              </p>
            ) : (
              decks.map((d) => {
                const active = selectedDeck?.id === d.id;
                const rCount = d.reserveZone.reduce((s, e) => s + e.quantity, 0);
                const eCount = d.evolutionZone.reduce((s, e) => s + e.quantity, 0);
                const v = validateDeckList(
                  {
                    universeId: manifest.id,
                    reserveCardIds: expandEntries(d.reserveZone),
                    evolutionCardIds: expandEntries(d.evolutionZone),
                  },
                  (id) => poolIndex.byIdOrPrintId.get(id),
                );
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDeckId(d.id)}
                    className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-amber-400 bg-amber-950/45 text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold">{d.name}</span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                          v.valid
                            ? 'bg-emerald-950 text-emerald-300'
                            : 'bg-rose-950 text-rose-300'
                        }`}
                      >
                        {v.valid ? 'VALID' : 'INVALID'}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      Reserve {rCount}/20–30 • Evo {eCount}/5
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* 1-Click Bot Smoke Test */}
        <section className="rounded-xl border border-emerald-500/35 bg-[#08121b] p-3 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-emerald-300">
              1-Click Bot Smoke Test
            </span>
            <label className="flex items-center gap-1 text-[10px] text-slate-400">
              Seed
              <input
                type="number"
                value={smokeSeed}
                onChange={(e) => setSmokeSeed(Number(e.target.value) || 4201)}
                className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-200"
              />
            </label>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Runs a headless AI-vs-AI match using this Universe&apos;s starter decks via the real
            rules engine.
          </p>
          <button
            type="button"
            disabled={runningSmoke}
            onClick={() => void handleRunSmokeTest()}
            className="mt-2.5 w-full rounded-lg bg-emerald-500 py-2 text-xs font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {runningSmoke
              ? 'Simulating AI Match…'
              : dirtyDecks
                ? 'Save Decks & Run Bot Smoke Test'
                : '▶ Run Bot Smoke Test'}
          </button>

          {smokeError && (
            <p className="mt-2 rounded border border-rose-500/50 bg-rose-950/50 p-2 text-[11px] text-rose-200">
              ✕ {smokeError}
            </p>
          )}

          {smokeResult && (
            <div
              className={`mt-2.5 rounded-lg border p-2.5 text-[11px] ${
                smokeResult.ok
                  ? 'border-emerald-400/50 bg-emerald-950/40 text-emerald-100'
                  : 'border-rose-500/50 bg-rose-950/40 text-rose-100'
              }`}
            >
              <div className="flex items-center justify-between font-black">
                <span>{smokeResult.ok ? '✓ SMOKE TEST PASSED' : '✕ SMOKE TEST FAILED'}</span>
                <span className="font-mono text-[10px]">
                  {smokeResult.turns}T / {smokeResult.actionsExecuted} acts
                </span>
              </div>
              {smokeResult.decksUsed.length > 0 && (
                <div className="mt-1 text-[10px] text-slate-300">
                  Matchup: {smokeResult.decksUsed[0]} vs. {smokeResult.decksUsed[1]}
                </div>
              )}
              {smokeResult.winner && (
                <div className="mt-1 font-mono text-[10.5px]">
                  Winner: <strong>{smokeResult.winner}</strong> ({smokeResult.winReason}) • HP{' '}
                  {smokeResult.finalHp.P1} vs {smokeResult.finalHp.P2}
                </div>
              )}
              {smokeResult.runtimeError && (
                <p className="mt-1 text-[10.5px] font-semibold text-rose-200">
                  {smokeResult.runtimeError}
                </p>
              )}
              {smokeResult.deckErrors.length > 0 && (
                <ul className="mt-1 list-disc pl-4 text-[10px] text-amber-200">
                  {smokeResult.deckErrors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </aside>

      {/* === COLUMN 2: DECK EDITOR & BALANCE BAR === */}
      <main className="min-h-0 overflow-y-auto rounded-xl border border-amber-500/20 bg-[#0a0e1a] p-4 shadow-lg">
        {selectedDeck && deckValidation ? (
          <div className="space-y-4">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-amber-400/50 bg-slate-950 px-2 py-1 font-mono text-[11px] font-bold text-amber-300">
                  {selectedDeck.id}
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${
                    deckValidation.valid && deckValidation.customCodeNames.length === 0
                      ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-200'
                      : 'border-rose-500/50 bg-rose-950/60 text-rose-200'
                  }`}
                >
                  {deckValidation.valid && deckValidation.customCodeNames.length === 0
                    ? '✓ Legal Starter Deck'
                    : 'Needs Fixes'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCloneDeck}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-amber-400/60"
                >
                  ⧉ Clone
                </button>
                <button
                  type="button"
                  onClick={handleDeleteDeck}
                  className="rounded-md border border-rose-500/50 bg-rose-950/60 px-2.5 py-1 text-xs font-bold text-rose-200 hover:bg-rose-900/70"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => void onSaveDecks()}
                  disabled={savingDecks}
                  className={`rounded-md px-3 py-1 text-xs font-extrabold ${
                    dirtyDecks
                      ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                      : 'border border-amber-500/40 bg-amber-950/40 text-amber-200'
                  }`}
                >
                  {savingDecks ? 'Saving...' : dirtyDecks ? 'Save Decks *' : 'Save Decks'}
                </button>
              </div>
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">Deck Name</span>
                <input
                  type="text"
                  value={selectedDeck.name}
                  onChange={(e) => updateDeck({ ...selectedDeck, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm font-bold text-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">Playstyle</span>
                <input
                  type="text"
                  value={selectedDeck.playstyle}
                  onChange={(e) => updateDeck({ ...selectedDeck, playstyle: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
                />
              </label>
            </div>

            {/* Live Balance Bar (Affinity 0->1->2->3->0 & Level/Category Split) */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                <span className="font-black uppercase tracking-wider text-amber-300">
                  Deck Balance &amp; Affinity Cycle (0 &gt; 1 &gt; 2 &gt; 3 &gt; 0)
                </span>
                <span className="font-mono text-slate-300">
                  Units {balanceStats.units} • Spells {balanceStats.spells} • Field{' '}
                  {balanceStats.fields} • Traps {balanceStats.traps}
                </span>
              </div>

              {/* Affinity Bar */}
              <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-slate-900">
                {ALL_AFFINITY_INDICES.map((idx) => {
                  const count = balanceStats.affCounts[idx];
                  if (count === 0) return null;
                  const pct = (count / Math.max(1, balanceStats.units)) * 100;
                  return (
                    <div
                      key={idx}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: glossary.affinities[idx].color,
                      }}
                      title={`${glossary.affinities[idx].label}: ${count}`}
                    />
                  );
                })}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <div className="flex flex-wrap gap-2">
                  {ALL_AFFINITY_INDICES.map((idx) => (
                    <span key={idx} className="inline-flex items-center gap-1 text-slate-300">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: glossary.affinities[idx].color }}
                      />
                      {glossary.affinities[idx].label}: <strong>{balanceStats.affCounts[idx]}</strong>
                    </span>
                  ))}
                </div>
                <span className="font-mono text-slate-400">
                  Lv 1–4 Free: <strong>{balanceStats.lv14}</strong> • Lv 5–6:{' '}
                  <strong>{balanceStats.lv56}</strong> • Lv 7+: <strong>{balanceStats.lv7p}</strong>
                </span>
              </div>
            </div>

            {/* Validation Errors & Needs Engine Code Warnings */}
            {(deckValidation.errors.length > 0 || deckValidation.customCodeNames.length > 0) && (
              <div className="space-y-1 rounded-xl border border-rose-500/45 bg-rose-950/30 p-3 text-xs text-rose-200">
                {deckValidation.errors.map((err, i) => (
                  <div key={i}>✕ {err}</div>
                ))}
                {deckValidation.customCodeNames.length > 0 && (
                  <div className="text-amber-200">
                    ⚠ Needs Engine Code cards in deck: {deckValidation.customCodeNames.join(', ')}
                  </div>
                )}
              </div>
            )}

            {/* Reserve Zone List */}
            <div>
              <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-amber-300">
                Reserve Zone ({deckValidation.reserveCount} / 20–30)
              </h3>
              <div className="space-y-1">
                {selectedDeck.reserveZone.map((entry) => {
                  const card = poolIndex.byIdOrPrintId.get(entry.cardId);
                  return (
                    <div
                      key={entry.cardId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-mono text-[10px] text-amber-300">{entry.cardId}</span>{' '}
                        <span className="font-bold text-slate-100">
                          {card ? card.name : '(Unknown Card)'}
                        </span>
                        {card && (
                          <span className="ml-2 text-[10px] text-slate-400">
                            {isUnitCard(card)
                              ? `Lv ${card.level} ${glossary.affinities[card.affinityIndex].label} ${card.atk}/${card.def}`
                              : card.category === 'Divine Intervention'
                                ? 'Field'
                                : card.category}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => card && adjustCardQuantity(card, -1)}
                          className="h-6 w-6 rounded border border-slate-700 bg-slate-900 font-black text-slate-200 hover:border-rose-400"
                        >
                          −
                        </button>
                        <span className="w-6 text-center font-mono font-black text-amber-200">
                          {entry.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={!card || entry.quantity >= 3}
                          onClick={() => card && adjustCardQuantity(card, 1)}
                          className="h-6 w-6 rounded border border-slate-700 bg-slate-900 font-black text-slate-200 hover:border-emerald-400 disabled:opacity-35"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Evolution Zone List */}
            <div>
              <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-violet-300">
                Evolution Zone ({deckValidation.evoCount} / 0–5)
              </h3>
              <div className="space-y-1">
                {selectedDeck.evolutionZone.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No Evolved Units added yet. Add from the right-hand pool.
                  </p>
                ) : (
                  selectedDeck.evolutionZone.map((entry) => {
                    const card = poolIndex.byIdOrPrintId.get(entry.cardId);
                    return (
                      <div
                        key={entry.cardId}
                        className="flex items-center justify-between gap-2 rounded-lg border border-violet-500/30 bg-violet-950/20 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-mono text-[10px] text-violet-300">
                            {entry.cardId}
                          </span>{' '}
                          <span className="font-bold text-slate-100">
                            {card ? card.name : '(Unknown Card)'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => card && adjustCardQuantity(card, -1)}
                            className="h-6 w-6 rounded border border-slate-700 bg-slate-900 font-black text-slate-200"
                          >
                            −
                          </button>
                          <span className="w-6 text-center font-mono font-black text-violet-200">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={!card || entry.quantity >= 3}
                            onClick={() => card && adjustCardQuantity(card, 1)}
                            className="h-6 w-6 rounded border border-slate-700 bg-slate-900 font-black text-slate-200 disabled:opacity-35"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Create or select a starter deck to edit.</p>
        )}
      </main>

      {/* === COLUMN 3: RESOLVED UNIVERSE POOL PICKER === */}
      <aside className="flex min-h-0 flex-col rounded-xl border border-amber-500/20 bg-[#0a0e1a] shadow-lg">
        <div className="shrink-0 space-y-2 border-b border-slate-800 p-2.5">
          <div className="text-[11px] font-black uppercase tracking-wider text-amber-300">
            Resolved Card Pool ({resolvedPool.length})
          </div>
          <input
            type="text"
            value={poolSearch}
            onChange={(e) => setPoolSearch(e.target.value)}
            placeholder="Filter pool to add…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
          />
        </div>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {filteredPool.map((card) => {
            const count = selectedDeck ? getCanonicalCopies(selectedDeck, card.id) : 0;
            const maxed = count >= 3;
            return (
              <button
                key={card.id}
                type="button"
                disabled={!selectedDeck || maxed}
                onClick={() => adjustCardQuantity(card, 1)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                  maxed
                    ? 'cursor-not-allowed border-slate-800 bg-slate-950/40 text-slate-500'
                    : 'border-slate-800 bg-slate-950/75 text-slate-200 hover:border-amber-400/60'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">{card.name}</div>
                  <div className="font-mono text-[9.5px] text-slate-400">
                    {card.id} • {card.deckZone === 'Evolution Zone' ? 'EVO' : 'RSV'}
                    {card.scope === 'SHARED' ? ' • SHARED' : ''}
                  </div>
                </div>
                <span className="shrink-0 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                  {count}/3 +
                </span>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

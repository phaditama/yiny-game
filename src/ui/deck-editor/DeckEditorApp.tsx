import { useEffect, useMemo, useRef, useState } from 'react';
import {
  affinityIndexToElement,
  isUnimplementedCustomEffect,
  isUnitCard,
  tagIndexToRace,
} from '../../data';
import type {
  CardCategory,
  CardDefinition,
  ElementType,
  RaceType,
} from '../../data/types';
import {
  DEFAULT_LIBRARY_FILTER,
  addCardToDeck,
  canAddCardToDeck,
  cloneCustomDeck,
  cloneStarterDeck,
  computeDeckStats,
  createEmptyDeck,
  deleteCustomDeck,
  filterAndSortLibrary,
  getCardCopyCountById,
  groupDeckCardStacks,
  loadCustomDecks,
  removeCardFromDeck,
  saveCustomDeck,
  validateCustomDeck,
  type CustomDeck,
  type DeckLibraryFilter,
  type LevelBandFilter,
  type LibrarySortBy,
} from '../../decks';
import {
  MAX_COPIES_PER_CARD_NAME,
  MAX_EVOLUTION_DECK_SIZE,
  MAX_RESERVE_DECK_SIZE,
  MIN_RESERVE_DECK_SIZE,
} from '../../engine';
import { playSfx } from '../audio/sfx';
import { CardArtImage } from '../components/CardArtImage';
import { ElementIcon, LevelCrest } from '../components/CardIcons';
import { MultiverseHubModal } from '../components/MultiverseHubModal';
import { MuteToggleButton } from '../components/MuteToggleButton';
import { useUniverse } from '../context/UniverseContext';
import {
  CATEGORY_THEMES,
  ELEMENT_THEMES,
  resolveOption2CardFrame,
} from '../styles';
import { DeckCardInspector } from './DeckCardInspector';
import { ImportExportModal } from './ImportExportModal';

interface DeckEditorAppProps {
  onBackToBattle: (updatedDecks: CustomDeck[]) => void;
}

const LEVEL_FILTERS: Array<{ id: LevelBandFilter; label: string }> = [
  { id: 'ALL', label: 'All Lv' },
  { id: 'LV1_4', label: 'Lv 1–4' },
  { id: 'LV5_6', label: 'Lv 5–6' },
  { id: 'LV7_PLUS', label: 'Lv 7+' },
];

const SORT_OPTIONS: Array<{ id: LibrarySortBy; label: string }> = [
  { id: 'NAME', label: 'Name' },
  { id: 'LEVEL', label: 'Lv' },
  { id: 'ATK', label: 'ATK' },
  { id: 'DEF', label: 'DEF' },
];

function MiniCardBox({
  card,
  badgeText,
  muted = false,
  onTap,
  onInspect,
  categoryLabel,
}: {
  card: CardDefinition;
  badgeText: string;
  muted?: boolean;
  onTap: () => void;
  onInspect: () => void;
  categoryLabel?: string;
}) {
  const { activeUniverse } = useUniverse();
  const frame = resolveOption2CardFrame(
    card,
    activeUniverse.theme,
    activeUniverse.getAffinityColor,
  );
  const elLabel = isUnitCard(card) ? affinityIndexToElement(card.affinityIndex) : null;
  const elTheme = elLabel ? ELEMENT_THEMES[elLabel] : null;
  const catTheme = CATEGORY_THEMES[card.category];
  const pressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef<boolean>(false);

  const startPress = () => {
    longPressedRef.current = false;
    pressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      onInspect();
    }, 420);
  };

  const endPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const handleClick = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    onTap();
  };

  return (
    <div
      data-deck-card-tier={frame.tier}
      style={{
        borderColor: frame.outerBorder,
        background: frame.background,
        boxShadow: frame.boxShadow,
      }}
      className={`relative flex h-[86px] flex-col justify-between overflow-hidden rounded-lg border-[1.5px] p-1 text-left transition [@media(max-height:480px)]:h-[72px] ${
        muted ? 'opacity-45' : 'hover:brightness-110 active:scale-[0.97]'
      }`}
    >
      {(frame.tier === 'SPECIAL' ||
        frame.tier === 'EVOLVED' ||
        frame.tier === 'FIELD') && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[2px] z-[5] rounded-[5px] border"
          style={{ borderColor: `${frame.innerAccent}88` }}
        />
      )}
      <CardArtImage
        imagePath={card.imagePath}
        alt={card.name}
        scrimClassName="bg-gradient-to-b from-slate-950/70 via-slate-950/20 to-slate-950/90"
      />
      <button
        type="button"
        data-sfx="custom"
        onClick={() => {
          playSfx('cardSelect');
          handleClick();
        }}
        onPointerDown={startPress}
        onPointerUp={endPress}
        onPointerLeave={endPress}
        onPointerCancel={endPress}
        className="relative z-10 flex h-full w-full flex-col justify-between text-left"
      >
        <div className="flex items-center justify-between gap-0.5 pr-4">
          {elLabel && elTheme ? (
            <span
              className="flex h-3.5 w-3.5 items-center justify-center rounded-full border"
              style={{
                borderColor: frame.outerBorder,
                backgroundColor: `${frame.outerBorder}30`,
                color: frame.outerBorder,
              }}
            >
              <ElementIcon element={elLabel} className="h-2.5 w-2.5" />
            </span>
          ) : (
            <span
              className="rounded border bg-slate-950/85 px-1 text-[7px] font-black uppercase leading-tight"
              style={{ borderColor: `${frame.outerBorder}88`, color: frame.outerBorder }}
            >
              {categoryLabel ?? catTheme.label}
            </span>
          )}
          {frame.tier === 'EVOLVED' && (
            <span className="rounded bg-slate-950/90 px-0.5 text-[7px] font-black text-amber-200">
              ♛
            </span>
          )}
          {isUnimplementedCustomEffect(card) && (
            <span
              title="Needs Engine Code (CUSTOM_CODE)"
              className="rounded border border-amber-400/70 bg-amber-950/90 px-1 text-[6.5px] font-black text-amber-200"
            >
              CODE
            </span>
          )}
          {isUnitCard(card) && <LevelCrest level={card.level} compact />}
        </div>

        <div className="line-clamp-2 text-[8.5px] font-bold leading-[1.1] text-slate-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
          {card.name}
        </div>

        <div className="flex items-center justify-between gap-0.5 rounded bg-slate-950/85 px-1 py-0.5 font-mono text-[8px] font-bold">
          {isUnitCard(card) ? (
            <span className="truncate text-amber-200">
              {card.atk}/{card.def}
            </span>
          ) : (
            <span className="truncate font-sans text-[7.5px] text-slate-300">
              {card.subtype}
            </span>
          )}
          <span className="shrink-0 rounded bg-amber-500/25 px-1 text-[8px] font-black text-amber-200">
            {badgeText}
          </span>
        </div>
      </button>

      {/* Dedicated Info Icon to Inspect without adding/removing */}
      <button
        type="button"
        title={`Inspect ${card.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onInspect();
        }}
        className="absolute right-0.5 top-0.5 z-20 flex h-4 w-4 items-center justify-center rounded-full border border-slate-600/80 bg-slate-950/90 text-[8px] font-black text-slate-200 hover:border-amber-400 hover:text-amber-200"
      >
        i
      </button>
    </div>
  );
}

export function DeckEditorApp({ onBackToBattle }: DeckEditorAppProps) {
  const { activeUniverse, activeOverrideId } = useUniverse();
  const [hubOpen, setHubOpen] = useState(false);

  const [savedDecks, setSavedDecks] = useState<CustomDeck[]>(() =>
    loadCustomDecks(),
  );
  const universeSavedDecks = useMemo(
    () => savedDecks.filter((d) => d.universeId === activeUniverse.id),
    [savedDecks, activeUniverse.id],
  );

  const [workingDeck, setWorkingDeck] = useState<CustomDeck>(() => {
    const existing = loadCustomDecks().filter(
      (d) => d.universeId === activeUniverse.id,
    );
    if (existing.length > 0) return structuredClone(existing[0]);
    const defaultStarter = activeUniverse.starterDecks[0];
    return cloneStarterDeck(
      defaultStarter.id,
      `${defaultStarter.name} Custom`,
      activeUniverse.id,
    );
  });
  const [isDirty, setIsDirty] = useState<boolean>(() => {
    return (
      loadCustomDecks().filter((d) => d.universeId === activeUniverse.id)
        .length === 0
    );
  });

  // When activeUniverse changes via Multiverse Hub, switch deck workspace cleanly
  useEffect(() => {
    if (workingDeck.universeId === activeUniverse.id) return;
    if (universeSavedDecks.length > 0) {
      setWorkingDeck(structuredClone(universeSavedDecks[0]));
      setIsDirty(false);
    } else {
      const defaultStarter = activeUniverse.starterDecks[0];
      setWorkingDeck(
        cloneStarterDeck(
          defaultStarter.id,
          `${defaultStarter.name} Custom`,
          activeUniverse.id,
        ),
      );
      setIsDirty(true);
    }
    setFilter(DEFAULT_LIBRARY_FILTER);
    setInspectedCard(null);
  }, [activeUniverse, universeSavedDecks, workingDeck.universeId]);

  const [filter, setFilter] = useState<DeckLibraryFilter>(
    DEFAULT_LIBRARY_FILTER,
  );
  const [showStats, setShowStats] = useState<boolean>(false);
  const [showMoreFilters, setShowMoreFilters] = useState<boolean>(false);
  const [inspectedCard, setInspectedCard] = useState<CardDefinition | null>(
    null,
  );
  const [importExportOpen, setImportExportOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2200);
  };

  const categoryFilters = useMemo<Array<{ id: 'ALL' | CardCategory; label: string }>>(
    () => [
      { id: 'ALL', label: 'All' },
      { id: 'Normal Unit', label: 'Normal' },
      { id: 'Special Unit', label: 'Special' },
      { id: 'Evolved Unit', label: 'Evolved' },
      { id: 'Spell Card', label: activeUniverse.formatCategory('Spell Card') },
      { id: 'Divine Intervention', label: 'Field' },
      { id: 'Trap Card', label: activeUniverse.formatCategory('Trap Card') },
    ],
    [activeUniverse],
  );

  const affinityFilters = useMemo<
    Array<{ id: 'ALL' | ElementType; label: string; color?: string }>
  >(
    () => [
      { id: 'ALL', label: 'All' },
      ...activeUniverse.glossary.affinities.map((af) => ({
        id: affinityIndexToElement(af.index),
        label: af.label,
        color: af.color,
      })),
    ],
    [activeUniverse],
  );

  const tagFilters = useMemo<Array<{ id: 'ALL' | RaceType; label: string }>>(
    () => [
      { id: 'ALL', label: 'All Tags' },
      ...activeUniverse.glossary.tags.map((t) => ({
        id: tagIndexToRace(t.index),
        label: t.label,
      })),
    ],
    [activeUniverse],
  );

  const libraryCards = activeUniverse.cards;
  const filteredLibrary = useMemo(
    () => filterAndSortLibrary(libraryCards, filter),
    [libraryCards, filter],
  );

  const validation = useMemo(
    () => validateCustomDeck(workingDeck, activeUniverse.getCardById),
    [workingDeck, activeUniverse],
  );
  const stats = useMemo(() => computeDeckStats(workingDeck), [workingDeck]);
  const reserveStacks = useMemo(
    () => groupDeckCardStacks(workingDeck.reserveCardIds, activeUniverse.id),
    [workingDeck.reserveCardIds, activeUniverse.id],
  );
  const evolutionStacks = useMemo(
    () => groupDeckCardStacks(workingDeck.evolutionCardIds, activeUniverse.id),
    [workingDeck.evolutionCardIds, activeUniverse.id],
  );

  const isSavedInStorage = universeSavedDecks.some(
    (d) => d.id === workingDeck.id,
  );

  const handleSelectDeckOption = (value: string) => {
    if (value === '__NEW__') {
      setWorkingDeck(createEmptyDeck('New Custom Deck', activeUniverse.id));
      setIsDirty(true);
      showNotice('Created new empty draft deck');
      return;
    }
    if (value.startsWith('__CLONE__:')) {
      const starterId = value.slice('__CLONE__:'.length);
      const template = activeUniverse.starterDecks.find((d) => d.id === starterId);
      if (!template) return;
      const cloned = cloneStarterDeck(template.id, undefined, activeUniverse.id);
      setWorkingDeck(cloned);
      setIsDirty(true);
      showNotice(`Cloned ${template.name} template`);
      return;
    }
    const found = universeSavedDecks.find((d) => d.id === value);
    if (found) {
      setWorkingDeck(structuredClone(found));
      setIsDirty(false);
    }
  };

  const handleSave = () => {
    const nextList = saveCustomDeck(workingDeck);
    setSavedDecks(nextList);
    setIsDirty(false);
    showNotice(
      validation.valid
        ? `Saved "${workingDeck.name}" (Legal)`
        : `Saved draft "${workingDeck.name}" (${validation.shortReason})`,
    );
  };

  const handleCloneCurrent = () => {
    const cloned = cloneCustomDeck(workingDeck);
    const nextList = saveCustomDeck(cloned);
    setSavedDecks(nextList);
    setWorkingDeck(cloned);
    setIsDirty(false);
    showNotice(`Cloned as "${cloned.name}"`);
  };

  const handleDeleteCurrent = () => {
    if (!isSavedInStorage) {
      const defaultStarter = activeUniverse.starterDecks[0];
      const fallback =
        universeSavedDecks[0] ??
        cloneStarterDeck(
          defaultStarter.id,
          `${defaultStarter.name} Custom`,
          activeUniverse.id,
        );
      setWorkingDeck(structuredClone(fallback));
      setIsDirty(universeSavedDecks.length === 0);
      showNotice('Discarded unsaved draft');
      return;
    }
    const nextList = deleteCustomDeck(workingDeck.id);
    setSavedDecks(nextList);
    const nextInUniverse = nextList.filter(
      (d) => d.universeId === activeUniverse.id,
    );
    if (nextInUniverse.length > 0) {
      setWorkingDeck(structuredClone(nextInUniverse[0]));
      setIsDirty(false);
    } else {
      setWorkingDeck(createEmptyDeck('New Custom Deck', activeUniverse.id));
      setIsDirty(true);
    }
    showNotice(`Deleted "${workingDeck.name}"`);
  };

  const handleAddCard = (cardId: string) => {
    const check = canAddCardToDeck(workingDeck, cardId);
    if (!check.allowed) {
      showNotice(check.reason ?? 'Cannot add card');
      return;
    }
    setWorkingDeck((prev) => addCardToDeck(prev, cardId));
    setIsDirty(true);
  };

  const handleRemoveCard = (cardId: string, zone: 'reserve' | 'evolution') => {
    setWorkingDeck((prev) => removeCardFromDeck(prev, cardId, zone));
    setIsDirty(true);
  };

  const handleImportDeck = (imported: CustomDeck) => {
    const nextList = saveCustomDeck(imported);
    setSavedDecks(nextList);
    setWorkingDeck(imported);
    setIsDirty(false);
    showNotice(`Imported & saved "${imported.name}"`);
  };

  const handleSortToggle = (sortBy: LibrarySortBy) => {
    setFilter((prev) => ({
      ...prev,
      sortBy,
      sortDir:
        prev.sortBy === sortBy
          ? prev.sortDir === 'ASC'
            ? 'DESC'
            : 'ASC'
          : sortBy === 'NAME'
            ? 'ASC'
            : 'DESC',
    }));
  };

  const hasActiveFilters =
    filter.search.trim().length > 0 ||
    filter.category !== 'ALL' ||
    filter.element !== 'ALL' ||
    filter.race !== 'ALL' ||
    filter.levelBand !== 'ALL';

  return (
    <div
      data-deck-editor="landscape"
      className="relative flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#0b101d] via-[#090d17] to-[#05070e] text-slate-100"
    >
      {/* === COMPACT LANDSCAPE HEADER BAR === */}
      <header className="shrink-0 border-b border-amber-500/25 bg-slate-950/95 px-3 py-2 [@media(max-height:480px)]:px-2 [@media(max-height:480px)]:py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onBackToBattle(savedDecks)}
            className="min-h-[32px] shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-extrabold text-slate-200 hover:border-amber-400/60 hover:text-amber-200"
          >
            ← Play
          </button>

          {/* Deck Selector Dropdown */}
          <select
            aria-label="Select Deck or Template"
            value={isSavedInStorage ? workingDeck.id : '__DRAFT__'}
            onChange={(e) => handleSelectDeckOption(e.target.value)}
            className="min-h-[32px] min-w-[140px] max-w-[240px] flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-bold text-slate-100 focus:border-amber-400 focus:outline-none"
          >
            {!isSavedInStorage && (
              <option value="__DRAFT__">◆ {workingDeck.name} (Unsaved)</option>
            )}
            {universeSavedDecks.length > 0 && (
              <optgroup label="Saved Custom Decks">
                {universeSavedDecks.map((d) => {
                  const v = validateCustomDeck(d, activeUniverse.getCardById);
                  return (
                    <option key={d.id} value={d.id}>
                      {v.valid ? '✓' : '⚠'} {d.name} ({d.reserveCardIds.length}+
                      {d.evolutionCardIds.length})
                    </option>
                  );
                })}
              </optgroup>
            )}
            <optgroup label="Create / Clone Template">
              <option value="__NEW__">+ New Empty Deck</option>
              {activeUniverse.starterDecks.map((starter) => (
                <option key={starter.id} value={`__CLONE__:${starter.id}`}>
                  ⧉ Clone: {starter.name}
                </option>
              ))}
            </optgroup>
          </select>

          {/* Deck Name Input */}
          <input
            type="text"
            value={workingDeck.name}
            onChange={(e) => {
              setWorkingDeck((prev) => ({ ...prev, name: e.target.value }));
              setIsDirty(true);
            }}
            placeholder="Deck Name"
            maxLength={32}
            className="min-h-[32px] min-w-[110px] flex-1 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1 text-xs font-bold text-amber-100 focus:border-amber-400 focus:outline-none"
          />

          {/* Validation Status Pill */}
          <span
            title={
              [...validation.errors, ...(validation.warnings ?? [])].join('\n') ||
              'Legal Deck'
            }
            className={`shrink-0 rounded-full border px-2 py-1 text-[9.5px] font-extrabold ${
              !validation.valid
                ? 'border-rose-400/60 bg-rose-950/70 text-rose-200'
                : (validation.warnings?.length ?? 0) > 0
                  ? 'border-amber-400/70 bg-amber-950/70 text-amber-200'
                  : 'border-emerald-400/60 bg-emerald-950/70 text-emerald-200'
            }`}
          >
            {!validation.valid
              ? '⚠ Invalid'
              : (validation.warnings?.length ?? 0) > 0
                ? '⚠ Needs Code'
                : '✓ Legal'}
          </span>

          {/* Deck Actions */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleSave}
              className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-[10px] font-extrabold transition ${
                isDirty
                  ? 'border-amber-300 bg-amber-600 text-white shadow'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-amber-400/60'
              }`}
            >
              {isDirty ? 'Save*' : 'Save'}
            </button>
            <button
              type="button"
              onClick={handleCloneCurrent}
              title="Clone Current Deck"
              className="min-h-[32px] rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-300 hover:border-cyan-400/60 hover:text-cyan-200"
            >
              Clone
            </button>
            <button
              type="button"
              onClick={() => setImportExportOpen(true)}
              title="Import or Export Deck JSON"
              className="min-h-[32px] rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-300 hover:border-amber-400/60 hover:text-amber-200"
            >
              JSON
            </button>
            <button
              type="button"
              onClick={handleDeleteCurrent}
              title="Delete Deck"
              className="min-h-[32px] rounded-lg border border-rose-500/40 bg-rose-950/50 px-2 py-1 text-[10px] font-bold text-rose-300 hover:bg-rose-900/60"
            >
              Del
            </button>
            <button
              type="button"
              onClick={() => setHubOpen(true)}
              title="Open Multiverse Hub"
              className="yiny-compact-hide inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-amber-400/45 bg-slate-900 px-2 py-1 text-[9px] font-extrabold text-amber-200 hover:border-amber-300"
            >
              <span
                className="inline-block h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: activeUniverse.theme.borderAccent }}
              />
              <span className="max-w-[82px] truncate">
                {activeUniverse.manifest.title}
              </span>
              {activeOverrideId && (
                <span className="rounded bg-fuchsia-600/80 px-1 text-[7px] font-black text-white">
                  DEV
                </span>
              )}
            </button>
            <span className="yiny-compact-hide">
              <MuteToggleButton />
            </span>
          </div>
        </div>

        {!validation.valid && validation.shortReason && (
          <div className="mt-1 rounded border border-rose-500/35 bg-rose-950/40 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
            ⚠ {validation.shortReason}
          </div>
        )}
      </header>

      {/* Floating Toast */}
      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-14 z-40 -translate-x-1/2 rounded-lg border border-amber-400/70 bg-slate-950/95 px-3.5 py-1.5 text-center text-[11px] font-bold text-amber-200 shadow-xl">
          {toast}
        </div>
      )}

      {/* === HORIZONTAL 2-COLUMN LANDSCAPE SPLIT VIEW (48% Active Deck | 52% Card Library) === */}
      <div
        data-deck-split="horizontal"
        className="grid min-h-0 flex-1 grid-cols-[minmax(0,48%)_minmax(0,52%)] overflow-hidden"
      >
        {/* === LEFT PANE (~48%): ACTIVE DECK BUILDER === */}
        <section
          data-deck-pane="active"
          className="flex min-h-0 min-w-0 flex-col border-r border-amber-500/25 bg-slate-950/60"
        >
          <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-slate-800/80 px-2.5 py-1.5 [@media(max-height:480px)]:py-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold">
              <span
                className={
                  stats.reserveCount >= MIN_RESERVE_DECK_SIZE &&
                  stats.reserveCount <= MAX_RESERVE_DECK_SIZE
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }
              >
                Reserve: {stats.reserveCount}/{MIN_RESERVE_DECK_SIZE}–
                {MAX_RESERVE_DECK_SIZE}
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-violet-300">
                Evo: {stats.evolutionCount}/{MAX_EVOLUTION_DECK_SIZE}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="yiny-compact-hide text-[9px] text-slate-500">
                Tap to remove
              </span>
              <button
                type="button"
                onClick={() => setShowStats((v) => !v)}
                className={`min-h-[28px] rounded-md border px-2 py-0.5 text-[9.5px] font-bold ${
                  showStats
                    ? 'border-amber-400/70 bg-amber-950/60 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                }`}
              >
                📊 Stats
              </button>
            </div>
          </div>

          {/* Toggleable Compact Deck Curve & Affinity Summary */}
          {showStats && (
            <div className="shrink-0 border-b border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-[9.5px]">
              <div className="flex flex-wrap items-center justify-between gap-1 text-slate-200">
                <span>
                  Units: <b>{stats.totalUnits}</b> (Lv1–4:{' '}
                  <b className="text-emerald-300">{stats.freeDeployUnits}</b> •
                  Lv5+:{' '}
                  <b className="text-amber-300">{stats.promotedUnits}</b>)
                </span>
                <span>
                  Sp:<b>{stats.spells}</b> • Fld:<b>{stats.divineInterventions}</b>{' '}
                  • Tr:<b>{stats.traps}</b>
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[9px] text-slate-300">
                {activeUniverse.glossary.affinities.map((af) => {
                  const key = affinityIndexToElement(af.index);
                  return (
                    <span
                      key={af.index}
                      className="inline-flex items-center gap-1"
                      style={{ color: af.color }}
                    >
                      <span
                        className="inline-block h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: af.color }}
                      />
                      {af.label}: {stats.elements[key]}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reserve Zone Scrollable Card Grid */}
          <div className="hand-scroll min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
            {reserveStacks.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-800 px-3 text-center text-xs text-slate-500">
                Tap cards in the Catalog on the right to build your Reserve Zone (20–30)
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 lg:grid-cols-4 2xl:grid-cols-5 [@media(max-height:480px)]:grid-cols-3">
                {reserveStacks.map(({ card, quantity }) => (
                  <MiniCardBox
                    key={card.id}
                    card={card}
                    badgeText={`×${quantity}`}
                    categoryLabel={activeUniverse.formatCategory(card.category)}
                    onTap={() => handleRemoveCard(card.id, 'reserve')}
                    onInspect={() => setInspectedCard(card)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Dedicated Evolution Zone Strip */}
          <div className="shrink-0 border-t border-amber-400/25 bg-slate-950/85 px-2 py-1.5 [@media(max-height:480px)]:py-1">
            <div className="flex items-center gap-1.5">
              <div className="shrink-0 text-[8.5px] font-extrabold uppercase tracking-wider text-amber-200/90">
                Evo
                <br />
                {stats.evolutionCount}/{MAX_EVOLUTION_DECK_SIZE}
              </div>
              <div className="hand-scroll flex flex-1 gap-1.5 overflow-x-auto pb-0.5">
                {evolutionStacks.length === 0 ? (
                  <div className="flex h-[40px] w-full items-center justify-center rounded border border-dashed border-amber-400/30 text-[10px] text-slate-400">
                    Evolution Zone (0–5 Evolved Units)
                  </div>
                ) : (
                  evolutionStacks.map(({ card, quantity }) => {
                    const evoFrame = resolveOption2CardFrame(
                      card,
                      activeUniverse.theme,
                      activeUniverse.getAffinityColor,
                    );
                    return (
                      <div
                        key={card.id}
                        style={{
                          borderColor: evoFrame.outerBorder,
                          background: evoFrame.background,
                          boxShadow: 'inset 0 0 0 1px rgba(229,192,123,0.55)',
                        }}
                        className="relative flex h-[40px] min-w-[126px] shrink-0 items-center justify-between gap-1 rounded-md border px-2 pr-6 text-left"
                      >
                        <button
                          type="button"
                          onClick={() => handleRemoveCard(card.id, 'evolution')}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-[9.5px] font-bold text-amber-50">
                            ♛ {card.name}
                          </div>
                          {isUnitCard(card) && (
                            <div className="font-mono text-[8px] text-amber-200">
                              ◆{card.level} • {card.atk}/{card.def}
                            </div>
                          )}
                        </button>
                        <span className="rounded bg-slate-950/80 px-1 font-mono text-[9px] font-black text-amber-200">
                          ×{quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setInspectedCard(card)}
                          className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full border border-amber-300/60 bg-slate-950 text-[8px] font-black text-amber-200"
                        >
                          i
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </section>

        {/* === RIGHT PANE (~52%): CARD LIBRARY / CATALOG === */}
        <section
          data-deck-pane="catalog"
          className="flex min-h-0 min-w-0 flex-col bg-slate-950/90"
        >
          {/* Search + Filter Pills + Sort Controls */}
          <div className="shrink-0 space-y-1.5 border-b border-slate-800/80 px-2.5 py-1.5 [@media(max-height:480px)]:space-y-1 [@media(max-height:480px)]:py-1">
            <div className="flex items-center gap-1.5">
              <input
                type="search"
                value={filter.search}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, search: e.target.value }))
                }
                placeholder="Search card name, effect, tag..."
                className="min-h-[32px] min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowMoreFilters((v) => !v)}
                className={`min-h-[32px] shrink-0 rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
                  showMoreFilters ||
                  filter.race !== 'ALL' ||
                  filter.levelBand !== 'ALL'
                    ? 'border-cyan-400/70 bg-cyan-950/60 text-cyan-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                Filters
              </button>
            </div>

            {/* Row 1: Category Filter Pills */}
            <div className="hand-scroll flex gap-1 overflow-x-auto pb-0.5">
              {categoryFilters.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    setFilter((prev) => ({ ...prev, category: c.id }))
                  }
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[9.5px] font-bold transition ${
                    filter.category === c.id
                      ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Row 2: Affinity Filter Pills + Sort Controls */}
            <div className="flex items-center justify-between gap-1.5">
              <div className="hand-scroll flex gap-1 overflow-x-auto pb-0.5">
                {affinityFilters.map((el) => (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() =>
                      setFilter((prev) => ({ ...prev, element: el.id }))
                    }
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-bold transition ${
                      filter.element === el.id
                        ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {el.color && (
                      <span
                        className="inline-block h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: el.color }}
                      />
                    )}
                    {el.label}
                  </button>
                ))}
              </div>

              <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-slate-800 bg-slate-900 p-0.5">
                {SORT_OPTIONS.map((opt) => {
                  const active = filter.sortBy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSortToggle(opt.id)}
                      className={`rounded px-1.5 py-0.5 text-[8.5px] font-extrabold ${
                        active
                          ? 'bg-amber-600/80 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                      {active ? (filter.sortDir === 'ASC' ? '↑' : '↓') : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Expandable Row 3: Level Band + Tag Pills */}
            {showMoreFilters && (
              <div className="space-y-1 border-t border-slate-800/80 pt-1">
                <div className="hand-scroll flex gap-1 overflow-x-auto pb-0.5">
                  {LEVEL_FILTERS.map((lv) => (
                    <button
                      key={lv.id}
                      type="button"
                      onClick={() =>
                        setFilter((prev) => ({ ...prev, levelBand: lv.id }))
                      }
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold ${
                        filter.levelBand === lv.id
                          ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                          : 'border-slate-800 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {lv.label}
                    </button>
                  ))}
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={() => setFilter(DEFAULT_LIBRARY_FILTER)}
                      className="shrink-0 rounded-full border border-rose-500/50 bg-rose-950/60 px-2 py-0.5 text-[9px] font-bold text-rose-200"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="hand-scroll flex gap-1 overflow-x-auto pb-0.5">
                  {tagFilters.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() =>
                        setFilter((prev) => ({ ...prev, race: r.id }))
                      }
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold ${
                        filter.race === r.id
                          ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                          : 'border-slate-800 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Card Library Scrollable Grid */}
          <div className="hand-scroll min-h-0 flex-1 overflow-y-auto px-2.5 py-1.5">
            <div className="mb-1 flex items-center justify-between text-[9px] text-slate-500">
              <span>
                Catalog ({filteredLibrary.length}/{libraryCards.length} unique)
              </span>
              <span>Tap to add • &ldquo;i&rdquo; to inspect</span>
            </div>
            {filteredLibrary.length === 0 ? (
              <div className="mt-6 text-center text-xs text-slate-500">
                No cards match your current filters.
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 pb-4 lg:grid-cols-4 2xl:grid-cols-5 [@media(max-height:480px)]:grid-cols-3">
                {filteredLibrary.map((card) => {
                  const copies = getCardCopyCountById(workingDeck, card.id);
                  const addCheck = canAddCardToDeck(workingDeck, card.id);
                  return (
                    <MiniCardBox
                      key={card.id}
                      card={card}
                      badgeText={`${copies}/${MAX_COPIES_PER_CARD_NAME}`}
                      categoryLabel={activeUniverse.formatCategory(card.category)}
                      muted={!addCheck.allowed}
                      onTap={() => handleAddCard(card.id)}
                      onInspect={() => setInspectedCard(card)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Modals & Drawers */}
      <DeckCardInspector
        card={inspectedCard}
        deck={workingDeck}
        onClose={() => setInspectedCard(null)}
        onAdd={handleAddCard}
        onRemove={handleRemoveCard}
      />

      <ImportExportModal
        open={importExportOpen}
        deck={workingDeck}
        onClose={() => setImportExportOpen(false)}
        onImportDeck={handleImportDeck}
      />

      <MultiverseHubModal
        open={hubOpen}
        onClose={() => setHubOpen(false)}
      />
    </div>
  );
}

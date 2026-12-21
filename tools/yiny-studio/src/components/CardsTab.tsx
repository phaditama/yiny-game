import { useMemo, useState } from 'react';
import {
  ALL_AFFINITY_INDICES,
  ALL_TAG_INDICES,
  isUnitCard,
  type AffinityIndex,
  type CardCategory,
  type CardDefinition,
  type DivineInterventionCard,
  type EffectDefinition,
  type EvolvedUnitCard,
  type NormalUnitCard,
  type SpecialUnitCard,
  type SpellCard,
  type SpellSubtype,
  type TagIndex,
  type TrapCard,
  type TrapSubtype,
  type UnitKeyword,
  type UniverseCardSkinOverride,
  type UniverseGlossary,
} from '../../../../src/data/types';
import {
  UNIVERSAL_CATEGORY_LABELS,
  UNIVERSAL_TRIGGER_LABELS,
  generateEffectText,
} from '../../../../src/engine/effectText';
import {
  TRIGGER_TO_EXPECTED_SUBTYPE,
  validateCardDefinition,
} from '../../../../src/engine/effectValidator';
import type { StudioUniverseBundle } from '../api';
import { ArtworkCropper } from './ArtworkCropper';
import { BlueprintValidatorPanel } from './BlueprintValidatorPanel';
import { CardPreview } from './CardPreview';

interface CardsTabProps {
  activeUniverse: StudioUniverseBundle;
  allUniverses: StudioUniverseBundle[];
  sharedCards: CardDefinition[];
  sharedArtFiles: string[];
  effects: Record<string, EffectDefinition>;
  selectedCardId: string;
  onSelectCard: (id: string) => void;
  onUpdateUniverseCard: (card: CardDefinition) => void;
  onCreateUniverseCard: (card: CardDefinition) => void;
  onDeleteUniverseCard: (id: string) => void;
  onUpdateSharedCard: (card: CardDefinition) => void;
  onCreateSharedCard: (card: CardDefinition) => void;
  onDeleteSharedCard: (id: string) => void;
  onPromoteToShared: (cardId: string) => void;
  onForkSharedToUniverse: (cardId: string) => void;
  onUpdateSkinOverride: (
    cardId: string,
    override: UniverseCardSkinOverride | null,
  ) => void;
  onSaveCards: () => void;
  savingCards: boolean;
  dirtyCards: boolean;
  onJumpToEffect: (effectId: string) => void;
  onRefreshWorkspace: () => Promise<void>;
}

const CATEGORIES: CardCategory[] = [
  'Normal Unit',
  'Special Unit',
  'Evolved Unit',
  'Spell Card',
  'Divine Intervention',
  'Trap Card',
];

const UNIT_KEYWORDS: UnitKeyword[] = [
  'On Deploy',
  'On Reveal',
  'On Fallen',
  'Active (Once per turn)',
  'Ongoing',
];

const SPELL_SUBTYPES: SpellSubtype[] = ['Instant', 'Relic / Gear', 'Aura'];
const TRAP_SUBTYPES: TrapSubtype[] = ['Snare', 'Counter'];

function categoryLabel(cat: CardCategory, glossary: UniverseGlossary): string {
  switch (cat) {
    case 'Normal Unit':
      return glossary.categories.normalUnit;
    case 'Special Unit':
      return glossary.categories.specialUnit;
    case 'Evolved Unit':
      return glossary.categories.evolvedUnit;
    case 'Spell Card':
      return glossary.categories.spell;
    case 'Divine Intervention':
      return UNIVERSAL_CATEGORY_LABELS.field;
    case 'Trap Card':
      return glossary.categories.trap;
  }
}

function unitKeywordLabel(kw: UnitKeyword): string {
  return kw === 'On Fallen' ? UNIVERSAL_TRIGGER_LABELS.ON_FALLEN : kw;
}

function findFallbackEffectId(
  category: CardCategory,
  effects: Record<string, EffectDefinition>,
): string {
  const list = Object.values(effects);
  const matching = list.find((e) =>
    TRIGGER_TO_EXPECTED_SUBTYPE[e.trigger]?.categories.includes(category),
  );
  return matching?.id ?? list[0]?.id ?? 'CUSTOM_EFFECT';
}

function convertCardCategory(
  card: CardDefinition,
  nextCat: CardCategory,
  effects: Record<string, EffectDefinition>,
  unitPoolIds: string[],
): CardDefinition {
  const base = {
    id: card.id,
    printIds: card.printIds,
    scope: card.scope,
    ...(card.scope === 'UNIVERSE' && card.universeId ? { universeId: card.universeId } : {}),
    name: card.name,
    text: card.text,
    designNotes: card.designNotes,
    ...(card.lore !== undefined ? { lore: card.lore } : {}),
    ...(card.imagePath ? { imagePath: card.imagePath } : {}),
  };

  const prevAffinity: AffinityIndex = isUnitCard(card) ? card.affinityIndex : 0;
  const prevTag: TagIndex = isUnitCard(card) ? card.tagIndex : 0;
  const prevLevel = isUnitCard(card) ? card.level : 4;
  const prevAtk = isUnitCard(card) ? card.atk : 1500;
  const prevDef = isUnitCard(card) ? card.def : 1200;

  if (nextCat === 'Normal Unit') {
    const out: NormalUnitCard = {
      ...base,
      deckZone: 'Reserve Zone',
      category: 'Normal Unit',
      subtype: null,
      affinityIndex: prevAffinity,
      tagIndex: prevTag,
      level: Math.min(8, Math.max(1, prevLevel)),
      atk: prevAtk,
      def: prevDef,
      effectId: null,
    };
    return out;
  }

  const nextEffectId =
    card.effectId && effects[card.effectId]
      ? card.effectId
      : findFallbackEffectId(nextCat, effects);

  if (nextCat === 'Special Unit') {
    const out: SpecialUnitCard = {
      ...base,
      deckZone: 'Reserve Zone',
      category: 'Special Unit',
      subtype: 'On Deploy',
      affinityIndex: prevAffinity,
      tagIndex: prevTag,
      level: Math.min(8, Math.max(1, prevLevel)),
      atk: prevAtk,
      def: prevDef,
      effectId: nextEffectId,
    };
    return out;
  }

  if (nextCat === 'Evolved Unit') {
    const matA = unitPoolIds[0] ?? 'MAT-01';
    const matB = unitPoolIds[1] ?? matA;
    const out: EvolvedUnitCard = {
      ...base,
      deckZone: 'Evolution Zone',
      category: 'Evolved Unit',
      subtype: 'Ongoing',
      affinityIndex: prevAffinity,
      tagIndex: prevTag,
      level: Math.max(6, prevLevel),
      atk: Math.max(2200, prevAtk),
      def: Math.max(1600, prevDef),
      materials:
        card.category === 'Evolved Unit' && card.materials.length >= 2
          ? card.materials
          : [matA, matB],
      effectId: nextEffectId,
    };
    return out;
  }

  if (nextCat === 'Spell Card') {
    const out: SpellCard = {
      ...base,
      deckZone: 'Reserve Zone',
      category: 'Spell Card',
      subtype: 'Instant',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: nextEffectId,
    };
    return out;
  }

  if (nextCat === 'Divine Intervention') {
    const out: DivineInterventionCard = {
      ...base,
      deckZone: 'Reserve Zone',
      category: 'Divine Intervention',
      subtype: 'Field',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: nextEffectId,
    };
    return out;
  }

  const out: TrapCard = {
    ...base,
    deckZone: 'Reserve Zone',
    category: 'Trap Card',
    subtype: 'Snare',
    affinityIndex: null,
    tagIndex: null,
    level: null,
    atk: null,
    def: null,
    effectId: nextEffectId,
  };
  return out;
}

export function CardsTab({
  activeUniverse,
  allUniverses,
  sharedCards,
  sharedArtFiles,
  effects,
  selectedCardId,
  onSelectCard,
  onUpdateUniverseCard,
  onCreateUniverseCard,
  onDeleteUniverseCard,
  onUpdateSharedCard,
  onCreateSharedCard,
  onDeleteSharedCard,
  onPromoteToShared,
  onForkSharedToUniverse,
  onUpdateSkinOverride,
  onSaveCards,
  savingCards,
  dirtyCards,
  onJumpToEffect,
  onRefreshWorkspace,
}: CardsTabProps) {
  const { manifest, glossary, theme, cards: universeCards, artFiles: universeArtFiles } =
    activeUniverse;

  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'UNIVERSE' | 'SHARED'>('ALL');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<CardCategory | 'ALL'>('ALL');
  const [affinityFilter, setAffinityFilter] = useState<AffinityIndex | 'ALL'>('ALL');
  const [previewSkinned, setPreviewSkinned] = useState(true);
  const [artVersion, setArtVersion] = useState(0);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newScope, setNewScope] = useState<'UNIVERSE' | 'SHARED'>('UNIVERSE');
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<CardCategory>('Normal Unit');
  const [newErr, setNewErr] = useState<string | null>(null);

  const combinedCards = useMemo(
    () => [...universeCards, ...sharedCards],
    [universeCards, sharedCards],
  );

  const cardNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of combinedCards) {
      const ov = manifest.skinOverrides?.[c.id];
      map.set(c.id, ov?.name || c.name);
    }
    return map;
  }, [combinedCards, manifest.skinOverrides]);

  const unitMaterialCandidates = useMemo(
    () =>
      combinedCards.filter(
        (c) =>
          (c.category === 'Normal Unit' || c.category === 'Special Unit') &&
          c.deckZone === 'Reserve Zone',
      ),
    [combinedCards],
  );

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return combinedCards.filter((c) => {
      if (scopeFilter !== 'ALL' && c.scope !== scopeFilter) return false;
      if (catFilter !== 'ALL' && c.category !== catFilter) return false;
      if (affinityFilter !== 'ALL') {
        if (!isUnitCard(c) || c.affinityIndex !== affinityFilter) return false;
      }
      if (!q) return true;
      const ovName = manifest.skinOverrides?.[c.id]?.name ?? '';
      return `${c.id} ${c.name} ${ovName} ${c.category} ${c.effectId ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [combinedCards, scopeFilter, catFilter, affinityFilter, search, manifest.skinOverrides]);

  const selectedCard =
    combinedCards.find((c) => c.id === selectedCardId) ??
    filteredCards[0] ??
    combinedCards[0];

  const selectedEffect = selectedCard?.effectId ? effects[selectedCard.effectId] : undefined;

  const sharedImpact = useMemo(() => {
    if (!selectedCard || selectedCard.scope !== 'SHARED') return null;
    let universesCount = 0;
    let starterDecksCount = 0;
    for (const u of allUniverses) {
      const allowed =
        u.manifest.sharedPoolPolicy === 'ALL' ||
        (u.manifest.sharedPoolPolicy === 'WHITELIST' &&
          (u.manifest.sharedCardIds ?? []).includes(selectedCard.id));
      if (allowed) universesCount += 1;
      for (const d of u.decks) {
        const inDeck =
          d.reserveZone.some((e) => e.cardId === selectedCard.id) ||
          d.evolutionZone.some((e) => e.cardId === selectedCard.id);
        if (inDeck) starterDecksCount += 1;
      }
    }
    return { universesCount, starterDecksCount };
  }, [selectedCard, allUniverses]);

  const activeSkinOverride: UniverseCardSkinOverride | undefined =
    selectedCard?.scope === 'SHARED' ? manifest.skinOverrides?.[selectedCard.id] : undefined;

  const previewCard = useMemo(() => {
    if (!selectedCard) return undefined;
    if (selectedCard.scope === 'SHARED' && previewSkinned && activeSkinOverride) {
      return {
        ...selectedCard,
        ...(activeSkinOverride.name ? { name: activeSkinOverride.name } : {}),
        ...(activeSkinOverride.lore !== undefined ? { lore: activeSkinOverride.lore } : {}),
        ...(activeSkinOverride.imagePath ? { imagePath: activeSkinOverride.imagePath } : {}),
      };
    }
    return selectedCard;
  }, [selectedCard, previewSkinned, activeSkinOverride]);

  const validation = useMemo(
    () =>
      selectedCard
        ? validateCardDefinition(selectedCard, combinedCards, effects)
        : { valid: true, errors: [], warnings: [] },
    [selectedCard, combinedCards, effects],
  );

  const compatibleEffects = useMemo(() => {
    if (!selectedCard || selectedCard.category === 'Normal Unit') return [];
    return Object.values(effects)
      .filter((e) => {
        const spec = TRIGGER_TO_EXPECTED_SUBTYPE[e.trigger];
        return spec?.categories.includes(selectedCard.category);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedCard, effects]);

  const updateCurrentCard = (next: CardDefinition) => {
    // Auto-sync rules text for BLOCK effects
    let synced = next;
    if (next.category !== 'Normal Unit' && next.effectId) {
      const eff = effects[next.effectId];
      if (eff && eff.mode === 'BLOCK') {
        const materials =
          next.category === 'Evolved Unit'
            ? next.materials.map((m) => cardNameById.get(m) ?? m)
            : undefined;
        synced = {
          ...next,
          text: generateEffectText(eff, { category: next.category, materials }, glossary),
        };
      }
    }

    if (synced.scope === 'SHARED') {
      onUpdateSharedCard(synced);
    } else {
      onUpdateUniverseCard(synced);
    }
  };

  const handleOpenNew = () => {
    const prefix =
      newScope === 'SHARED'
        ? 'SH'
        : manifest.id
            .split('-')
            .map((w) => w[0] ?? 'U')
            .join('')
            .toUpperCase()
            .slice(0, 3);
    const num = String(
      (newScope === 'SHARED' ? sharedCards.length : universeCards.length) + 1,
    ).padStart(2, '0');
    setNewId(`${prefix}-${num}`);
    setNewName('');
    setNewCat('Normal Unit');
    setNewErr(null);
    setNewModalOpen(true);
  };

  const handleCreateCard = () => {
    const id = newId.trim().toUpperCase();
    const name = newName.trim();
    if (!/^[A-Z0-9-]+$/.test(id)) {
      setNewErr('Card ID must use uppercase letters, numbers, and hyphens (e.g. WE-01 or SH-03).');
      return;
    }
    if (
      sharedCards.some((c) => c.id === id) ||
      allUniverses.some((u) => u.cards.some((c) => c.id === id))
    ) {
      setNewErr(`Card ID "${id}" already exists in the Multiverse.`);
      return;
    }
    if (!name) {
      setNewErr('Card name is required.');
      return;
    }

    const baseNormal: NormalUnitCard = {
      id,
      printIds: [id],
      scope: newScope,
      ...(newScope === 'UNIVERSE' ? { universeId: manifest.id } : {}),
      name,
      deckZone: 'Reserve Zone',
      category: 'Normal Unit',
      subtype: null,
      affinityIndex: 0,
      tagIndex: 0,
      level: 4,
      atk: 1500,
      def: 1200,
      effectId: null,
      text: 'A stalwart combatant forged for the Nexus.',
      designNotes: '',
    };

    const created =
      newCat === 'Normal Unit'
        ? baseNormal
        : convertCardCategory(
            baseNormal,
            newCat,
            effects,
            unitMaterialCandidates.map((c) => c.id),
          );

    if (newScope === 'SHARED') {
      onCreateSharedCard(created);
    } else {
      onCreateUniverseCard(created);
    }
    setNewModalOpen(false);
  };

  const handleDeleteCurrent = () => {
    if (!selectedCard) return;
    if (
      !window.confirm(
        `Delete ${selectedCard.scope} card "${selectedCard.name}" (${selectedCard.id})?`,
      )
    ) {
      return;
    }
    if (selectedCard.scope === 'SHARED') {
      onDeleteSharedCard(selectedCard.id);
    } else {
      onDeleteUniverseCard(selectedCard.id);
    }
  };

  const patchSkin = (patch: Partial<UniverseCardSkinOverride>) => {
    if (!selectedCard || selectedCard.scope !== 'SHARED') return;
    const next: UniverseCardSkinOverride = { ...(activeSkinOverride ?? {}), ...patch };
    if (!next.name) delete next.name;
    if (next.lore === undefined || next.lore === '') delete next.lore;
    if (!next.imagePath) delete next.imagePath;
    onUpdateSkinOverride(
      selectedCard.id,
      Object.keys(next).length > 0 ? next : null,
    );
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[290px_minmax(0,1fr)_325px] gap-3 p-3">
      {/* === COLUMN 1: CARD LIST === */}
      <aside className="flex min-h-0 flex-col rounded-xl border border-amber-500/20 bg-[#0a0e1a] shadow-lg">
        <div className="shrink-0 space-y-2 border-b border-slate-800 p-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
              Cards ({filteredCards.length}/{combinedCards.length})
            </span>
            <button
              type="button"
              onClick={handleOpenNew}
              className="rounded-md border border-amber-400/60 bg-amber-600/80 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 hover:bg-amber-500"
            >
              + New Card
            </button>
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, ID, effect…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />

          {/* Scope Toggle */}
          <div className="grid grid-cols-3 gap-1">
            {(['ALL', 'UNIVERSE', 'SHARED'] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => setScopeFilter(sc)}
                className={`rounded-md border py-1 text-[10px] font-extrabold ${
                  scopeFilter === sc
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}
              >
                {sc === 'ALL'
                  ? 'All'
                  : sc === 'UNIVERSE'
                    ? `Universe (${universeCards.length})`
                    : `Shared (${sharedCards.length})`}
              </button>
            ))}
          </div>

          {/* Category + Affinity Filters */}
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as CardCategory | 'ALL')}
              className="rounded border border-slate-800 bg-slate-950 px-1.5 py-1 text-[10.5px] text-slate-300"
            >
              <option value="ALL">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {categoryLabel(c, glossary)}
                </option>
              ))}
            </select>

            <select
              value={affinityFilter === 'ALL' ? 'ALL' : String(affinityFilter)}
              onChange={(e) =>
                setAffinityFilter(
                  e.target.value === 'ALL'
                    ? 'ALL'
                    : (Number(e.target.value) as AffinityIndex),
                )
              }
              className="rounded border border-slate-800 bg-slate-950 px-1.5 py-1 text-[10.5px] text-slate-300"
            >
              <option value="ALL">All Affinities</option>
              {ALL_AFFINITY_INDICES.map((idx) => (
                <option key={idx} value={idx}>
                  [{idx}] {glossary.affinities[idx].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {filteredCards.map((c) => {
            const active = selectedCard?.id === c.id;
            const hasSkin = c.scope === 'SHARED' && Boolean(manifest.skinOverrides?.[c.id]);
            const eff = c.effectId ? effects[c.effectId] : undefined;
            const customUnimpl =
              c.category !== 'Normal Unit' && (!eff || eff.mode === 'CUSTOM_CODE');
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCard(c.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                  active
                    ? 'border-amber-400 bg-amber-950/45 text-white shadow'
                    : 'border-slate-800/80 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold">
                    {c.name}
                    {hasSkin && (
                      <span className="ml-1 text-[9px] font-extrabold text-violet-300">
                        (Skinned)
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[9.5px] text-slate-400">
                    <span className="text-amber-300/85">{c.id}</span>
                    <span>• {categoryLabel(c.category, glossary)}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span
                    className={`rounded px-1 text-[8px] font-extrabold ${
                      c.scope === 'SHARED'
                        ? 'bg-sky-950 text-sky-200'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {c.scope === 'SHARED' ? 'SHARED' : 'UNIV'}
                  </span>
                  {customUnimpl && (
                    <span className="rounded bg-amber-950 px-1 text-[8px] font-bold text-amber-300">
                      CODE
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* === COLUMN 2: CARD EDITOR FORM === */}
      <main className="min-h-0 overflow-y-auto rounded-xl border border-amber-500/20 bg-[#0a0e1a] p-4 shadow-lg">
        {selectedCard ? (
          <div className="space-y-4">
            {/* Header Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-amber-400/50 bg-slate-950 px-2.5 py-1 font-mono text-xs font-black text-amber-300">
                  🔒 {selectedCard.id}
                </span>
                <span
                  className={`rounded-md border px-2 py-1 text-[10px] font-extrabold ${
                    selectedCard.scope === 'SHARED'
                      ? 'border-sky-400/50 bg-sky-950/50 text-sky-200'
                      : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  {selectedCard.scope === 'SHARED'
                    ? 'SHARED POOL'
                    : `UNIVERSE: ${manifest.id}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {selectedCard.scope === 'UNIVERSE' ? (
                  <button
                    type="button"
                    onClick={() => onPromoteToShared(selectedCard.id)}
                    className="rounded-md border border-sky-500/50 bg-sky-950/50 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-900/50"
                  >
                    ↑ Promote to Shared
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onForkSharedToUniverse(selectedCard.id)}
                    className="rounded-md border border-violet-500/50 bg-violet-950/50 px-2.5 py-1 text-[11px] font-bold text-violet-200 hover:bg-violet-900/50"
                  >
                    ⑂ Fork &amp; Lock to Universe
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDeleteCurrent}
                  className="rounded-md border border-rose-500/50 bg-rose-950/60 px-2.5 py-1 text-[11px] font-bold text-rose-200 hover:bg-rose-900/70"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={onSaveCards}
                  disabled={savingCards}
                  className={`rounded-md px-3 py-1 text-xs font-extrabold ${
                    dirtyCards
                      ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                      : 'border border-amber-500/40 bg-amber-950/40 text-amber-200'
                  }`}
                >
                  {savingCards ? 'Saving...' : dirtyCards ? 'Save Cards *' : 'Save Cards'}
                </button>
              </div>
            </div>

            {/* Shared Card Impact Banner */}
            {sharedImpact && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-950/25 px-3 py-2 text-xs text-sky-100">
                <span className="font-black text-sky-300">Shared Staple Impact:</span> Included in{' '}
                <strong>{sharedImpact.universesCount}</strong> Universe
                {sharedImpact.universesCount === 1 ? '' : 's'} • Used in{' '}
                <strong>{sharedImpact.starterDecksCount}</strong> Starter Deck
                {sharedImpact.starterDecksCount === 1 ? '' : 's'}. Use Skin Overrides below to
                customize its look for <code>{manifest.id}</code> without changing its canonical ID
                or rules.
              </div>
            )}

            {/* Name + Category */}
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  {selectedCard.scope === 'SHARED' ? 'Canonical Card Name' : 'Card Name'}
                </span>
                <input
                  type="text"
                  value={selectedCard.name}
                  onChange={(e) => updateCurrentCard({ ...selectedCard, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm font-bold text-white"
                />
              </label>

              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">Category</span>
                <select
                  value={selectedCard.category}
                  onChange={(e) =>
                    updateCurrentCard(
                      convertCardCategory(
                        selectedCard,
                        e.target.value as CardCategory,
                        effects,
                        unitMaterialCandidates.map((c) => c.id),
                      ),
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-amber-200"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {categoryLabel(c, glossary)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Unit Stats & Indices */}
            {isUnitCard(selectedCard) && (
              <div className="grid grid-cols-5 gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                <label className="block">
                  <span className="text-[10px] font-bold text-slate-400">Affinity</span>
                  <select
                    value={selectedCard.affinityIndex}
                    onChange={(e) =>
                      updateCurrentCard({
                        ...selectedCard,
                        affinityIndex: Number(e.target.value) as AffinityIndex,
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-white"
                  >
                    {ALL_AFFINITY_INDICES.map((idx) => (
                      <option key={idx} value={idx}>
                        [{idx}] {glossary.affinities[idx].label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold text-slate-400">Faction Tag</span>
                  <select
                    value={selectedCard.tagIndex}
                    onChange={(e) =>
                      updateCurrentCard({
                        ...selectedCard,
                        tagIndex: Number(e.target.value) as TagIndex,
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-white"
                  >
                    {ALL_TAG_INDICES.map((idx) => (
                      <option key={idx} value={idx}>
                        [{idx}] {glossary.tags[idx].label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold text-slate-400">Level</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={selectedCard.level}
                    onChange={(e) =>
                      updateCurrentCard({
                        ...selectedCard,
                        level: Number(e.target.value) || 1,
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold text-slate-400">ATK</span>
                  <input
                    type="number"
                    step={100}
                    min={0}
                    value={selectedCard.atk}
                    onChange={(e) =>
                      updateCurrentCard({
                        ...selectedCard,
                        atk: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold text-slate-400">DEF</span>
                  <input
                    type="number"
                    step={100}
                    min={0}
                    value={selectedCard.def}
                    onChange={(e) =>
                      updateCurrentCard({
                        ...selectedCard,
                        def: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                  />
                </label>
              </div>
            )}

            {/* Subtype + Effect Binding */}
            {selectedCard.category !== 'Normal Unit' && (
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Subtype / Keyword
                  </span>
                  {selectedCard.category === 'Special Unit' ||
                  selectedCard.category === 'Evolved Unit' ? (
                    <select
                      value={selectedCard.subtype}
                      onChange={(e) =>
                        updateCurrentCard({
                          ...selectedCard,
                          subtype: e.target.value as UnitKeyword,
                        })
                      }
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    >
                      {UNIT_KEYWORDS.map((kw) => (
                        <option key={kw} value={kw}>
                          {unitKeywordLabel(kw)}
                        </option>
                      ))}
                    </select>
                  ) : selectedCard.category === 'Spell Card' ? (
                    <select
                      value={selectedCard.subtype}
                      onChange={(e) =>
                        updateCurrentCard({
                          ...selectedCard,
                          subtype: e.target.value as SpellSubtype,
                        })
                      }
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    >
                      {SPELL_SUBTYPES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  ) : selectedCard.category === 'Trap Card' ? (
                    <select
                      value={selectedCard.subtype}
                      onChange={(e) =>
                        updateCurrentCard({
                          ...selectedCard,
                          subtype: e.target.value as TrapSubtype,
                        })
                      }
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    >
                      {TRAP_SUBTYPES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      readOnly
                      value={UNIVERSAL_CATEGORY_LABELS.field}
                      className="mt-1 w-full cursor-not-allowed rounded border border-slate-800 bg-slate-900/60 px-2 py-1.5 text-slate-400"
                    />
                  )}
                </label>

                <div className="block">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase text-slate-400">
                      Assigned Effect
                    </span>
                    {selectedCard.effectId && (
                      <button
                        type="button"
                        onClick={() => onJumpToEffect(selectedCard.effectId!)}
                        className="text-[10px] font-bold text-amber-300 hover:underline"
                      >
                        Open in Effects Tab →
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedCard.effectId ?? ''}
                    onChange={(e) => {
                      const effId = e.target.value;
                      const eff = effects[effId];
                      const expectedSub = eff
                        ? TRIGGER_TO_EXPECTED_SUBTYPE[eff.trigger]?.subtype
                        : undefined;
                      const next = {
                        ...selectedCard,
                        effectId: effId,
                        ...(expectedSub ? { subtype: expectedSub } : {}),
                      } as CardDefinition;
                      updateCurrentCard(next);
                    }}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-amber-200"
                  >
                    {compatibleEffects.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.id})
                        {e.boundUniverseId ? ` [${e.boundUniverseId}]` : ''}
                      </option>
                    ))}
                    {selectedCard.effectId &&
                      !compatibleEffects.some((e) => e.id === selectedCard.effectId) && (
                        <option value={selectedCard.effectId}>
                          {selectedCard.effectId} (Current / Mismatched)
                        </option>
                      )}
                  </select>
                </div>
              </div>
            )}

            {/* Canonical-ID Evolved Unit Material Pickers */}
            {selectedCard.category === 'Evolved Unit' && (
              <div className="rounded-xl border border-violet-500/35 bg-violet-950/20 p-3 text-xs">
                <div className="text-[11px] font-black uppercase tracking-wider text-violet-300">
                  Canonical-ID Evolution Materials
                </div>
                <p className="mt-0.5 text-[10.5px] text-slate-400">
                  Stored as canonical card IDs (e.g. <code>CT-01</code>) so reskinning display names
                  never breaks Fusion legality.
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {[0, 1].map((slotIdx) => {
                    const currentId = selectedCard.materials[slotIdx] ?? '';
                    return (
                      <label key={slotIdx} className="block">
                        <span className="text-[10px] font-bold text-slate-400">
                          Material {slotIdx + 1}
                        </span>
                        <select
                          value={currentId}
                          onChange={(e) => {
                            const nextMats = [...selectedCard.materials];
                            nextMats[slotIdx] = e.target.value;
                            updateCurrentCard({ ...selectedCard, materials: nextMats });
                          }}
                          className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                        >
                          {unitMaterialCandidates.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.id})
                            </option>
                          ))}
                          {currentId &&
                            !unitMaterialCandidates.some((u) => u.id === currentId) && (
                              <option value={currentId}>{currentId} (Unresolved)</option>
                            )}
                        </select>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Rules Text / Lore */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  {selectedCard.category === 'Normal Unit'
                    ? 'Flavor / Lore Text'
                    : selectedEffect?.mode === 'BLOCK'
                      ? 'Auto-Generated Rules Text (Read-Only Safeguard)'
                      : 'Custom Spec Text'}
                </span>
                {selectedEffect?.mode === 'BLOCK' && (
                  <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                    Synced from Blocks
                  </span>
                )}
              </div>
              <textarea
                rows={3}
                readOnly={
                  selectedCard.category !== 'Normal Unit' && selectedEffect?.mode === 'BLOCK'
                }
                value={
                  selectedCard.category === 'Normal Unit'
                    ? selectedCard.text
                    : selectedEffect?.mode === 'BLOCK'
                      ? generateEffectText(
                          selectedEffect,
                          {
                            category: selectedCard.category,
                            materials:
                              selectedCard.category === 'Evolved Unit'
                                ? selectedCard.materials.map(
                                    (m) => cardNameById.get(m) ?? m,
                                  )
                                : undefined,
                          },
                          glossary,
                        )
                      : selectedCard.text
                }
                onChange={(e) => updateCurrentCard({ ...selectedCard, text: e.target.value })}
                className={`mt-1.5 w-full rounded-lg border px-2.5 py-1.5 text-xs leading-relaxed ${
                  selectedCard.category !== 'Normal Unit' && selectedEffect?.mode === 'BLOCK'
                    ? 'cursor-not-allowed border-slate-800 bg-slate-950/70 text-slate-300'
                    : 'border-slate-700 bg-slate-900 text-white'
                }`}
              />
            </div>

            {/* Canonical Artwork Cropper */}
            <ArtworkCropper
              scopeId={selectedCard.scope === 'SHARED' ? 'shared' : manifest.id}
              cardName={selectedCard.name}
              currentImagePath={selectedCard.imagePath}
              artFiles={
                selectedCard.scope === 'SHARED' ? sharedArtFiles : universeArtFiles
              }
              onAssignImagePath={(imagePath) => {
                const next = { ...selectedCard };
                if (imagePath) next.imagePath = imagePath;
                else delete next.imagePath;
                updateCurrentCard(next);
                setArtVersion(Date.now());
              }}
              onRefreshWorkspace={onRefreshWorkspace}
            />

            {/* Per-Universe Skin Overrides (SHARED cards only) */}
            {selectedCard.scope === 'SHARED' && (
              <div className="space-y-3 rounded-xl border border-violet-500/35 bg-violet-950/15 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-violet-300">
                      Skin Override for &ldquo;{manifest.title}&rdquo; ({manifest.id})
                    </h4>
                    <p className="text-[10.5px] text-slate-400">
                      Reskin this Shared staple inside this Universe&apos;s{' '}
                      <code>manifest.json</code> while keeping canonical ID{' '}
                      <code>{selectedCard.id}</code>.
                    </p>
                  </div>
                  {activeSkinOverride && (
                    <button
                      type="button"
                      onClick={() => onUpdateSkinOverride(selectedCard.id, null)}
                      className="rounded border border-rose-500/50 bg-rose-950/50 px-2 py-1 text-[10px] font-bold text-rose-200"
                    >
                      Clear Skin
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="text-[10px] font-bold text-slate-400">
                      Skinned Name (Optional)
                    </span>
                    <input
                      type="text"
                      value={activeSkinOverride?.name ?? ''}
                      placeholder={selectedCard.name}
                      onChange={(e) => patchSkin({ name: e.target.value })}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-bold text-slate-400">
                      Skinned Lore Note (Optional)
                    </span>
                    <input
                      type="text"
                      value={activeSkinOverride?.lore ?? ''}
                      placeholder="Universe-specific flavor note…"
                      onChange={(e) => patchSkin({ lore: e.target.value })}
                      className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                    />
                  </label>
                </div>

                <ArtworkCropper
                  scopeId={manifest.id}
                  cardName={activeSkinOverride?.name || selectedCard.name}
                  currentImagePath={activeSkinOverride?.imagePath}
                  artFiles={universeArtFiles}
                  onAssignImagePath={(imagePath) => {
                    patchSkin({ imagePath });
                    if (imagePath) setPreviewSkinned(true);
                    setArtVersion(Date.now());
                  }}
                  onRefreshWorkspace={onRefreshWorkspace}
                />
              </div>
            )}

            {/* Design Notes */}
            <label className="block">
              <span className="text-[10px] font-bold uppercase text-slate-400">
                Internal Design Notes
              </span>
              <input
                type="text"
                value={selectedCard.designNotes}
                onChange={(e) =>
                  updateCurrentCard({ ...selectedCard, designNotes: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300"
              />
            </label>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            No cards in this view yet. Click &ldquo;+ New Card&rdquo; to forge one.
          </p>
        )}
      </main>

      {/* === COLUMN 3: LIVE PREVIEW & VALIDATOR === */}
      <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
        {selectedCard?.scope === 'SHARED' && (
          <div className="flex items-center justify-between rounded-xl border border-violet-500/35 bg-[#0a0e1a] px-3 py-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-violet-300">
              Preview Mode
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setPreviewSkinned(false)}
                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                  !previewSkinned
                    ? 'bg-sky-500 text-slate-950'
                    : 'border border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                Canonical
              </button>
              <button
                type="button"
                onClick={() => setPreviewSkinned(true)}
                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                  previewSkinned
                    ? 'bg-violet-500 text-white'
                    : 'border border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                Skinned ({manifest.id})
              </button>
            </div>
          </div>
        )}

        {previewCard && (
          <CardPreview
            card={previewCard}
            effect={selectedEffect}
            glossary={glossary}
            theme={theme}
            universeTitle={manifest.title}
            cardNameById={cardNameById}
            artVersion={artVersion}
          />
        )}

        <BlueprintValidatorPanel title="Card Blueprint Check" result={validation} />
      </aside>

      {/* New Card Modal */}
      {newModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#0b1020] p-4 shadow-2xl">
            <h3 className="text-sm font-black uppercase tracking-wider text-amber-300">
              Create New Card
            </h3>

            <div className="mt-3 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                {(['UNIVERSE', 'SHARED'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setNewScope(sc)}
                    className={`rounded-lg border p-2 text-left font-bold ${
                      newScope === sc
                        ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400'
                    }`}
                  >
                    <div>{sc === 'UNIVERSE' ? `Universe (${manifest.id})` : 'Shared Staple'}</div>
                    <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                      {sc === 'UNIVERSE'
                        ? 'Lives in this Universe’s cards.json'
                        : 'Lives in global sharedCards.json'}
                    </div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Canonical ID
                  </span>
                  <input
                    type="text"
                    value={newId}
                    onChange={(e) => setNewId(e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-amber-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Category</span>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value as CardCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {categoryLabel(c, glossary)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">Card Name</span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Frostspire Sentinel"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </label>

              {newErr && <p className="font-semibold text-rose-300">{newErr}</p>}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateCard}
                className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-400"
              >
                Create Card
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_UNIVERSE_ID,
  SHARED_CARDS,
  buildUniverseCardIndex,
  getEffectById,
  listUniversePacks,
  resolveActiveUniverse,
  resolveUniverseAccess,
  setActiveRuntimeUniverseId,
  type AffinityIndex,
  type CardCategory,
  type CardDefinition,
  type StarterDeckDefinition,
  type TagIndex,
  type UniverseAccessResult,
  type UniverseGlossary,
  type UniverseManifest,
  type UniversePack,
  type UniverseTheme,
} from '../../data';
import {
  UNIVERSAL_CATEGORY_LABELS,
  UNIVERSAL_TRIGGER_LABELS,
  generateEffectText,
} from '../../engine';

const LAST_MANUAL_UNIVERSE_KEY = 'yiny.lastManualUniverseId.v1';
const STORY_FLAGS_KEY = 'yiny.storyFlags.v1';
const UNLOCKED_UNIVERSES_KEY = 'yiny.unlockedUniverseIds.v1';

function safeGetStorageItem(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetStorageItem(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function safeReadStringArray(key: string): string[] {
  const raw = safeGetStorageItem(key);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    return [];
  }
}

function readUrlUniverseOverride(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const val = params.get('universe')?.trim();
    return val && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}

export interface ResolvedUniverseView {
  id: string;
  pack: UniversePack;
  manifest: UniverseManifest;
  glossary: UniverseGlossary;
  theme: UniverseTheme;
  cards: readonly CardDefinition[];
  starterDecks: readonly StarterDeckDefinition[];
  access: UniverseAccessResult;
  getCardById: (idOrPrintId: string) => CardDefinition | undefined;
  requireCardById: (idOrPrintId: string) => CardDefinition;
  getAffinityLabel: (index: AffinityIndex) => string;
  getAffinityColor: (index: AffinityIndex) => string;
  getTagLabel: (index: TagIndex) => string;
  formatCategory: (category: CardCategory) => string;
  formatSubtype: (category: CardCategory, subtype: string | null) => string | null;
  formatVerb: (
    verb: 'deploy' | 'conceal' | 'promote' | 'rankUp' | 'evolve' | 'destroy' | 'exile',
  ) => string;
  formatCardText: (card: CardDefinition) => string;
}

export interface UniverseContextValue {
  activeUniverse: ResolvedUniverseView;
  allUniverses: readonly ResolvedUniverseView[];
  activeOverrideId: string | null;
  switchUniverse: (universeId: string) => void;
  clearUniverseOverride: () => void;
}

const DEFAULT_VERBS = {
  deploy: 'Deploy',
  conceal: 'Conceal',
  promote: 'Promote',
  rankUp: 'Rank Up',
  evolve: 'Evolve',
  destroy: 'Destroy',
  exile: 'Exile',
} as const;

function buildResolvedUniverseView(
  pack: UniversePack,
  access: UniverseAccessResult,
): ResolvedUniverseView {
  const index = buildUniverseCardIndex(pack, SHARED_CARDS);
  const { manifest, glossary, theme, decks } = pack;

  const getCard = (idOrPrintId: string): CardDefinition | undefined =>
    index.byIdOrPrintId.get(idOrPrintId);

  const requireCard = (idOrPrintId: string): CardDefinition => {
    const found = index.byIdOrPrintId.get(idOrPrintId);
    if (!found) {
      throw new Error(
        `Unknown card ID "${idOrPrintId}" in Universe "${manifest.id}".`,
      );
    }
    return found;
  };

  const getAffinityLabel = (idx: AffinityIndex): string =>
    glossary.affinities[idx]?.label ?? `Affinity ${idx}`;

  const getAffinityColor = (idx: AffinityIndex): string =>
    glossary.affinities[idx]?.color ?? '#f59e0b';

  const getTagLabel = (idx: TagIndex): string =>
    glossary.tags[idx]?.label ?? `Tag ${idx}`;

  const formatCategory = (category: CardCategory): string => {
    switch (category) {
      case 'Normal Unit':
        return glossary.categories.normalUnit || 'Normal Unit';
      case 'Special Unit':
        return glossary.categories.specialUnit || 'Special Unit';
      case 'Evolved Unit':
        return glossary.categories.evolvedUnit || 'Evolved Unit';
      case 'Spell Card':
        return glossary.categories.spell || UNIVERSAL_CATEGORY_LABELS.spell;
      case 'Divine Intervention':
        // Locked universal Field label
        return UNIVERSAL_CATEGORY_LABELS.field;
      case 'Trap Card':
        return glossary.categories.trap || UNIVERSAL_CATEGORY_LABELS.trap;
    }
  };

  const formatSubtype = (
    category: CardCategory,
    subtype: string | null,
  ): string | null => {
    if (!subtype) return null;
    if (category === 'Divine Intervention') {
      return UNIVERSAL_CATEGORY_LABELS.field;
    }
    if (subtype === 'On Fallen') {
      return UNIVERSAL_TRIGGER_LABELS.ON_FALLEN;
    }
    if (subtype === 'On Deploy') return UNIVERSAL_TRIGGER_LABELS.ON_DEPLOY;
    if (subtype === 'On Reveal') return UNIVERSAL_TRIGGER_LABELS.ON_REVEAL;
    if (subtype === 'Ongoing') return UNIVERSAL_TRIGGER_LABELS.ONGOING;
    if (subtype === 'Active (Once per turn)') {
      return UNIVERSAL_TRIGGER_LABELS.ACTIVE_OPT;
    }
    if (subtype === 'Instant') return glossary.subtypes.instant || 'Instant';
    if (subtype === 'Relic / Gear') return glossary.subtypes.relic || 'Relic';
    if (subtype === 'Aura') return glossary.subtypes.aura || 'Aura';
    if (subtype === 'Snare') return glossary.subtypes.snare || 'Snare';
    if (subtype === 'Counter') return glossary.subtypes.counter || 'Counter';
    return subtype;
  };

  const formatVerb = (
    verb: 'deploy' | 'conceal' | 'promote' | 'rankUp' | 'evolve' | 'destroy' | 'exile',
  ): string => {
    const raw = glossary.verbs?.[verb] ?? DEFAULT_VERBS[verb];
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  };

  const formatCardText = (card: CardDefinition): string => {
    if (card.category === 'Normal Unit') {
      return card.lore ?? card.text;
    }
    const eff = getEffectById(card.effectId);
    if (!eff) return card.text;
    return generateEffectText(
      eff,
      {
        category: card.category,
        materials: card.category === 'Evolved Unit' ? card.materials : undefined,
        resolveCardName: (id) => getCard(id)?.name ?? id,
      },
      glossary,
    );
  };

  return {
    id: manifest.id,
    pack,
    manifest,
    glossary,
    theme,
    cards: index.pool,
    starterDecks: decks,
    access,
    getCardById: getCard,
    requireCardById: requireCard,
    getAffinityLabel,
    getAffinityColor,
    getTagLabel,
    formatCategory,
    formatSubtype,
    formatVerb,
    formatCardText,
  };
}

const UniverseContext = createContext<UniverseContextValue | null>(null);

export function UniverseProvider({ children }: { children: ReactNode }) {
  const packs = useMemo(() => listUniversePacks(), []);
  const [activeOverrideId, setActiveOverrideId] = useState<string | null>(() =>
    readUrlUniverseOverride(),
  );
  const [lastManualUniverseId, setLastManualUniverseId] = useState<string | null>(
    () => safeGetStorageItem(LAST_MANUAL_UNIVERSE_KEY),
  );
  const [storyFlags] = useState<string[]>(() => safeReadStringArray(STORY_FLAGS_KEY));
  const [unlockedUniverseIds] = useState<string[]>(() =>
    safeReadStringArray(UNLOCKED_UNIVERSES_KEY),
  );

  const accessCtx = useMemo(
    () => ({
      now: new Date(),
      storyFlags,
      unlockedUniverseIds,
    }),
    [storyFlags, unlockedUniverseIds],
  );

  const allUniverses = useMemo<readonly ResolvedUniverseView[]>(() => {
    return packs.map((pack) =>
      buildResolvedUniverseView(
        pack,
        resolveUniverseAccess(pack.manifest, accessCtx),
      ),
    );
  }, [packs, accessCtx]);

  const activeUniverse = useMemo<ResolvedUniverseView>(() => {
    const activeManifest = resolveActiveUniverse(
      packs.map((p) => p.manifest),
      {
        ...accessCtx,
        urlOverrideId: activeOverrideId,
        lastManualUniverseId,
        fallbackUniverseId: DEFAULT_UNIVERSE_ID,
      },
    );
    const resolved =
      allUniverses.find((u) => u.id === activeManifest.id) ?? allUniverses[0];
    setActiveRuntimeUniverseId(resolved.id);
    return resolved;
  }, [packs, allUniverses, accessCtx, activeOverrideId, lastManualUniverseId]);

  // Inject CSS custom properties dynamically onto the document root
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const { theme, glossary } = activeUniverse;

    root.style.setProperty('--yiny-mat-bg', theme.baseMatTint);
    root.style.setProperty('--yiny-mat-surface', theme.baseMatTint);
    root.style.setProperty('--yiny-mat-border', theme.borderAccent);
    root.style.setProperty('--yiny-mat-accent', theme.borderAccent);
    root.style.setProperty('--yiny-midline-glow', theme.midlineGlow);
    root.style.setProperty('--yiny-cardback-tint', theme.cardBackCrestTint);

    root.style.setProperty('--yiny-frame-normal', theme.frameAccents.normalUnit);
    root.style.setProperty('--yiny-frame-special', theme.frameAccents.specialUnit);
    root.style.setProperty('--yiny-frame-evolved', theme.frameAccents.evolvedUnit);
    root.style.setProperty('--yiny-frame-spell', theme.frameAccents.spell);
    root.style.setProperty('--yiny-frame-field', theme.frameAccents.field);
    root.style.setProperty('--yiny-frame-trap', theme.frameAccents.trap);

    root.style.setProperty('--yiny-affinity-0', glossary.affinities[0].color);
    root.style.setProperty('--yiny-affinity-1', glossary.affinities[1].color);
    root.style.setProperty('--yiny-affinity-2', glossary.affinities[2].color);
    root.style.setProperty('--yiny-affinity-3', glossary.affinities[3].color);
  }, [activeUniverse]);

  const clearUniverseOverride = useCallback(() => {
    setActiveOverrideId(null);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('universe')) {
          url.searchParams.delete('universe');
          window.history.replaceState({}, '', url.toString());
        }
      } catch {
        // Ignore history errors in sandboxed iframes
      }
    }
  }, []);

  const switchUniverse = useCallback(
    (universeId: string) => {
      const target = allUniverses.find((u) => u.id === universeId);
      if (!target) return;
      if (!target.access.accessible && activeOverrideId !== universeId) return;
      if (activeOverrideId && activeOverrideId !== universeId) {
        clearUniverseOverride();
      }
      setLastManualUniverseId(universeId);
      safeSetStorageItem(LAST_MANUAL_UNIVERSE_KEY, universeId);
    },
    [allUniverses, activeOverrideId, clearUniverseOverride],
  );

  const value = useMemo<UniverseContextValue>(
    () => ({
      activeUniverse,
      allUniverses,
      activeOverrideId,
      switchUniverse,
      clearUniverseOverride,
    }),
    [
      activeUniverse,
      allUniverses,
      activeOverrideId,
      switchUniverse,
      clearUniverseOverride,
    ],
  );

  return (
    <UniverseContext.Provider value={value}>
      {children}
    </UniverseContext.Provider>
  );
}

export function useUniverse(): UniverseContextValue {
  const ctx = useContext(UniverseContext);
  if (!ctx) {
    throw new Error('useUniverse must be used within a UniverseProvider.');
  }
  return ctx;
}

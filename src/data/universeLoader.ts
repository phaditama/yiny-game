import sharedCardsRaw from './sharedCards.json';
import storyFlagsRaw from './storyFlags.json';
import type {
  CardDefinition,
  StarterDeckDefinition,
  StoryFlagDefinition,
  UniverseGlossary,
  UniverseManifest,
  UniversePack,
  UniverseTheme,
} from './types';

export const DEFAULT_UNIVERSE_ID = 'high-fantasy';

export const SHARED_CARDS: readonly CardDefinition[] =
  sharedCardsRaw as unknown as CardDefinition[];

export const STORY_FLAGS: readonly StoryFlagDefinition[] =
  storyFlagsRaw as unknown as StoryFlagDefinition[];

type UniverseFileKey = 'manifest' | 'glossary' | 'theme' | 'cards' | 'decks';

const REQUIRED_UNIVERSE_FILES: readonly UniverseFileKey[] = [
  'manifest',
  'glossary',
  'theme',
  'cards',
  'decks',
];

const UNIVERSE_FILE_RE =
  /^\.\/universes\/([a-z0-9-]+)\/(manifest|glossary|theme|cards|decks)\.json$/;

function unwrapJsonModule(mod: unknown): unknown {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

function discoverUniversePacks(): Map<string, UniversePack> {
  const modules = import.meta.glob('./universes/*/*.json', { eager: true });
  const buckets = new Map<string, Partial<Record<UniverseFileKey, unknown>>>();

  for (const [filePath, mod] of Object.entries(modules)) {
    const match = UNIVERSE_FILE_RE.exec(filePath);
    if (!match) continue;
    const [, slug, key] = match as unknown as [string, string, UniverseFileKey];
    let bucket = buckets.get(slug);
    if (!bucket) {
      bucket = {};
      buckets.set(slug, bucket);
    }
    bucket[key] = unwrapJsonModule(mod);
  }

  const registry = new Map<string, UniversePack>();
  const sortedSlugs = [...buckets.keys()].sort((a, b) => {
    if (a === DEFAULT_UNIVERSE_ID) return -1;
    if (b === DEFAULT_UNIVERSE_ID) return 1;
    return a.localeCompare(b);
  });

  for (const slug of sortedSlugs) {
    const bucket = buckets.get(slug)!;
    const missing = REQUIRED_UNIVERSE_FILES.filter((k) => bucket[k] === undefined);
    if (missing.length > 0) {
      continue;
    }

    const manifest = bucket.manifest as UniverseManifest;
    const packId = manifest?.id || slug;
    registry.set(packId, {
      manifest,
      glossary: bucket.glossary as UniverseGlossary,
      theme: bucket.theme as UniverseTheme,
      cards: bucket.cards as CardDefinition[],
      decks: bucket.decks as StarterDeckDefinition[],
    });
  }

  return registry;
}

const UNIVERSE_REGISTRY = discoverUniversePacks();

export const HIGH_FANTASY_PACK: UniversePack = (() => {
  const pack = UNIVERSE_REGISTRY.get(DEFAULT_UNIVERSE_ID);
  if (!pack) {
    throw new Error(
      `Default Universe "${DEFAULT_UNIVERSE_ID}" is missing required files under src/data/universes/${DEFAULT_UNIVERSE_ID}/.`,
    );
  }
  return pack;
})();

export function listUniversePacks(): readonly UniversePack[] {
  return [...UNIVERSE_REGISTRY.values()];
}

export function getUniversePack(universeId: string): UniversePack | undefined {
  return UNIVERSE_REGISTRY.get(universeId);
}

export function requireUniversePack(universeId: string): UniversePack {
  const pack = UNIVERSE_REGISTRY.get(universeId);
  if (!pack) {
    throw new Error(`Unknown Universe ID: "${universeId}".`);
  }
  return pack;
}

/**
 * Applies a Universe manifest's optional `skinOverrides` to a card clone while
 * strictly preserving canonical `id`, `printIds`, `scope`, and `effectId`.
 */
function applySkinOverride(
  card: CardDefinition,
  manifest: UniverseManifest,
): CardDefinition {
  const override = manifest.skinOverrides?.[card.id];
  if (!override) return card;

  const cloned: CardDefinition = {
    ...card,
    ...(override.name ? { name: override.name } : {}),
    ...(override.imagePath ? { imagePath: override.imagePath } : {}),
    ...(override.lore !== undefined ? { lore: override.lore } : {}),
  };

  if (override.lore !== undefined && cloned.category === 'Normal Unit') {
    cloned.text = override.lore;
  }

  return cloned;
}

/**
 * Resolves the active legal card pool for a Universe pack:
 * - Includes all `UNIVERSE`-scoped cards from `pack.cards`
 * - Includes `SHARED` cards allowed by `pack.manifest.sharedPoolPolicy` (`NONE` | `ALL` | `WHITELIST`)
 * - Applies any `manifest.skinOverrides` to display fields while preserving canonical IDs and `effectId`s
 */
export function resolveUniverseCardPool(
  pack: UniversePack,
  sharedCards: readonly CardDefinition[] = SHARED_CARDS,
): CardDefinition[] {
  const pool: CardDefinition[] = [];
  const seenIds = new Set<string>();

  for (const card of pack.cards) {
    if (seenIds.has(card.id)) continue;
    seenIds.add(card.id);
    pool.push(applySkinOverride(card, pack.manifest));
  }

  const policy = pack.manifest.sharedPoolPolicy;
  if (policy !== 'NONE') {
    const whitelist =
      policy === 'WHITELIST'
        ? new Set(pack.manifest.sharedCardIds ?? [])
        : null;

    for (const shared of sharedCards) {
      if (shared.scope !== 'SHARED') continue;
      if (whitelist && !whitelist.has(shared.id)) continue;
      if (seenIds.has(shared.id)) continue;
      seenIds.add(shared.id);
      pool.push(applySkinOverride(shared, pack.manifest));
    }
  }

  return pool;
}

export interface UniverseCardIndex {
  pool: readonly CardDefinition[];
  byIdOrPrintId: ReadonlyMap<string, CardDefinition>;
  byName: ReadonlyMap<string, CardDefinition>;
}

export function buildUniverseCardIndex(
  pack: UniversePack,
  sharedCards: readonly CardDefinition[] = SHARED_CARDS,
): UniverseCardIndex {
  const pool = resolveUniverseCardPool(pack, sharedCards);
  const byIdOrPrintId = new Map<string, CardDefinition>();
  const byName = new Map<string, CardDefinition>();

  for (const card of pool) {
    byIdOrPrintId.set(card.id, card);
    for (const printId of card.printIds) {
      byIdOrPrintId.set(printId, card);
    }
    byName.set(card.name, card);
  }

  return { pool, byIdOrPrintId, byName };
}

const cachedIndices = new Map<string, UniverseCardIndex>();
let activeRuntimeUniverseId: string = DEFAULT_UNIVERSE_ID;
let runtimeCardIndexOverride: UniverseCardIndex | null = null;

/**
 * Sets the active runtime Universe ID consulted by engine, AI, and deck helpers
 * when no explicit `universeId` argument is provided.
 */
export function setActiveRuntimeUniverseId(universeId: string): void {
  activeRuntimeUniverseId = UNIVERSE_REGISTRY.has(universeId)
    ? universeId
    : DEFAULT_UNIVERSE_ID;
}

export function getActiveRuntimeUniverseId(): string {
  return activeRuntimeUniverseId;
}

/**
 * Temporarily scopes `getUniverseCardIndex()` to a specific resolved card index
 * (used by dev-only smoke tests when simulating non-default Universes).
 */
export function withRuntimeCardIndex<T>(
  index: UniverseCardIndex,
  fn: () => T,
): T {
  const prev = runtimeCardIndexOverride;
  runtimeCardIndexOverride = index;
  try {
    return fn();
  } finally {
    runtimeCardIndexOverride = prev;
  }
}

export function getUniverseCardIndex(
  universeId?: string,
): UniverseCardIndex {
  if (runtimeCardIndexOverride) {
    return runtimeCardIndexOverride;
  }
  const targetId = universeId ?? activeRuntimeUniverseId;
  let cached = cachedIndices.get(targetId);
  if (!cached) {
    const pack = requireUniversePack(targetId);
    cached = buildUniverseCardIndex(pack, SHARED_CARDS);
    cachedIndices.set(targetId, cached);
  }
  return cached;
}

export function resolveCardInUniverse(
  idOrPrintId: string,
  universeId?: string,
): CardDefinition | undefined {
  return getUniverseCardIndex(universeId).byIdOrPrintId.get(idOrPrintId);
}

export function getUniverseDecks(
  universeId?: string,
): readonly StarterDeckDefinition[] {
  return requireUniversePack(universeId ?? activeRuntimeUniverseId).decks;
}

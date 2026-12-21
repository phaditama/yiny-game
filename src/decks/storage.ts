import {
  DEFAULT_UNIVERSE_ID,
  expandDeckList,
  getCardById,
  getStarterDeckById,
  getUniversePack,
} from '../data';
import type { StarterDeckDefinition } from '../data/types';
import {
  MAX_COPIES_PER_CARD_NAME,
  MAX_EVOLUTION_DECK_SIZE,
  MAX_RESERVE_DECK_SIZE,
} from '../engine';
import type {
  CustomDeck,
  ExportedDeckPayload,
  ImportDeckResult,
  StorageLike,
} from './types';
import { validateCustomDeck } from './validator';

export const CUSTOM_DECKS_STORAGE_KEY = 'yiny.customDecks.v1';

let deckSeq = 1;

function generateDeckId(): string {
  deckSeq += 1;
  return `deck-${Date.now().toString(36)}-${deckSeq}`;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

const LEGACY_PRINT_ID_MAP: Readonly<Record<string, string>> = {
  'CT-10': 'SH-01',
  'EG-10': 'SH-01',
  'CT-15': 'SH-02',
  'EG-15': 'SH-02',
};

function normalizeCardIds(
  rawIds: unknown,
  universeId: string,
): string[] | null {
  if (!Array.isArray(rawIds)) return null;
  const normalized: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== 'string') return null;
    const mapped = LEGACY_PRINT_ID_MAP[item] ?? item;
    const card = getCardById(mapped, universeId);
    if (!card) return null;
    normalized.push(card.id);
  }
  return normalized;
}

/**
 * Silently migrates a persisted legacy deck record into the Multi-Universe `CustomDeck` shape:
 * - Tags legacy decks missing `universeId` with `'high-fantasy'`
 * - Normalizes legacy shared staple print IDs (`CT-10`/`EG-10` -> `SH-01`, `CT-15`/`EG-15` -> `SH-02`)
 * Returns `null` if the record is malformed or references unknown cards.
 */
export function migrateLegacyDeck(raw: unknown): CustomDeck | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || typeof rec.name !== 'string') return null;

  const rawUniverseId =
    typeof rec.universeId === 'string' && rec.universeId.trim().length > 0
      ? rec.universeId.trim()
      : DEFAULT_UNIVERSE_ID;
  const universeId = getUniversePack(rawUniverseId)
    ? rawUniverseId
    : DEFAULT_UNIVERSE_ID;

  const reserve = normalizeCardIds(rec.reserveCardIds, universeId);
  const evo = normalizeCardIds(rec.evolutionCardIds, universeId);
  if (!reserve || !evo) return null;

  return {
    id: rec.id,
    universeId,
    name: rec.name.trim() || 'Untitled Deck',
    reserveCardIds: reserve,
    evolutionCardIds: evo,
    updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
  };
}

export function createEmptyDeck(
  name = 'New Custom Deck',
  universeId: string = DEFAULT_UNIVERSE_ID,
): CustomDeck {
  return {
    id: generateDeckId(),
    universeId,
    name: name.trim() || 'New Custom Deck',
    reserveCardIds: [],
    evolutionCardIds: [],
    updatedAt: Date.now(),
  };
}

export function cloneStarterDeck(
  starterId: StarterDeckDefinition['id'],
  customName?: string,
  universeId: string = DEFAULT_UNIVERSE_ID,
): CustomDeck {
  const starter = getStarterDeckById(starterId, universeId);
  const expanded = expandDeckList(starter);
  return {
    id: generateDeckId(),
    universeId: starter.universeId,
    name: customName?.trim() || `${starter.name} (Custom)`,
    reserveCardIds: [...expanded.reserveCardIds],
    evolutionCardIds: [...expanded.evolutionCardIds],
    updatedAt: Date.now(),
  };
}

export function cloneCustomDeck(
  source: CustomDeck,
  customName?: string,
): CustomDeck {
  return {
    id: generateDeckId(),
    universeId: source.universeId || DEFAULT_UNIVERSE_ID,
    name: customName?.trim() || `${source.name} (Copy)`,
    reserveCardIds: [...source.reserveCardIds],
    evolutionCardIds: [...source.evolutionCardIds],
    updatedAt: Date.now(),
  };
}

export function loadCustomDecks(
  storage: StorageLike | null = getDefaultStorage(),
): CustomDeck[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CUSTOM_DECKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const validDecks: CustomDeck[] = [];
    for (const item of parsed) {
      const migrated = migrateLegacyDeck(item);
      if (migrated) validDecks.push(migrated);
    }
    return validDecks;
  } catch {
    return [];
  }
}

function persistDecks(
  decks: CustomDeck[],
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(CUSTOM_DECKS_STORAGE_KEY, JSON.stringify(decks));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function saveCustomDeck(
  deck: CustomDeck,
  storage: StorageLike | null = getDefaultStorage(),
): CustomDeck[] {
  const decks = loadCustomDecks(storage);
  const sanitized: CustomDeck = {
    ...deck,
    universeId: deck.universeId || DEFAULT_UNIVERSE_ID,
    name: deck.name.trim() || 'Untitled Deck',
    updatedAt: Date.now(),
  };
  const idx = decks.findIndex((d) => d.id === sanitized.id);
  const next =
    idx === -1
      ? [sanitized, ...decks]
      : decks.map((d, i) => (i === idx ? sanitized : d));
  persistDecks(next, storage);
  return next;
}

export function renameCustomDeck(
  deckId: string,
  newName: string,
  storage: StorageLike | null = getDefaultStorage(),
): CustomDeck[] {
  const trimmed = newName.trim();
  if (!trimmed) return loadCustomDecks(storage);
  const decks = loadCustomDecks(storage);
  const next = decks.map((d) =>
    d.id === deckId ? { ...d, name: trimmed, updatedAt: Date.now() } : d,
  );
  persistDecks(next, storage);
  return next;
}

export function deleteCustomDeck(
  deckId: string,
  storage: StorageLike | null = getDefaultStorage(),
): CustomDeck[] {
  const decks = loadCustomDecks(storage);
  const next = decks.filter((d) => d.id !== deckId);
  persistDecks(next, storage);
  return next;
}

export function exportDeckToJson(deck: CustomDeck): string {
  const payload: ExportedDeckPayload = {
    format: 'yiny-deck',
    version: 1,
    universeId: deck.universeId || DEFAULT_UNIVERSE_ID,
    name: deck.name.trim() || 'Untitled Deck',
    reserveCardIds: [...deck.reserveCardIds],
    evolutionCardIds: [...deck.evolutionCardIds],
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates a JSON deck export string.
 * Cleanly rejects malformed JSON, missing/invalid fields, unknown card IDs,
 * wrong-zone placements, and cap violations (>30 Reserve, >5 Evolution, >3 copies by canonical ID).
 */
export function importDeckFromJson(jsonString: string): ImportDeckResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    return { ok: false, error: 'Malformed JSON: could not parse deck file.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid deck format: expected a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== undefined && obj.format !== 'yiny-deck') {
    return {
      ok: false,
      error: `Unsupported deck format "${String(obj.format)}" (expected "yiny-deck").`,
    };
  }
  if (obj.version !== undefined && obj.version !== 1) {
    return {
      ok: false,
      error: `Unsupported deck schema version "${String(obj.version)}".`,
    };
  }
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { ok: false, error: 'Deck JSON must include a non-empty "name".' };
  }
  if (!Array.isArray(obj.reserveCardIds)) {
    return {
      ok: false,
      error: 'Deck JSON must include a "reserveCardIds" array.',
    };
  }
  if (!Array.isArray(obj.evolutionCardIds)) {
    return {
      ok: false,
      error: 'Deck JSON must include an "evolutionCardIds" array.',
    };
  }

  const rawUniverseId =
    typeof obj.universeId === 'string' && obj.universeId.trim().length > 0
      ? obj.universeId.trim()
      : DEFAULT_UNIVERSE_ID;
  if (!getUniversePack(rawUniverseId)) {
    return {
      ok: false,
      error: `Unknown Universe ID in deck JSON: "${rawUniverseId}".`,
    };
  }

  const reserveCardIds: string[] = [];
  const evolutionCardIds: string[] = [];
  const idCounts = new Map<string, { name: string; count: number }>();

  for (const rawId of obj.reserveCardIds) {
    if (typeof rawId !== 'string') {
      return { ok: false, error: 'All entries in reserveCardIds must be strings.' };
    }
    const mappedId = LEGACY_PRINT_ID_MAP[rawId] ?? rawId;
    const card = getCardById(mappedId, rawUniverseId);
    if (!card) {
      return { ok: false, error: `Unknown card ID in Reserve Zone: "${rawId}".` };
    }
    if (card.deckZone !== 'Reserve Zone') {
      return {
        ok: false,
        error: `Card "${card.name}" (${rawId}) is an Evolved Unit and belongs in evolutionCardIds.`,
      };
    }
    reserveCardIds.push(card.id);
    const prev = idCounts.get(card.id);
    idCounts.set(card.id, { name: card.name, count: (prev?.count ?? 0) + 1 });
  }

  for (const rawId of obj.evolutionCardIds) {
    if (typeof rawId !== 'string') {
      return {
        ok: false,
        error: 'All entries in evolutionCardIds must be strings.',
      };
    }
    const mappedId = LEGACY_PRINT_ID_MAP[rawId] ?? rawId;
    const card = getCardById(mappedId, rawUniverseId);
    if (!card) {
      return {
        ok: false,
        error: `Unknown card ID in Evolution Zone: "${rawId}".`,
      };
    }
    if (card.deckZone !== 'Evolution Zone') {
      return {
        ok: false,
        error: `Card "${card.name}" (${rawId}) belongs in reserveCardIds, not evolutionCardIds.`,
      };
    }
    evolutionCardIds.push(card.id);
    const prev = idCounts.get(card.id);
    idCounts.set(card.id, { name: card.name, count: (prev?.count ?? 0) + 1 });
  }

  if (reserveCardIds.length > MAX_RESERVE_DECK_SIZE) {
    return {
      ok: false,
      error: `Reserve Zone exceeds max ${MAX_RESERVE_DECK_SIZE} cards (got ${reserveCardIds.length}).`,
    };
  }
  if (evolutionCardIds.length > MAX_EVOLUTION_DECK_SIZE) {
    return {
      ok: false,
      error: `Evolution Zone exceeds max ${MAX_EVOLUTION_DECK_SIZE} cards (got ${evolutionCardIds.length}).`,
    };
  }
  for (const { name, count } of idCounts.values()) {
    if (count > MAX_COPIES_PER_CARD_NAME) {
      return {
        ok: false,
        error: `Card "${name}" exceeds the max ${MAX_COPIES_PER_CARD_NAME} copies limit (got ${count}).`,
      };
    }
  }

  const deck: CustomDeck = {
    id: generateDeckId(),
    universeId: rawUniverseId,
    name: obj.name.trim(),
    reserveCardIds,
    evolutionCardIds,
    updatedAt: Date.now(),
  };

  return {
    ok: true,
    deck,
    validation: validateCustomDeck(deck),
  };
}

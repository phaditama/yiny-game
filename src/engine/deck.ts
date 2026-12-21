import { getActiveRuntimeUniverseId, getCardById } from '../data';
import type { CardDefinition } from '../data/types';
import {
  MAX_COPIES_PER_CARD_NAME,
  MAX_EVOLUTION_DECK_SIZE,
  MAX_RESERVE_DECK_SIZE,
  MIN_RESERVE_DECK_SIZE,
} from './constants';

export interface DeckValidationResult {
  valid: boolean;
  errors: string[];
}

export interface DeckListInput {
  reserveCardIds: string[];
  evolutionCardIds: string[];
  universeId?: string;
}

export function validateDeckList(
  deck: DeckListInput,
  cardResolver?: (idOrPrintId: string) => CardDefinition | undefined,
): DeckValidationResult {
  const errors: string[] = [];
  const targetUniverseId = deck.universeId ?? getActiveRuntimeUniverseId();
  const resolveCard =
    cardResolver ?? ((id: string) => getCardById(id, targetUniverseId));

  if (deck.reserveCardIds.length < MIN_RESERVE_DECK_SIZE) {
    errors.push(
      `Reserve Zone must contain at least ${MIN_RESERVE_DECK_SIZE} cards (got ${deck.reserveCardIds.length}).`,
    );
  }
  if (deck.reserveCardIds.length > MAX_RESERVE_DECK_SIZE) {
    errors.push(
      `Reserve Zone may contain at most ${MAX_RESERVE_DECK_SIZE} cards (got ${deck.reserveCardIds.length}).`,
    );
  }
  if (deck.evolutionCardIds.length > MAX_EVOLUTION_DECK_SIZE) {
    errors.push(
      `Evolution Zone may contain at most ${MAX_EVOLUTION_DECK_SIZE} cards (got ${deck.evolutionCardIds.length}).`,
    );
  }

  const idCounts = new Map<string, { name: string; count: number }>();

  for (const id of deck.reserveCardIds) {
    const card = resolveCard(id);
    if (!card) {
      errors.push(`Unknown card ID in Reserve Zone: ${id}.`);
      continue;
    }
    if (card.deckZone !== 'Reserve Zone') {
      errors.push(
        `Card "${card.name}" (${id}) belongs in Evolution Zone, not Reserve Zone.`,
      );
    }
    const prev = idCounts.get(card.id);
    idCounts.set(card.id, { name: card.name, count: (prev?.count ?? 0) + 1 });
  }

  for (const id of deck.evolutionCardIds) {
    const card = resolveCard(id);
    if (!card) {
      errors.push(`Unknown card ID in Evolution Zone: ${id}.`);
      continue;
    }
    if (card.deckZone !== 'Evolution Zone') {
      errors.push(
        `Card "${card.name}" (${id}) belongs in Reserve Zone, not Evolution Zone.`,
      );
    }
    const prev = idCounts.get(card.id);
    idCounts.set(card.id, { name: card.name, count: (prev?.count ?? 0) + 1 });
  }

  for (const { name, count } of idCounts.values()) {
    if (count > MAX_COPIES_PER_CARD_NAME) {
      errors.push(
        `Card "${name}" exceeds the max ${MAX_COPIES_PER_CARD_NAME} copies limit (got ${count}).`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Deterministic Mulberry32 PRNG step returning [nextSeed, float0to1].
 */
export function nextRandom(seed: number): [number, number] {
  let t = (seed + 0x6d2b79f5) | 0;
  const nextSeed = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [nextSeed, value];
}

export function shuffleDeterministic<T>(
  items: readonly T[],
  seed: number,
): { items: T[]; seed: number } {
  const result = [...items];
  let currentSeed = seed;
  for (let i = result.length - 1; i > 0; i -= 1) {
    const [nextSeed, rand] = nextRandom(currentSeed);
    currentSeed = nextSeed;
    const j = Math.floor(rand * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return { items: result, seed: currentSeed };
}

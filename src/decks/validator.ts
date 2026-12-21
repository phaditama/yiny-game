import {
  DEFAULT_UNIVERSE_ID,
  affinityIndexToElement,
  getCardById,
  getUniverseCardIndex,
  isUnimplementedCustomEffect,
  isUnitCard,
  tagIndexToRace,
} from '../data';
import type { CardDefinition } from '../data/types';
import {
  MAX_COPIES_PER_CARD_NAME,
  MAX_EVOLUTION_DECK_SIZE,
  MAX_RESERVE_DECK_SIZE,
  MIN_RESERVE_DECK_SIZE,
  validateDeckList,
} from '../engine';
import type {
  CustomDeck,
  DeckLibraryFilter,
  DeckStatsSummary,
  DeckValidationSummary,
} from './types';

export const DEFAULT_LIBRARY_FILTER: DeckLibraryFilter = {
  search: '',
  category: 'ALL',
  element: 'ALL',
  race: 'ALL',
  levelBand: 'ALL',
  sortBy: 'NAME',
  sortDir: 'ASC',
};

/**
 * Returns the resolved card library for a Universe deduplicated by canonical `card.id`
 * so shared staples (e.g., SH-01, SH-02) appear only once.
 */
export function getDeduplicatedLibrary(
  universeId: string = DEFAULT_UNIVERSE_ID,
): CardDefinition[] {
  const seenIds = new Set<string>();
  const unique: CardDefinition[] = [];
  for (const card of getUniverseCardIndex(universeId).pool) {
    if (!seenIds.has(card.id)) {
      seenIds.add(card.id);
      unique.push(card);
    }
  }
  return unique;
}

/**
 * Counts how many copies of a card (matched by canonical `card.id`) exist across
 * Reserve + Evolution Zones combined, resolving legacy print IDs (e.g., CT-10 / EG-10 -> SH-01).
 */
export function getCardCopyCountById(
  deck: Pick<CustomDeck, 'reserveCardIds' | 'evolutionCardIds'> & {
    universeId?: string;
  },
  cardIdOrPrintId: string,
  cardResolver?: (idOrPrintId: string) => CardDefinition | undefined,
): number {
  const universeId = deck.universeId ?? DEFAULT_UNIVERSE_ID;
  const resolveCard =
    cardResolver ?? ((id: string) => getCardById(id, universeId));
  const targetCanonicalId = resolveCard(cardIdOrPrintId)?.id ?? cardIdOrPrintId;

  let count = 0;
  for (const id of [...deck.reserveCardIds, ...deck.evolutionCardIds]) {
    const resolved = resolveCard(id);
    if (resolved && resolved.id === targetCanonicalId) {
      count += 1;
    }
  }
  return count;
}

/**
 * Validates a deck against all deckbuilding rules within its target Universe's resolved pool
 * and provides a concise `shortReason` suitable for disabled picker tooltips and status badges.
 */
export function validateCustomDeck(
  deck: Pick<CustomDeck, 'reserveCardIds' | 'evolutionCardIds'> & {
    universeId?: string;
  },
  cardResolver?: (idOrPrintId: string) => CardDefinition | undefined,
): DeckValidationSummary {
  const universeId = deck.universeId ?? DEFAULT_UNIVERSE_ID;
  const resolveCard =
    cardResolver ?? ((id: string) => getCardById(id, universeId));

  const base = validateDeckList(
    {
      reserveCardIds: deck.reserveCardIds,
      evolutionCardIds: deck.evolutionCardIds,
      universeId,
    },
    resolveCard,
  );

  // Flag any CUSTOM_CODE / unimplemented cards so they cannot sneak into matches silently
  const unimplementedSet = new Set<string>();
  for (const id of [...deck.reserveCardIds, ...deck.evolutionCardIds]) {
    const card = resolveCard(id);
    if (card && isUnimplementedCustomEffect(card)) {
      unimplementedSet.add(card.name);
    }
  }
  const unimplementedCardNames = [...unimplementedSet];
  const warnings =
    unimplementedCardNames.length > 0
      ? [
          `Needs Engine Code (CUSTOM_CODE): ${unimplementedCardNames.join(', ')} will resolve as a no-op until coded.`,
        ]
      : [];

  if (base.valid) {
    return {
      valid: true,
      errors: [],
      shortReason: null,
      ...(warnings.length > 0 ? { warnings, unimplementedCardNames } : {}),
    };
  }

  let shortReason = base.errors[0] ?? 'Invalid deck';
  if (
    deck.reserveCardIds.length < MIN_RESERVE_DECK_SIZE ||
    deck.reserveCardIds.length > MAX_RESERVE_DECK_SIZE
  ) {
    shortReason = `Needs ${MIN_RESERVE_DECK_SIZE}–${MAX_RESERVE_DECK_SIZE} Reserve cards (has ${deck.reserveCardIds.length})`;
  } else if (deck.evolutionCardIds.length > MAX_EVOLUTION_DECK_SIZE) {
    shortReason = `Max ${MAX_EVOLUTION_DECK_SIZE} Evolution cards (has ${deck.evolutionCardIds.length})`;
  } else if (base.errors.some((e) => e.includes('exceeds the max'))) {
    shortReason = `Max ${MAX_COPIES_PER_CARD_NAME} copies per card`;
  } else if (base.errors.some((e) => e.includes('belongs in'))) {
    shortReason = 'Card in wrong deck zone';
  } else if (base.errors.some((e) => e.includes('Unknown card ID'))) {
    shortReason = 'Contains unknown card ID';
  }

  return {
    valid: false,
    errors: base.errors,
    shortReason,
    ...(warnings.length > 0 ? { warnings, unimplementedCardNames } : {}),
  };
}

export function canAddCardToDeck(
  deck: Pick<CustomDeck, 'reserveCardIds' | 'evolutionCardIds'> & {
    universeId?: string;
  },
  cardId: string,
): {
  allowed: boolean;
  targetZone: 'reserve' | 'evolution';
  reason?: string;
} {
  const universeId = deck.universeId ?? DEFAULT_UNIVERSE_ID;
  const card = getCardById(cardId, universeId);
  if (!card) {
    return { allowed: false, targetZone: 'reserve', reason: 'Unknown card.' };
  }

  const targetZone =
    card.category === 'Evolved Unit' ? 'evolution' : 'reserve';

  const currentCopies = getCardCopyCountById(deck, card.id);
  if (currentCopies >= MAX_COPIES_PER_CARD_NAME) {
    return {
      allowed: false,
      targetZone,
      reason: `Max ${MAX_COPIES_PER_CARD_NAME} copies of ${card.name}.`,
    };
  }

  if (targetZone === 'evolution') {
    if (deck.evolutionCardIds.length >= MAX_EVOLUTION_DECK_SIZE) {
      return {
        allowed: false,
        targetZone,
        reason: `Evolution Zone is full (${MAX_EVOLUTION_DECK_SIZE}/${MAX_EVOLUTION_DECK_SIZE}).`,
      };
    }
  } else if (deck.reserveCardIds.length >= MAX_RESERVE_DECK_SIZE) {
    return {
      allowed: false,
      targetZone,
      reason: `Reserve Zone is full (${MAX_RESERVE_DECK_SIZE}/${MAX_RESERVE_DECK_SIZE}).`,
    };
  }

  return { allowed: true, targetZone };
}

/**
 * Pure immutable helper to add 1 copy of a card (routed automatically by zone).
 */
export function addCardToDeck(deck: CustomDeck, cardId: string): CustomDeck {
  const check = canAddCardToDeck(deck, cardId);
  if (!check.allowed) return deck;
  const card = getCardById(cardId, deck.universeId)!;

  if (check.targetZone === 'evolution') {
    return {
      ...deck,
      evolutionCardIds: [...deck.evolutionCardIds, card.id],
      updatedAt: Date.now(),
    };
  }

  return {
    ...deck,
    reserveCardIds: [...deck.reserveCardIds, card.id],
    updatedAt: Date.now(),
  };
}

/**
 * Pure immutable helper to remove 1 copy of `cardId` (matching by canonical `card.id`) from a deck zone.
 */
export function removeCardFromDeck(
  deck: CustomDeck,
  cardId: string,
  zone: 'reserve' | 'evolution',
): CustomDeck {
  const universeId = deck.universeId ?? DEFAULT_UNIVERSE_ID;
  const targetCanonicalId = getCardById(cardId, universeId)?.id ?? cardId;
  const sourceList =
    zone === 'evolution' ? deck.evolutionCardIds : deck.reserveCardIds;

  const idx = sourceList.findIndex((id) => {
    if (id === cardId) return true;
    const resolved = getCardById(id, universeId);
    return resolved?.id === targetCanonicalId;
  });

  if (idx === -1) return deck;
  const nextList = [...sourceList];
  nextList.splice(idx, 1);

  if (zone === 'evolution') {
    return { ...deck, evolutionCardIds: nextList, updatedAt: Date.now() };
  }
  return { ...deck, reserveCardIds: nextList, updatedAt: Date.now() };
}

/**
 * Computes deck breakdown metrics for the mini Deck Stats strip.
 */
export function computeDeckStats(
  deck: Pick<CustomDeck, 'reserveCardIds' | 'evolutionCardIds'> & {
    universeId?: string;
  },
): DeckStatsSummary {
  const universeId = deck.universeId ?? DEFAULT_UNIVERSE_ID;
  const summary: DeckStatsSummary = {
    reserveCount: deck.reserveCardIds.length,
    evolutionCount: deck.evolutionCardIds.length,
    normalUnits: 0,
    specialUnits: 0,
    totalUnits: 0,
    freeDeployUnits: 0,
    promotedUnits: 0,
    spells: 0,
    divineInterventions: 0,
    traps: 0,
    elements: {
      Water: 0,
      Fire: 0,
      Wind: 0,
      Earth: 0,
    },
  };

  for (const id of deck.reserveCardIds) {
    const card = getCardById(id, universeId);
    if (!card) continue;
    if (card.category === 'Normal Unit') {
      summary.normalUnits += 1;
      summary.totalUnits += 1;
      if (card.level <= 4) summary.freeDeployUnits += 1;
      else summary.promotedUnits += 1;
      summary.elements[affinityIndexToElement(card.affinityIndex)] += 1;
    } else if (card.category === 'Special Unit') {
      summary.specialUnits += 1;
      summary.totalUnits += 1;
      if (card.level <= 4) summary.freeDeployUnits += 1;
      else summary.promotedUnits += 1;
      summary.elements[affinityIndexToElement(card.affinityIndex)] += 1;
    } else if (card.category === 'Spell Card') {
      summary.spells += 1;
    } else if (card.category === 'Divine Intervention') {
      summary.divineInterventions += 1;
    } else if (card.category === 'Trap Card') {
      summary.traps += 1;
    }
  }

  for (const id of deck.evolutionCardIds) {
    const card = getCardById(id, universeId);
    if (card && isUnitCard(card)) {
      summary.elements[affinityIndexToElement(card.affinityIndex)] += 1;
    }
  }

  return summary;
}

/**
 * Groups card IDs in a zone into ordered unique stacks by canonical `card.id` with quantities.
 */
export function groupDeckCardStacks(
  cardIds: readonly string[],
  universeId: string = DEFAULT_UNIVERSE_ID,
): Array<{ card: CardDefinition; quantity: number }> {
  const map = new Map<string, { card: CardDefinition; quantity: number }>();
  for (const id of cardIds) {
    const card = getCardById(id, universeId);
    if (!card) continue;
    const existing = map.get(card.id);
    if (existing) {
      existing.quantity += 1;
    } else {
      map.set(card.id, { card, quantity: 1 });
    }
  }

  const categoryOrder: Record<CardDefinition['category'], number> = {
    'Normal Unit': 1,
    'Special Unit': 2,
    'Evolved Unit': 3,
    'Spell Card': 4,
    'Divine Intervention': 5,
    'Trap Card': 6,
  };

  return [...map.values()].sort((a, b) => {
    const catDiff = categoryOrder[a.card.category] - categoryOrder[b.card.category];
    if (catDiff !== 0) return catDiff;
    const lvA = isUnitCard(a.card) ? a.card.level : 0;
    const lvB = isUnitCard(b.card) ? b.card.level : 0;
    if (lvA !== lvB) return lvB - lvA;
    return a.card.name.localeCompare(b.card.name);
  });
}

/**
 * Filters and sorts the deduplicated card library cleanly.
 */
export function filterAndSortLibrary(
  cards: readonly CardDefinition[],
  filter: DeckLibraryFilter,
): CardDefinition[] {
  const query = filter.search.trim().toLowerCase();

  const filtered = cards.filter((card) => {
    const elLabel = isUnitCard(card)
      ? affinityIndexToElement(card.affinityIndex)
      : null;
    const raceLabel = isUnitCard(card) ? tagIndexToRace(card.tagIndex) : null;

    if (query.length > 0) {
      const hay = `${card.name} ${card.text} ${card.subtype ?? ''} ${raceLabel ?? ''} ${elLabel ?? ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    if (filter.category !== 'ALL' && card.category !== filter.category) {
      return false;
    }
    if (filter.element !== 'ALL' && elLabel !== filter.element) {
      return false;
    }
    if (filter.race !== 'ALL' && raceLabel !== filter.race) {
      return false;
    }
    if (filter.levelBand !== 'ALL') {
      if (!isUnitCard(card)) return false;
      if (filter.levelBand === 'LV1_4' && card.level > 4) return false;
      if (filter.levelBand === 'LV5_6' && (card.level < 5 || card.level > 6)) {
        return false;
      }
      if (filter.levelBand === 'LV7_PLUS' && card.level < 7) return false;
    }
    return true;
  });

  const dir = filter.sortDir === 'ASC' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    if (filter.sortBy === 'NAME') {
      return a.name.localeCompare(b.name) * dir;
    }
    if (filter.sortBy === 'LEVEL') {
      const lvA = isUnitCard(a) ? a.level : -1;
      const lvB = isUnitCard(b) ? b.level : -1;
      if (lvA !== lvB) return (lvA - lvB) * dir;
      return a.name.localeCompare(b.name);
    }
    if (filter.sortBy === 'ATK') {
      const atkA = isUnitCard(a) ? a.atk : -1;
      const atkB = isUnitCard(b) ? b.atk : -1;
      if (atkA !== atkB) return (atkA - atkB) * dir;
      return a.name.localeCompare(b.name);
    }
    const defA = isUnitCard(a) ? a.def : -1;
    const defB = isUnitCard(b) ? b.def : -1;
    if (defA !== defB) return (defA - defB) * dir;
    return a.name.localeCompare(b.name);
  });
}

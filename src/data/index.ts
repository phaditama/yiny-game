import effectsRaw from './effects.json';
import type {
  CardDefinition,
  EffectDefinition,
  StarterDeckDefinition,
  UniverseGlossary,
  UniverseTheme,
} from './types';
import {
  DEFAULT_UNIVERSE_ID,
  HIGH_FANTASY_PACK,
  getUniverseCardIndex,
  getUniverseDecks,
} from './universeLoader';

export * from './types';
export * from './universeLoader';
export * from './universeAccess';

/** Sole global effect registry shared across all Universes. */
export const EFFECT_DATABASE: Readonly<Record<string, EffectDefinition>> =
  effectsRaw as unknown as Record<string, EffectDefinition>;

/** Default resolved card pool (High Fantasy: 28 UNIVERSE + 2 SHARED = 30 cards). */
export const CARD_DATABASE: readonly CardDefinition[] =
  getUniverseCardIndex(DEFAULT_UNIVERSE_ID).pool;

/** Default Universe starter decks (High Fantasy). */
export const STARTER_DECKS: readonly StarterDeckDefinition[] =
  getUniverseDecks(DEFAULT_UNIVERSE_ID);

export const DEFAULT_GLOSSARY: UniverseGlossary = HIGH_FANTASY_PACK.glossary;
export const DEFAULT_THEME: UniverseTheme = HIGH_FANTASY_PACK.theme;

export function getCardById(
  idOrPrintId: string,
  universeId: string = DEFAULT_UNIVERSE_ID,
): CardDefinition | undefined {
  return getUniverseCardIndex(universeId).byIdOrPrintId.get(idOrPrintId);
}

export function requireCardById(
  idOrPrintId: string,
  universeId: string = DEFAULT_UNIVERSE_ID,
): CardDefinition {
  const card = getCardById(idOrPrintId, universeId);
  if (!card) {
    throw new Error(`Unknown card ID: ${idOrPrintId}`);
  }
  return card;
}

export function getCardByName(
  name: string,
  universeId: string = DEFAULT_UNIVERSE_ID,
): CardDefinition | undefined {
  return getUniverseCardIndex(universeId).byName.get(name);
}

export function getEffectById(
  effectId: string | null | undefined,
): EffectDefinition | undefined {
  if (!effectId) return undefined;
  return EFFECT_DATABASE[effectId];
}

export function requireEffectById(effectId: string): EffectDefinition {
  const eff = EFFECT_DATABASE[effectId];
  if (!eff) {
    throw new Error(`Unknown effect ID: ${effectId}`);
  }
  return eff;
}

export function isUnimplementedCustomEffect(
  card: CardDefinition,
  effects: Readonly<Record<string, EffectDefinition>> = EFFECT_DATABASE,
): boolean {
  if (!card.effectId) return false;
  const eff = effects[card.effectId];
  if (!eff) return true;
  return eff.mode === 'CUSTOM_CODE';
}

export function getStarterDeckById(
  id: string,
  universeId: string = DEFAULT_UNIVERSE_ID,
): StarterDeckDefinition {
  const decks = getUniverseDecks(universeId);
  const deck = decks.find((d) => d.id === id);
  if (!deck) {
    throw new Error(`Unknown starter deck ID: ${id}`);
  }
  return deck;
}

export function expandDeckList(deck: StarterDeckDefinition): {
  reserveCardIds: string[];
  evolutionCardIds: string[];
} {
  const reserveCardIds: string[] = [];
  for (const entry of deck.reserveZone) {
    for (let i = 0; i < entry.quantity; i += 1) {
      reserveCardIds.push(entry.cardId);
    }
  }
  const evolutionCardIds: string[] = [];
  for (const entry of deck.evolutionZone) {
    for (let i = 0; i < entry.quantity; i += 1) {
      evolutionCardIds.push(entry.cardId);
    }
  }
  return { reserveCardIds, evolutionCardIds };
}

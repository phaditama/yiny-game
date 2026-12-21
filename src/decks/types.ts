import type {
  CardCategory,
  ElementType,
  RaceType,
  StarterDeckDefinition,
} from '../data/types';

export interface CustomDeck {
  id: string;
  universeId: string;
  name: string;
  reserveCardIds: string[];
  evolutionCardIds: string[];
  updatedAt: number;
}

export interface DeckValidationSummary {
  valid: boolean;
  errors: string[];
  /** Non-blocking warnings (e.g., CUSTOM_CODE cards marked Needs Engine Code). */
  warnings?: string[];
  /** Names of cards in this deck whose effect is CUSTOM_CODE / unimplemented. */
  unimplementedCardNames?: string[];
  /** Concise tooltip/badge summary for the first unmet rule, or null if valid. */
  shortReason: string | null;
}

export interface DeckStatsSummary {
  reserveCount: number;
  evolutionCount: number;
  normalUnits: number;
  specialUnits: number;
  totalUnits: number;
  freeDeployUnits: number;
  promotedUnits: number;
  spells: number;
  divineInterventions: number;
  traps: number;
  elements: Record<ElementType, number>;
}

export type LevelBandFilter = 'ALL' | 'LV1_4' | 'LV5_6' | 'LV7_PLUS';
export type LibrarySortBy = 'NAME' | 'LEVEL' | 'ATK' | 'DEF';
export type SortDirection = 'ASC' | 'DESC';

export interface DeckLibraryFilter {
  search: string;
  category: 'ALL' | CardCategory;
  element: 'ALL' | ElementType;
  race: 'ALL' | RaceType;
  levelBand: LevelBandFilter;
  sortBy: LibrarySortBy;
  sortDir: SortDirection;
}

export type DeckSelectionRef =
  | { kind: 'STARTER'; id: StarterDeckDefinition['id'] }
  | { kind: 'CUSTOM'; id: string };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ExportedDeckPayload {
  format: 'yiny-deck';
  version: 1;
  universeId?: string;
  name: string;
  reserveCardIds: string[];
  evolutionCardIds: string[];
}

export type ImportDeckResult =
  | {
      ok: true;
      deck: CustomDeck;
      validation: DeckValidationSummary;
    }
  | {
      ok: false;
      error: string;
    };

import { describe, expect, it } from 'vitest';
import { chooseBotAction } from '../../ai';
import { createGame, dispatch, type GameState, type PlayerId } from '../../engine';
import {
  DEFAULT_LIBRARY_FILTER,
  addCardToDeck,
  canAddCardToDeck,
  cloneCustomDeck,
  cloneStarterDeck,
  computeDeckStats,
  createEmptyDeck,
  deleteCustomDeck,
  exportDeckToJson,
  filterAndSortLibrary,
  getCardCopyCountById,
  getDeduplicatedLibrary,
  importDeckFromJson,
  loadCustomDecks,
  removeCardFromDeck,
  renameCustomDeck,
  saveCustomDeck,
  validateCustomDeck,
  type StorageLike,
} from '../index';

function createMockStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('Headless Deck Validator, Storage & Import/Export (Milestone 2)', () => {
  it('accepts valid 20-card and 30-card Reserve decks (with 0 to 5 Evolution cards)', () => {
    const deck20 = cloneStarterDeck('citadel-and-tide', 'Legal 20');
    expect(deck20.reserveCardIds.length).toBe(20);
    expect(deck20.evolutionCardIds.length).toBe(1);
    expect(validateCustomDeck(deck20)).toEqual({
      valid: true,
      errors: [],
      shortReason: null,
    });

    // Build a 30-card Reserve + 5-card Evolution legal deck
    let deck30 = cloneStarterDeck('citadel-and-tide', 'Legal 30');
    const extra10 = [
      'EG-01',
      'EG-01',
      'EG-02',
      'EG-02',
      'EG-03',
      'EG-03',
      'EG-04',
      'EG-04',
      'EG-05',
      'EG-06',
    ];
    for (const id of extra10) {
      deck30 = addCardToDeck(deck30, id);
    }
    // Add 4 more Evolved Units -> total 5 (3x CT-E1 + 2x EG-E1)
    deck30 = addCardToDeck(deck30, 'CT-E1');
    deck30 = addCardToDeck(deck30, 'CT-E1');
    deck30 = addCardToDeck(deck30, 'EG-E1');
    deck30 = addCardToDeck(deck30, 'EG-E1');

    expect(deck30.reserveCardIds.length).toBe(30);
    expect(deck30.evolutionCardIds.length).toBe(5);
    expect(validateCustomDeck(deck30).valid).toBe(true);

    // 31st Reserve card and 6th Evolution card are blocked by canAddCardToDeck
    expect(canAddCardToDeck(deck30, 'EG-07').allowed).toBe(false);
    expect(canAddCardToDeck(deck30, 'EG-E1').allowed).toBe(false);
  });

  it('rejects <20 or >30 Reserve cards and >5 Evolution cards', () => {
    const base = cloneStarterDeck('ember-and-gale');

    const under20 = {
      ...base,
      reserveCardIds: base.reserveCardIds.slice(0, 19),
    };
    const resUnder = validateCustomDeck(under20);
    expect(resUnder.valid).toBe(false);
    expect(resUnder.shortReason).toContain('20–30');

    const over30 = {
      ...base,
      reserveCardIds: [
        ...base.reserveCardIds,
        'CT-01',
        'CT-01',
        'CT-02',
        'CT-02',
        'CT-03',
        'CT-03',
        'CT-04',
        'CT-04',
        'CT-05',
        'CT-05',
        'CT-06',
      ],
    };
    expect(over30.reserveCardIds.length).toBe(31);
    const resOver = validateCustomDeck(over30);
    expect(resOver.valid).toBe(false);
    expect(resOver.shortReason).toContain('20–30');

    const over5Evo = {
      ...base,
      evolutionCardIds: ['CT-E1', 'CT-E1', 'CT-E1', 'EG-E1', 'EG-E1', 'EG-E1'],
    };
    const resEvo = validateCustomDeck(over5Evo);
    expect(resEvo.valid).toBe(false);
    expect(resEvo.shortReason).toContain('Max 5 Evolution');
  });

  it('enforces max 3 copies by card name across Reserve + Evolution combined (including shared staple print IDs)', () => {
    const base = cloneStarterDeck('citadel-and-tide');

    // Mix CT-10, EG-10, and SH-01 (all named "Rite of Convergence") -> 4 total copies must be rejected!
    const fourRites = {
      ...base,
      reserveCardIds: [
        ...base.reserveCardIds.filter((id) => id !== 'SH-01').slice(0, 16),
        'CT-10',
        'EG-10',
        'SH-01',
        'SH-01',
      ],
    };
    expect(getCardCopyCountById(fourRites, 'SH-01')).toBe(4);
    expect(getCardCopyCountById(fourRites, 'CT-10')).toBe(4);
    const res = validateCustomDeck(fourRites);
    expect(res.valid).toBe(false);
    expect(res.shortReason).toContain('Max 3 copies');

    // 4 copies of an Evolved Unit is also rejected
    const fourColossus = {
      ...base,
      evolutionCardIds: ['CT-E1', 'CT-E1', 'CT-E1', 'CT-E1'],
    };
    expect(validateCustomDeck(fourColossus).valid).toBe(false);
  });

  it('rejects Evolved Units in Reserve Zone and Reserve cards in Evolution Zone', () => {
    const base = cloneStarterDeck('citadel-and-tide');

    const evoInReserve = {
      ...base,
      reserveCardIds: [...base.reserveCardIds.slice(0, 19), 'CT-E1'],
      evolutionCardIds: [],
    };
    const r1 = validateCustomDeck(evoInReserve);
    expect(r1.valid).toBe(false);
    expect(r1.shortReason).toContain('wrong deck zone');

    const normalInEvo = {
      ...base,
      evolutionCardIds: ['CT-01'],
    };
    const r2 = validateCustomDeck(normalInEvo);
    expect(r2.valid).toBe(false);
    expect(r2.shortReason).toContain('wrong deck zone');
  });

  it('deduplicates library by card name and filters/sorts cleanly', () => {
    const lib = getDeduplicatedLibrary();
    expect(lib.length).toBe(30);
    expect(lib.filter((c) => c.name === 'Rite of Convergence').length).toBe(1);
    expect(lib.filter((c) => c.name === 'Aegis Rebuttal').length).toBe(1);

    const waterLv1to4 = filterAndSortLibrary(lib, {
      ...DEFAULT_LIBRARY_FILTER,
      element: 'Water',
      levelBand: 'LV1_4',
      sortBy: 'ATK',
      sortDir: 'DESC',
    });
    expect(waterLv1to4.length).toBe(4);
    expect(waterLv1to4[0].name).toBe('Tideguard Pikeman');
    expect(waterLv1to4[waterLv1to4.length - 1].name).toBe('Sunken Oracle');
  });

  it('supports CRUD persistence (Create, Clone Starter, Rename, Save, Delete) and stats computation', () => {
    const storage = createMockStorage();

    // Clone Citadel & Tide and Ember & Gale
    const ctClone = cloneStarterDeck('citadel-and-tide', 'My Citadel');
    const egClone = cloneStarterDeck('ember-and-gale', 'My Ember');

    saveCustomDeck(ctClone, storage);
    saveCustomDeck(egClone, storage);
    expect(loadCustomDecks(storage).length).toBe(2);

    // Compute stats on Citadel & Tide clone
    const stats = computeDeckStats(ctClone);
    expect(stats.reserveCount).toBe(20);
    expect(stats.evolutionCount).toBe(1);
    expect(stats.totalUnits).toBe(14);
    expect(stats.freeDeployUnits).toBe(12);
    expect(stats.promotedUnits).toBe(2);
    expect(stats.spells).toBe(3);
    expect(stats.divineInterventions).toBe(1);
    expect(stats.traps).toBe(2);

    // Rename & Clone custom deck
    renameCustomDeck(ctClone.id, 'Citadel Control v2', storage);
    const afterRename = loadCustomDecks(storage);
    expect(
      afterRename.find((d) => d.id === ctClone.id)?.name,
    ).toBe('Citadel Control v2');

    const copy = cloneCustomDeck(
      afterRename.find((d) => d.id === ctClone.id)!,
      'Citadel Backup',
    );
    const modified = removeCardFromDeck(copy, 'CT-04', 'reserve');
    saveCustomDeck(modified, storage);
    expect(loadCustomDecks(storage).length).toBe(3);

    // Delete
    deleteCustomDeck(egClone.id, storage);
    expect(loadCustomDecks(storage).length).toBe(2);

    // Create empty deck helper
    const empty = createEmptyDeck('Draft');
    expect(empty.reserveCardIds.length).toBe(0);
    expect(validateCustomDeck(empty).valid).toBe(false);
  });

  it('exports and imports valid JSON decks and cleanly rejects malformed or unknown card IDs', () => {
    const deck = cloneStarterDeck('ember-and-gale', 'Export Test');
    const json = exportDeckToJson(deck);

    const imported = importDeckFromJson(json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.deck.name).toBe('Export Test');
      expect(imported.deck.reserveCardIds).toEqual(deck.reserveCardIds);
      expect(imported.deck.evolutionCardIds).toEqual(deck.evolutionCardIds);
      expect(imported.validation.valid).toBe(true);
    }

    // Normalizes legacy print IDs (CT-10 -> SH-01) on import
    const withPrintId = JSON.stringify({
      format: 'yiny-deck',
      version: 1,
      name: 'Legacy Print IDs',
      reserveCardIds: [...deck.reserveCardIds.slice(0, 19), 'CT-10'],
      evolutionCardIds: ['EG-E1'],
    });
    const impPrint = importDeckFromJson(withPrintId);
    expect(impPrint.ok).toBe(true);
    if (impPrint.ok) {
      expect(impPrint.deck.reserveCardIds.includes('SH-01')).toBe(true);
    }

    // Rejects malformed JSON
    expect(importDeckFromJson('{ bad json').ok).toBe(false);

    // Rejects unknown card ID
    const unknownIdJson = JSON.stringify({
      format: 'yiny-deck',
      version: 1,
      name: 'Bad Card',
      reserveCardIds: ['FAKE-99'],
      evolutionCardIds: [],
    });
    const impUnknown = importDeckFromJson(unknownIdJson);
    expect(impUnknown.ok).toBe(false);
    if (!impUnknown.ok) {
      expect(impUnknown.error).toContain('Unknown card ID');
    }

    // Rejects Evolved Unit in reserveCardIds
    const wrongZoneJson = JSON.stringify({
      format: 'yiny-deck',
      version: 1,
      name: 'Wrong Zone',
      reserveCardIds: ['CT-E1'],
      evolutionCardIds: [],
    });
    expect(importDeckFromJson(wrongZoneJson).ok).toBe(false);
  });

  it('AI Bot legally pilots a mixed Citadel & Tide + Ember & Gale custom deck to match completion', () => {
    const mixedCustomDeck = {
      reserveCardIds: [
        'CT-01', // Tideguard Pikeman (Water)
        'CT-01',
        'CT-02', // Craghorn Berserker (Earth)
        'CT-03', // Mossback Tortoisekin (Earth)
        'CT-05', // Sunken Oracle (Water On Reveal)
        'CT-06', // Stonecall Shaman (Earth On Deploy)
        'EG-01', // Cinderblade Vanguard (Fire)
        'EG-01',
        'EG-02', // Galewing Skirmisher (Wind)
        'EG-02',
        'EG-05', // Ember Imp (Fire On Fallen)
        'EG-06', // Tempest Herald (Wind On Deploy)
        'EG-07', // Pyre Tactician (Fire Active)
        'EG-08', // Stormcrest Warlord (Wind Ongoing)
        'SH-01', // Rite of Convergence
        'CT-11', // Tidal Surge
        'EG-11', // Scorching Volley
        'EG-12', // Gale-Forged Halberd
        'CT-14', // Quagmire Pit
        'SH-02', // Aegis Rebuttal
      ],
      evolutionCardIds: ['CT-E1', 'EG-E1'],
    };

    expect(validateCustomDeck(mixedCustomDeck).valid).toBe(true);

    for (const seed of [17, 42, 88]) {
      let state: GameState = createGame({
        player0Name: 'AI Mixed Custom',
        player1Name: 'AI Citadel',
        player0Deck: mixedCustomDeck,
        player1Deck: 'citadel-and-tide',
        seed,
        shuffle: true,
      });

      let steps = 0;
      const maxSteps = 600;
      while (state.winner === null && steps < maxSteps) {
        const actor: PlayerId =
          state.pendingPrompt?.playerId ?? state.activePlayer;
        const action = chooseBotAction(state, actor);
        state = dispatch(state, action);
        steps += 1;
      }

      expect(state.winner).not.toBeNull();
      expect(steps).toBeLessThan(maxSteps);
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  CARD_DATABASE,
  STARTER_DECKS,
  expandDeckList,
  getCardById,
  getCardByName,
  getStarterDeckById,
} from '../../data';
import { validateDeckList } from '../deck';

describe('Card Database & Starter Decks (Milestone 1A)', () => {
  it('contains all 30 unique cards from YINY_2-Deck_Starter_Clash.xlsx', () => {
    expect(CARD_DATABASE.length).toBe(30);
    // Shared staples resolve by both canonical ID and deck print IDs
    expect(getCardById('SH-01')?.name).toBe('Rite of Convergence');
    expect(getCardById('CT-10')?.name).toBe('Rite of Convergence');
    expect(getCardById('EG-10')?.name).toBe('Rite of Convergence');
    expect(getCardById('SH-02')?.name).toBe('Aegis Rebuttal');
    expect(getCardById('CT-15')?.name).toBe('Aegis Rebuttal');
    expect(getCardById('EG-15')?.name).toBe('Aegis Rebuttal');
  });

  it('defines both Starter Decks with exact 20 Reserve + 1 Evolution composition', () => {
    expect(STARTER_DECKS.length).toBe(2);

    const ct = getStarterDeckById('citadel-and-tide');
    const eg = getStarterDeckById('ember-and-gale');

    const ctExpanded = expandDeckList(ct);
    const egExpanded = expandDeckList(eg);

    expect(ctExpanded.reserveCardIds.length).toBe(20);
    expect(ctExpanded.evolutionCardIds.length).toBe(1);
    expect(egExpanded.reserveCardIds.length).toBe(20);
    expect(egExpanded.evolutionCardIds.length).toBe(1);

    expect(validateDeckList(ctExpanded)).toEqual({ valid: true, errors: [] });
    expect(validateDeckList(egExpanded)).toEqual({ valid: true, errors: [] });

    // Verify category counts (14 units, 3 spells, 1 Divine Intervention, 2 traps)
    for (const expanded of [ctExpanded, egExpanded]) {
      const cards = expanded.reserveCardIds.map((id) => getCardById(id)!);
      const units = cards.filter(
        (c) => c.category === 'Normal Unit' || c.category === 'Special Unit',
      );
      const spells = cards.filter((c) => c.category === 'Spell Card');
      const fields = cards.filter((c) => c.category === 'Divine Intervention');
      const traps = cards.filter((c) => c.category === 'Trap Card');

      expect(units.length).toBe(14);
      expect(spells.length).toBe(3);
      expect(fields.length).toBe(1);
      expect(traps.length).toBe(2);
    }
  });

  it('matches key card stats and evolution materials accurately', () => {
    const colossus = getCardByName('Tidebreaker Colossus');
    expect(colossus?.category).toBe('Evolved Unit');
    if (colossus?.category === 'Evolved Unit') {
      expect(colossus.atk).toBe(2700);
      expect(colossus.def).toBe(2300);
      expect(colossus.materials).toEqual(['CT-01', 'CT-02']);
    }

    const gryphon = getCardByName('Inferno Gryphon Knight');
    expect(gryphon?.category).toBe('Evolved Unit');
    if (gryphon?.category === 'Evolved Unit') {
      expect(gryphon.atk).toBe(2800);
      expect(gryphon.def).toBe(2000);
      expect(gryphon.materials).toEqual(['EG-01', 'EG-02']);
    }
  });

  it('enforces deck validation rules (20-30 Reserve, max 5 Evo, max 3 copies by name)', () => {
    const validBase = expandDeckList(getStarterDeckById('citadel-and-tide'));

    // Too few Reserve cards
    const tooSmall = validateDeckList({
      reserveCardIds: validBase.reserveCardIds.slice(0, 19),
      evolutionCardIds: validBase.evolutionCardIds,
    });
    expect(tooSmall.valid).toBe(false);

    // Too many Reserve cards (>30)
    const tooLarge = validateDeckList({
      reserveCardIds: [
        ...validBase.reserveCardIds,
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
        'EG-07',
      ],
      evolutionCardIds: [],
    });
    expect(tooLarge.valid).toBe(false);

    // Too many Evolution cards (>5)
    const tooManyEvo = validateDeckList({
      reserveCardIds: validBase.reserveCardIds,
      evolutionCardIds: ['CT-E1', 'CT-E1', 'CT-E1', 'EG-E1', 'EG-E1', 'EG-E1'],
    });
    expect(tooManyEvo.valid).toBe(false);

    // Exceeds 3 copies of same card name (even using different print IDs CT-10 & EG-10)
    const fourCopies = validateDeckList({
      reserveCardIds: [
        ...validBase.reserveCardIds.slice(0, 16),
        'CT-10',
        'EG-10',
        'SH-01',
        'SH-01',
      ],
      evolutionCardIds: [],
    });
    expect(fourCopies.valid).toBe(false);
    expect(fourCopies.errors.some((e) => e.includes('Rite of Convergence'))).toBe(
      true,
    );

    // Evolution card placed in Reserve Zone is rejected
    const wrongZone = validateDeckList({
      reserveCardIds: [...validBase.reserveCardIds.slice(0, 19), 'CT-E1'],
      evolutionCardIds: [],
    });
    expect(wrongZone.valid).toBe(false);
  });
});

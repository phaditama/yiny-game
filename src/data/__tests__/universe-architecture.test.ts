import { describe, expect, it } from 'vitest';
import {
  CARD_DATABASE,
  EFFECT_DATABASE,
  HIGH_FANTASY_PACK,
  SHARED_CARDS,
  buildUniverseCardIndex,
  resolveActiveUniverse,
  resolveUniverseAccess,
  resolveUniverseCardPool,
  type UniverseGlossary,
  type UniverseManifest,
  type UniversePack,
} from '..';
import {
  getCardCopyCountById,
  migrateLegacyDeck,
  validateCustomDeck,
} from '../../decks';
import {
  UNIVERSAL_CATEGORY_LABELS,
  UNIVERSAL_TRIGGER_LABELS,
  UNIVERSAL_ZONE_LABELS,
  generateEffectText,
  validateCardDefinition,
} from '../../engine';

describe('Multi-Universe Architecture (Pass 2)', () => {
  it('resolves High Fantasy pool (28 UNIVERSE + 2 SHARED = 30) and applies skinOverrides while preserving canonical ID & 3-copy cap', () => {
    expect(HIGH_FANTASY_PACK.cards.length).toBe(28);
    expect(SHARED_CARDS.length).toBe(2);
    expect(CARD_DATABASE.length).toBe(30);
    expect(HIGH_FANTASY_PACK.cards.every((c) => c.scope === 'UNIVERSE')).toBe(true);
    expect(SHARED_CARDS.every((c) => c.scope === 'SHARED')).toBe(true);

    // Mock alternate Universe that re-skins SH-01 ("Rite of Convergence") -> "Solstice Fusion"
    const winterManifest: UniverseManifest = {
      ...HIGH_FANTASY_PACK.manifest,
      id: 'winter-eve',
      title: 'Winter Eve',
      sharedPoolPolicy: 'WHITELIST',
      sharedCardIds: ['SH-01'],
      skinOverrides: {
        'SH-01': {
          name: 'Solstice Fusion',
          lore: 'Beneath the aurora, twin spirits converge into one.',
          imagePath: '/universes/winter-eve/art/solstice-fusion.webp',
        },
      },
      assetsBasePath: '/universes/winter-eve',
    };
    const winterPack: UniversePack = {
      ...HIGH_FANTASY_PACK,
      manifest: winterManifest,
    };

    const resolvedPool = resolveUniverseCardPool(winterPack, SHARED_CARDS);
    expect(resolvedPool.length).toBe(29); // 28 universe cards + 1 whitelisted shared card (SH-01 only)
    expect(resolvedPool.some((c) => c.id === 'SH-02')).toBe(false);

    const skinnedRite = resolvedPool.find((c) => c.id === 'SH-01')!;
    expect(skinnedRite.id).toBe('SH-01');
    expect(skinnedRite.effectId).toBe('RITE_OF_CONVERGENCE');
    expect(skinnedRite.name).toBe('Solstice Fusion');
    expect(skinnedRite.lore).toBe(
      'Beneath the aurora, twin spirits converge into one.',
    );
    expect(skinnedRite.imagePath).toBe(
      '/universes/winter-eve/art/solstice-fusion.webp',
    );
    expect(
      validateCardDefinition(skinnedRite, resolvedPool, EFFECT_DATABASE).errors,
    ).toEqual([]);

    // Canonical-ID 3-copy limit still catches mixing CT-10, EG-10, and SH-01 even when SH-01 is renamed!
    const winterIndex = buildUniverseCardIndex(winterPack, SHARED_CARDS);
    const resolveWinter = (id: string) => winterIndex.byIdOrPrintId.get(id);
    const filler16 = Array.from({ length: 16 }, (_, i) =>
      i % 2 === 0 ? 'CT-01' : 'CT-02',
    ).slice(0, 16);
    // Use valid <=3 copy fillers for the 16 non-SH-01 slots
    const legalFillers = [
      'CT-01', 'CT-01', 'CT-01',
      'CT-02', 'CT-02', 'CT-02',
      'CT-03', 'CT-03', 'CT-03',
      'CT-04', 'CT-04', 'CT-04',
      'CT-05', 'CT-05', 'CT-06', 'CT-07',
    ];
    expect(filler16.length).toBe(16);

    const fourCopies = {
      universeId: 'winter-eve',
      reserveCardIds: [...legalFillers, 'SH-01', 'CT-10', 'EG-10', 'SH-01'],
      evolutionCardIds: [],
    };
    expect(getCardCopyCountById(fourCopies, 'SH-01', resolveWinter)).toBe(4);
    const check = validateCustomDeck(fourCopies, resolveWinter);
    expect(check.valid).toBe(false);
    expect(check.errors.some((e) => e.includes('Solstice Fusion'))).toBe(true);
  });

  it('evaluates resolveUniverseAccess & resolveActiveUniverse across MANUAL, SCHEDULED, STORY, and ?universe= override', () => {
    const baseManifest: UniverseManifest = {
      ...HIGH_FANTASY_PACK.manifest,
      id: 'high-fantasy',
      priority: 0,
      access: { manual: true },
    };

    const winterHidden: UniverseManifest = {
      ...baseManifest,
      id: 'winter-eve',
      title: 'Winter Eve',
      priority: 20,
      access: {
        scheduled: {
          mode: 'RECURRING_ANNUAL',
          start: '12-15',
          end: '01-05',
          postEventPolicy: 'HIDE',
        },
      },
    };

    const harvestArchived: UniverseManifest = {
      ...baseManifest,
      id: 'harvest-moon',
      title: 'Harvest Moon',
      priority: 15,
      access: {
        scheduled: {
          mode: 'FIXED_RANGE',
          start: '2026-10-01',
          end: '2026-10-31',
          postEventPolicy: 'ARCHIVE_PLAYABLE',
        },
      },
    };

    const eclipseKeep: UniverseManifest = {
      ...baseManifest,
      id: 'solar-eclipse',
      title: 'Solar Eclipse',
      priority: 25,
      access: {
        scheduled: {
          mode: 'FIXED_RANGE',
          start: '2026-04-01',
          end: '2026-04-10',
          postEventPolicy: 'KEEP_IF_UNLOCKED',
        },
      },
    };

    const storyAnd: UniverseManifest = {
      ...baseManifest,
      id: 'astral-citadel',
      title: 'Astral Citadel',
      priority: 10,
      access: {
        story: {
          operator: 'AND',
          requiredFlags: ['CHAPTER_1_CLEAR', 'DEFEATED_COLOSSUS'],
        },
      },
    };

    const storyOr: UniverseManifest = {
      ...baseManifest,
      id: 'ember-depths',
      title: 'Ember Depths',
      priority: 5,
      access: {
        story: {
          operator: 'OR',
          requiredFlags: ['SECRET_KEY', 'CHAPTER_1_CLEAR'],
        },
      },
    };

    const allUniverses = [
      baseManifest,
      winterHidden,
      harvestArchived,
      eclipseKeep,
      storyAnd,
      storyOr,
    ];

    // 1. Recurring annual year-wrap check (Dec 24 and Jan 3 active; Feb 10 hidden)
    const dec24 = new Date('2026-12-24T12:00:00Z');
    const jan03 = new Date('2027-01-03T12:00:00Z');
    const feb10 = new Date('2026-02-10T12:00:00Z');

    expect(resolveUniverseAccess(winterHidden, { now: dec24 })).toMatchObject({
      accessible: true,
      visible: true,
      isScheduledActive: true,
      reason: 'SCHEDULED_ACTIVE',
    });
    expect(resolveUniverseAccess(winterHidden, { now: jan03 }).isScheduledActive).toBe(true);
    expect(resolveUniverseAccess(winterHidden, { now: feb10 })).toMatchObject({
      accessible: false,
      visible: false,
      isScheduledActive: false,
      reason: 'LOCKED',
    });

    // 2. Post-event policies: ARCHIVE_PLAYABLE vs KEEP_IF_UNLOCKED
    expect(resolveUniverseAccess(harvestArchived, { now: feb10 })).toMatchObject({
      accessible: true,
      visible: true,
      isScheduledActive: false,
      reason: 'SCHEDULED_ARCHIVED',
    });
    expect(resolveUniverseAccess(eclipseKeep, { now: feb10 })).toMatchObject({
      accessible: false,
      reason: 'LOCKED',
    });
    expect(
      resolveUniverseAccess(eclipseKeep, {
        now: feb10,
        unlockedUniverseIds: ['solar-eclipse'],
      }),
    ).toMatchObject({
      accessible: true,
      visible: true,
      reason: 'SCHEDULED_KEPT_UNLOCKED',
    });

    // 3. Story AND vs OR flag evaluation
    expect(
      resolveUniverseAccess(storyAnd, { storyFlags: ['CHAPTER_1_CLEAR'] }).accessible,
    ).toBe(false);
    expect(
      resolveUniverseAccess(storyAnd, {
        storyFlags: ['CHAPTER_1_CLEAR', 'DEFEATED_COLOSSUS'],
      }),
    ).toMatchObject({
      accessible: true,
      isStoryUnlocked: true,
      reason: 'STORY_UNLOCKED',
    });
    expect(
      resolveUniverseAccess(storyOr, { storyFlags: ['CHAPTER_1_CLEAR'] }).isStoryUnlocked,
    ).toBe(true);

    // 4. Priority order in resolveActiveUniverse:
    // (a) ?universe= override beats everything (even a locked Universe!)
    expect(
      resolveActiveUniverse(allUniverses, {
        now: feb10,
        urlOverrideId: 'winter-eve',
        lastManualUniverseId: 'high-fantasy',
      }).id,
    ).toBe('winter-eve');

    // (b) Last manual choice (if accessible) beats active Scheduled
    expect(
      resolveActiveUniverse(allUniverses, {
        now: dec24,
        lastManualUniverseId: 'high-fantasy',
      }).id,
    ).toBe('high-fantasy');

    // (c) If last manual choice is now locked, fall through to highest-priority active Scheduled
    expect(
      resolveActiveUniverse(allUniverses, {
        now: dec24,
        lastManualUniverseId: 'solar-eclipse',
      }).id,
    ).toBe('winter-eve');

    // (d) No manual / no active Scheduled -> highest-priority unlocked Story Universe
    expect(
      resolveActiveUniverse(allUniverses, {
        now: feb10,
        storyFlags: ['CHAPTER_1_CLEAR', 'DEFEATED_COLOSSUS'],
      }).id,
    ).toBe('astral-citadel');

    // (e) No manual / no active Scheduled / no unlocked Story -> permanent fallback ('high-fantasy')
    expect(
      resolveActiveUniverse(allUniverses, {
        now: feb10,
      }).id,
    ).toBe('high-fantasy');
  });

  it('migrateLegacyDeck upgrades untagged decks and normalizes CT-10/EG-10/CT-15/EG-15 print IDs', () => {
    const legacySaved = {
      id: 'legacy-deck-1',
      name: 'Old Starter Remix',
      reserveCardIds: [
        'CT-01',
        'CT-02',
        'CT-10', // -> SH-01
        'EG-10', // -> SH-01
        'CT-15', // -> SH-02
        'EG-15', // -> SH-02
      ],
      evolutionCardIds: ['CT-E1'],
      updatedAt: 1700000000000,
    };

    const migrated = migrateLegacyDeck(legacySaved);
    expect(migrated).not.toBeNull();
    expect(migrated!.universeId).toBe('high-fantasy');
    expect(migrated!.reserveCardIds).toEqual([
      'CT-01',
      'CT-02',
      'SH-01',
      'SH-01',
      'SH-02',
      'SH-02',
    ]);
    expect(migrated!.evolutionCardIds).toEqual(['CT-E1']);

    // Rejects corrupted records or unknown card IDs cleanly
    expect(migrateLegacyDeck(null)).toBeNull();
    expect(
      migrateLegacyDeck({
        id: 'bad',
        name: 'Bad',
        reserveCardIds: ['NONEXISTENT-99'],
        evolutionCardIds: [],
      }),
    ).toBeNull();
  });

  it('generateEffectText renders locked universal zone/category/trigger labels and swaps glossary affinities/tags/verbs cleanly', () => {
    // Verify locked universal constants
    expect(UNIVERSAL_ZONE_LABELS.unitZone).toBe('Unit Zone');
    expect(UNIVERSAL_ZONE_LABELS.fieldZone).toBe('Field Zone');
    expect(UNIVERSAL_ZONE_LABELS.discardZone).toBe('Discard Zone');
    expect(UNIVERSAL_CATEGORY_LABELS.field).toBe('Field');
    expect(UNIVERSAL_TRIGGER_LABELS.ON_FALLEN).toBe('On Exit');

    // High Fantasy default text uses universal zone/category/trigger labels
    const riteText = generateEffectText(EFFECT_DATABASE.RITE_OF_CONVERGENCE);
    expect(riteText).toContain('Unit Zone');
    expect(riteText).toContain('Discard Zone');
    expect(riteText).not.toContain('Deployment Zone');
    expect(riteText).not.toContain('Fallen Zone');

    const aegisText = generateEffectText(EFFECT_DATABASE.AEGIS_REBUTTAL);
    expect(aegisText).toContain('Field');
    expect(aegisText).toContain('Discard Zone');
    expect(aegisText).not.toContain('Divine Intervention');

    const riptideText = generateEffectText(EFFECT_DATABASE.RIPTIDE_STALKER_FALLEN);
    expect(riptideText).toContain('On Exit:');
    expect(riptideText).toContain('Water');
    expect(riptideText).not.toContain('On Fallen:');

    // Canonical material IDs resolve to card display names
    const colossusCard = CARD_DATABASE.find((c) => c.id === 'CT-E1')!;
    const colossusText = generateEffectText(
      EFFECT_DATABASE.TIDEBREAKER_COLOSSUS_ONGOING,
      {
        category: colossusCard.category,
        materials:
          colossusCard.category === 'Evolved Unit'
            ? colossusCard.materials
            : undefined,
      },
    );
    expect(colossusText).toContain('"Tideguard Pikeman" + "Craghorn Berserker"');

    // Mock Winter Eve glossary swaps Affinities, Tags, Player Title, and Verbs while keeping Universal Zones locked!
    const winterGlossary: UniverseGlossary = {
      affinities: [
        { index: 0, label: 'Frost', key: 'frost', color: '#bae6fd', iconKey: 'frost' },
        { index: 1, label: 'Hearth', key: 'hearth', color: '#f97316', iconKey: 'hearth' },
        { index: 2, label: 'Gale', key: 'gale', color: '#6ee7b7', iconKey: 'gale' },
        { index: 3, label: 'Pine', key: 'pine', color: '#84cc16', iconKey: 'pine' },
      ],
      tags: [
        { index: 0, label: 'Toymaker', key: 'toymaker' },
        { index: 1, label: 'Sprite', key: 'sprite' },
        { index: 2, label: 'Yeti', key: 'yeti' },
        { index: 3, label: 'Reindeer', key: 'reindeer' },
        { index: 4, label: 'Starborn', key: 'starborn' },
      ],
      categories: {
        normalUnit: 'Normal Unit',
        specialUnit: 'Special Unit',
        evolvedUnit: 'Evolved Unit',
        spell: 'Charm',
        field: 'Field',
        trap: 'Snare',
      },
      subtypes: {
        instant: 'Instant',
        relic: 'Keepsake',
        aura: 'Carol',
        snare: 'Trap',
        counter: 'Counter',
      },
      playerTitle: 'Giftbringer',
      verbs: {
        evolve: 'Awaken',
        destroy: 'shatter',
        exile: 'banish',
      },
    };

    const winterRecruit = generateEffectText(
      EFFECT_DATABASE.RIPTIDE_STALKER_FALLEN,
      undefined,
      winterGlossary,
    );
    expect(winterRecruit).toContain('On Exit:');
    expect(winterRecruit).toContain('Frost');
    expect(winterRecruit).toContain('Reserve Zone');
    expect(winterRecruit).not.toContain('Water');

    const winterBurn = generateEffectText(
      EFFECT_DATABASE.SCORCHING_VOLLEY,
      undefined,
      winterGlossary,
    );
    expect(winterBurn).toContain('Giftbringer');
    expect(winterBurn).toContain('shatter');
    expect(winterBurn).toContain('Carol or Keepsake Charm');

    const winterEvolve = generateEffectText(
      EFFECT_DATABASE.RITE_OF_CONVERGENCE,
      undefined,
      winterGlossary,
    );
    expect(winterEvolve).toContain('Awaken 1 unit from your Evolution Zone');
    expect(winterEvolve).toContain('Unit Zone');
    expect(winterEvolve).toContain('Discard Zone');
  });
});

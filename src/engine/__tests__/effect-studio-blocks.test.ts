import { describe, expect, it } from 'vitest';
import {
  CARD_DATABASE,
  EFFECT_DATABASE,
  isUnimplementedCustomEffect,
} from '../../data';
import type { CardDefinition, EffectDefinition } from '../../data/types';
import {
  dispatch,
  generateEffectText,
  getDiscardPromptView,
  validateCardDefinition,
  validateEffectDefinition,
} from '../index';
import { executeBlockSteps } from '../effectInterpreter';
import { initiateDiscardPrompt } from '../effects';
import { createTestGame, placeUnitOnField } from './testUtils';

describe('Data-Driven Block Effect Schema, Interpreter, Text Generator & Blueprint Validator', () => {
  it('validates all 30 migrated starter cards and global effects with zero Blueprint errors', () => {
    expect(CARD_DATABASE.length).toBe(30);
    expect(Object.keys(EFFECT_DATABASE).length).toBeGreaterThanOrEqual(20);

    const starterEffectIds = new Set(
      CARD_DATABASE.map((c) => c.effectId).filter((id): id is string => Boolean(id)),
    );
    expect(starterEffectIds.size).toBe(20);

    for (const effect of Object.values(EFFECT_DATABASE)) {
      const result = validateEffectDefinition(effect);
      expect(result.errors, `Effect ${effect.id} had errors`).toEqual([]);
      if (starterEffectIds.has(effect.id)) {
        expect(effect.mode).toBe('BLOCK');
      }

      const generated = generateEffectText(effect);
      expect(generated.length).toBeGreaterThan(10);
      expect(generated).not.toContain('undefined');
    }

    for (const card of CARD_DATABASE) {
      const result = validateCardDefinition(card, CARD_DATABASE, EFFECT_DATABASE);
      expect(result.errors, `Card ${card.id} (${card.name}) had errors`).toEqual([]);
      expect(isUnimplementedCustomEffect(card)).toBe(false);
    }
  });

  it('effectText.ts explicitly emits Hard Once Per Turn, Effect Damage, Pay HP, and Discard visibility rules', () => {
    const oracleText = generateEffectText(EFFECT_DATABASE.SUNKEN_ORACLE_REVEAL);
    expect(oracleText).toContain('On Reveal');
    expect(oracleText).toContain('Hard Once Per Turn');
    expect(oracleText).toContain('discard 1 card from your hand');

    const aegisText = generateEffectText(EFFECT_DATABASE.AEGIS_REBUTTAL);
    expect(aegisText).toContain('Pay 500 HP');
    expect(aegisText).toContain('cancel');

    const colossusCard = CARD_DATABASE.find((c) => c.id === 'CT-E1')!;
    const colossusText = generateEffectText(
      EFFECT_DATABASE.TIDEBREAKER_COLOSSUS_ONGOING,
      {
        category: colossusCard.category,
        materials: colossusCard.category === 'Evolved Unit' ? colossusCard.materials : undefined,
      },
    );
    expect(colossusText).toContain('Materials:');
    expect(colossusText).toContain('400 Effect Damage');
    expect(colossusText).toContain('Hard Once Per Turn');

    const blindDiscardEffect: EffectDefinition = {
      id: 'TEST_BLIND_DISCARD',
      name: 'Mind Fog',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'DISCARD', count: 1, discardMode: 'OPPONENT_BLIND' }],
      aiMeta: { role: 'DISCARD', priority: 70 },
    };
    expect(generateEffectText(blindDiscardEffect).toLowerCase()).toContain('blindly');
    expect(generateEffectText(blindDiscardEffect)).toContain('reveal it');

    const revealedDiscardEffect: EffectDefinition = {
      id: 'TEST_REVEALED_DISCARD',
      name: 'Soul Probe',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'DISCARD', count: 1, discardMode: 'OPPONENT_REVEALED' }],
      aiMeta: { role: 'DISCARD', priority: 80 },
    };
    expect(generateEffectText(revealedDiscardEffect)).toContain(
      "Reveal your opponent's hand",
    );
  });

  it('effectValidator.ts enforces Blueprint guardrails (Normal no effect, reserved elements, banned subtypes, Base64 rejection, CUSTOM_CODE warning)', () => {
    const badNormal = {
      id: 'TEST-N1',
      printIds: ['TEST-N1'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Illegal Normal',
      deckZone: 'Reserve Zone',
      category: 'Normal Unit',
      subtype: 'On Deploy',
      affinityIndex: 'Light',
      tagIndex: 0,
      level: 4,
      atk: 1600,
      def: 1200,
      effectId: 'STONECALL_SHAMAN_DEPLOY',
      text: 'Invalid',
      designNotes: '',
      imagePath: 'data:image/webp;base64,UklGRh4AAABXRUJQ',
    } as unknown as CardDefinition;

    const normalRes = validateCardDefinition(badNormal, CARD_DATABASE, EFFECT_DATABASE);
    const codes = normalRes.errors.map((e) => e.code);
    expect(codes).toContain('RESERVED_ELEMENT');
    expect(codes).toContain('NORMAL_UNIT_HAS_EFFECT');
    expect(codes).toContain('NORMAL_UNIT_HAS_SUBTYPE');
    expect(codes).toContain('BASE64_ART_FORBIDDEN');

    const badSpell = {
      id: 'TEST-S1',
      printIds: ['TEST-S1'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Banned Quick-Play',
      deckZone: 'Reserve Zone',
      category: 'Spell Card',
      subtype: 'Quick-Play',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: 'TIDAL_SURGE',
      text: 'Invalid',
      designNotes: '',
      imagePath: '/universes/high-fantasy/art/../escape.webp',
    } as unknown as CardDefinition;

    const spellRes = validateCardDefinition(badSpell, CARD_DATABASE, EFFECT_DATABASE);
    expect(spellRes.errors.map((e) => e.code)).toContain('BANNED_SUBTYPE');
    expect(spellRes.errors.map((e) => e.code)).toContain('INVALID_ART_PATH');

    const customEffect: EffectDefinition = {
      id: 'CUSTOM_BOSS_MECHANIC',
      name: 'Custom Boss Spec',
      mode: 'CUSTOM_CODE',
      trigger: 'ON_DEPLOY',
      hardOncePerTurn: true,
      steps: [],
      customSpecText: 'On Deploy: Swap ATK and DEF of all units until end of turn.',
      aiMeta: { role: 'UTILITY', priority: 80 },
    };
    const effRes = validateEffectDefinition(customEffect);
    expect(effRes.errors).toEqual([]);
    expect(effRes.warnings.map((w) => w.code)).toContain('CUSTOM_CODE_UNIMPLEMENTED');

    const badCounterStep: EffectDefinition = {
      id: 'BAD_SNARE_NEGATE',
      name: 'Illegal Snare Negate',
      mode: 'BLOCK',
      trigger: 'SNARE',
      hardOncePerTurn: false,
      steps: [
        {
          action: 'NEGATE_ACTIVATION',
          targetCategories: ['Spell Card'],
        },
      ],
      aiMeta: { role: 'NEGATE', priority: 90 },
    };
    expect(validateEffectDefinition(badCounterStep).errors.map((e) => e.code)).toContain(
      'NEGATE_REQUIRES_COUNTER',
    );
  });

  it('executes block steps cleanly for HEAL_HP, all 3 DISCARD modes, RECOVER_FROM_FALLEN, EXILE_TO_VOID, and 2-step chaining', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 1, 0, 'EG-01', { stance: 'ATTACK', faceUp: true, enteredTurn: 1 }).state;
    // Ensure P1 has 2 cards in hand for blind + revealed discard tests
    s.players[1].hand = s.players[1].hand.slice(0, 2);

    // 1. HEAL_HP + DEAL_EFFECT_DAMAGE
    executeBlockSteps(
      s,
      [
        { action: 'HEAL_HP', target: 'SELF', amount: 600 },
        { action: 'DEAL_EFFECT_DAMAGE', target: 'OPPONENT', amount: 300 },
      ],
      {
        controller: 0,
        sourceCardName: 'Sunlit Blessing',
        sourceEffectId: 'SUNLIT_BLESSING',
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(s.players[0].hp).toBe(4600);
    expect(s.players[1].hp).toBe(3700);

    // 2. OPPONENT_BLIND discard followed by DRAW_CARDS (2-step prompt chaining!)
    const paused = executeBlockSteps(
      s,
      [
        { action: 'DISCARD', count: 1, discardMode: 'OPPONENT_BLIND' },
        { action: 'DRAW_CARDS', target: 'SELF', count: 1 },
      ],
      {
        controller: 0,
        sourceCardName: 'Mind Drain',
        sourceEffectId: 'MIND_DRAIN',
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(paused).toBe(true);
    expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');
    const blindView = getDiscardPromptView(s);
    expect(blindView?.every((c) => c.faceUp === false && c.cardId === null)).toBe(true);

    const handBefore = s.players[0].hand.length;
    const pickedId = s.players[1].hand[0].instanceId;
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [pickedId],
    });
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[1].fallenZone.some((c) => c.instanceId === pickedId)).toBe(true);
    // Step 2 (DRAW_CARDS) fired automatically after Step 1 prompt resolved!
    expect(s.players[0].hand.length).toBe(handBefore + 1);

    // 3. OPPONENT_REVEALED discard exposes opponent's cardIds
    executeBlockSteps(
      s,
      [{ action: 'DISCARD', count: 1, discardMode: 'OPPONENT_REVEALED' }],
      {
        controller: 0,
        sourceCardName: 'Soul Probe',
        sourceEffectId: 'SOUL_PROBE',
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    const revealedView = getDiscardPromptView(s);
    expect(revealedView?.every((c) => c.faceUp === true && c.cardId !== null)).toBe(true);
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [s.players[1].hand[0].instanceId],
    });
    expect(s.players[1].hand.length).toBe(0);

    // 4. EXILE_TO_VOID targeting ENEMY_UNIT moves unit to Void Zone (not Fallen)
    executeBlockSteps(
      s,
      [{ action: 'EXILE_TO_VOID', target: 'ENEMY_UNIT', faceUpOnly: true }],
      {
        controller: 0,
        sourceCardName: 'Void Rift',
        sourceEffectId: 'VOID_RIFT',
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(s.pendingPrompt?.type).toBe('SELECT_ENEMY_UNIT');
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedSlot: 0,
    });
    expect(s.players[1].deploymentZones[0]).toBeNull();
    expect(s.players[1].voidZone.length).toBe(1);

    // 5. RECOVER_FROM_FALLEN recovers a matching unit from own Fallen Zone to hand
    s.players[0].fallenZone.push({
      instanceId: 'fallen-water-1',
      cardId: 'CT-01',
      owner: 0,
    });
    executeBlockSteps(
      s,
      [{ action: 'RECOVER_FROM_FALLEN', count: 1, affinityIndices: [0], unitOnly: true }],
      {
        controller: 0,
        sourceCardName: 'Tide Recall',
        sourceEffectId: 'TIDE_RECALL',
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(s.pendingPrompt?.type).toBe('SELECT_FALLEN_CARD');
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: ['fallen-water-1'],
    });
    expect(s.players[0].hand.some((c) => c.instanceId === 'fallen-water-1')).toBe(true);
    expect(s.players[0].fallenZone.some((c) => c.instanceId === 'fallen-water-1')).toBe(
      false,
    );
  });
});

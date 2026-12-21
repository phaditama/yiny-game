import { describe, expect, it } from 'vitest';
import {
  EFFECT_DATABASE,
  HIGH_FANTASY_PACK,
  SHARED_CARDS,
  buildUniverseCardIndex,
  withRuntimeCardIndex,
  type CardDefinition,
  type EffectDefinition,
  type UniversePack,
} from '../../data';
import {
  canSwitchStance,
  dispatch,
  generateEffectText,
  getEligibleTrapSlots,
  validateEffectDefinition,
  type GameState,
} from '..';
import { executeBlockSteps } from '../effectInterpreter';
import { initiateDiscardPrompt } from '../effects';
import {
  addCardToHand,
  advanceToTurn2Action,
  advanceToTurn3Action,
  createTestGame,
  placeSetTrap,
  placeUnitOnField,
} from './testUtils';

/**
 * Helper to temporarily register mock backlog cards + effects in an isolated
 * runtime Universe card index & EFFECT_DATABASE for clean end-to-end engine tests.
 */
function withMockCardsAndEffects<T>(
  extraCards: CardDefinition[],
  extraEffects: EffectDefinition[],
  fn: () => T,
): T {
  const mutableEffects = EFFECT_DATABASE as Record<string, EffectDefinition>;
  const addedEffectIds: string[] = [];

  for (const eff of extraEffects) {
    mutableEffects[eff.id] = eff;
    addedEffectIds.push(eff.id);
  }

  const mockPack: UniversePack = {
    ...HIGH_FANTASY_PACK,
    cards: [...HIGH_FANTASY_PACK.cards, ...extraCards],
  };
  const mockIndex = buildUniverseCardIndex(mockPack, SHARED_CARDS);

  try {
    return withRuntimeCardIndex(mockIndex, fn);
  } finally {
    for (const id of addedEffectIds) {
      delete mutableEffects[id];
    }
  }
}

describe('YINY Effect Rules Backlog (ER-01 .. ER-64)', () => {
  it('DESTROY_UNIT supports LOWEST_ATK, ALL board wipe, and VOID destination bypassing On Exit', () => {
    let s = createTestGame();
    // P1 controls Ember Imp (EG-05, On Fallen: 300 burn, 1200 ATK) and Tideguard Pikeman (CT-01, 1800 ATK)
    s = placeUnitOnField(s, 1, 0, 'EG-05', { stance: 'ATTACK', faceUp: true }).state;
    s = placeUnitOnField(s, 1, 1, 'CT-01', { stance: 'ATTACK', faceUp: true }).state;
    s = placeUnitOnField(s, 0, 0, 'CT-02', { stance: 'ATTACK', faceUp: true }).state;

    // 1. LOWEST_ATK with destination: 'VOID' -> exiles Ember Imp (1200 < 1800) straight to Void, bypassing On Exit!
    const hpBefore = s.players[0].hp;
    executeBlockSteps(
      s,
      [
        {
          action: 'DESTROY_UNIT',
          target: 'ENEMY_UNIT',
          targetScope: 'LOWEST_ATK',
          destination: 'VOID',
          filter: 'FACE_UP',
        },
      ],
      {
        controller: 0,
        sourceCardName: 'Void Fissure',
        sourceEffectId: 'TEST_VOID_LOWEST',
        initiateDiscard: initiateDiscardPrompt,
      },
    );

    expect(s.players[1].deploymentZones[0]).toBeNull();
    expect(s.players[1].deploymentZones[1]).not.toBeNull();
    expect(s.players[1].voidZone.some((c) => c.cardId === 'EG-05')).toBe(true);
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'EG-05')).toBe(false);
    expect(s.pendingTriggers.length).toBe(0);
    expect(s.players[0].hp).toBe(hpBefore);

    // 2. ALL board wipe clears remaining units on BOTH sides
    executeBlockSteps(
      s,
      [
        {
          action: 'DESTROY_UNIT',
          target: 'ANY_UNIT',
          targetScope: 'ALL',
          destination: 'DISCARD',
          filter: 'ANY',
        },
      ],
      {
        controller: 0,
        sourceCardName: 'Cataclysm',
        sourceEffectId: 'TEST_ALL_WIPE',
        initiateDiscard: initiateDiscardPrompt,
      },
    );

    expect(s.players[0].deploymentZones.every((u) => u === null)).toBe(true);
    expect(s.players[1].deploymentZones.every((u) => u === null)).toBe(true);
  });

  it('RETURN_TO_HAND returns Evolved Units to owner Evolution Zone and cleans up Relics (ER-07)', () => {
    let s = createTestGame();
    const placedEvo = placeUnitOnField(s, 1, 0, 'CT-E1', {
      stance: 'ATTACK',
      faceUp: true,
    });
    s = placedEvo.state;

    // Equip a Relic to the Evolved Unit
    s.players[1].strategyZones[0] = {
      instance: { instanceId: 'relic-1', cardId: 'CT-12', owner: 1 },
      faceUp: true,
      setTurn: 1,
      equippedToInstanceId: placedEvo.instanceId,
    };

    const evoCountBefore = s.players[1].evolutionZone.length;
    const handCountBefore = s.players[1].hand.length;

    executeBlockSteps(
      s,
      [{ action: 'RETURN_TO_HAND', target: 'ENEMY_UNIT', faceUpOnly: true }],
      {
        controller: 0,
        sourceCardName: 'Evacuation Gale',
        sourceEffectId: 'TEST_BOUNCE_EVO',
        targetSlot: 0,
        initiateDiscard: initiateDiscardPrompt,
      },
    );

    expect(s.players[1].deploymentZones[0]).toBeNull();
    expect(s.players[1].evolutionZone.length).toBe(evoCountBefore + 1);
    expect(s.players[1].hand.length).toBe(handCountBefore);
    // Attached Relic was sent to Discard Zone cleanly
    expect(s.players[1].strategyZones[0]).toBeNull();
    expect(s.players[1].fallenZone.some((c) => c.instanceId === 'relic-1')).toBe(true);
  });

  it('CHANGE_STANCE and FORCE_CONCEAL break Relic tethers and preserve next-turn manual stance change (ER-08, ER-50)', () => {
    let s = createTestGame();
    const u = placeUnitOnField(s, 0, 0, 'CT-01', {
      stance: 'ATTACK',
      faceUp: true,
      enteredTurn: 1,
    });
    s = u.state;

    // Equip Relic to P0's unit
    s.players[0].strategyZones[0] = {
      instance: { instanceId: 'relic-2', cardId: 'CT-12', owner: 0 },
      faceUp: true,
      setTurn: 1,
      equippedToInstanceId: u.instanceId,
    };

    // Advance to Turn 2 (P1's Action Phase)
    s = advanceToTurn2Action(s);

    // P1 uses CHANGE_STANCE (TOGGLE) on P0's unit -> switches to DEFENSE
    executeBlockSteps(
      s,
      [{ action: 'CHANGE_STANCE', target: 'ENEMY_UNIT', toStance: 'TOGGLE' }],
      {
        controller: 1,
        sourceCardName: 'Stance Shift',
        sourceEffectId: 'TEST_CHANGE_STANCE',
        targetSlot: 0,
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(s.players[0].deploymentZones[0]!.stance).toBe('DEFENSE');
    expect(s.players[0].deploymentZones[0]!.stanceChangedThisTurn).toBe(false);

    // P1 then uses FORCE_CONCEAL on P0's face-up unit -> flips face-down, breaks Relic tether
    executeBlockSteps(
      s,
      [{ action: 'FORCE_CONCEAL', target: 'ANY_FACE_UP_UNIT' }],
      {
        controller: 1,
        sourceCardName: 'Eclipse Veil',
        sourceEffectId: 'TEST_FORCE_CONCEAL',
        targetPlayer: 0,
        targetSlot: 0,
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(s.players[0].deploymentZones[0]!.faceUp).toBe(false);
    expect(s.players[0].deploymentZones[0]!.stance).toBe('DEFENSE');
    expect(s.players[0].strategyZones[0]).toBeNull();
    expect(s.players[0].fallenZone.some((c) => c.instanceId === 'relic-2')).toBe(true);

    // Advance to Turn 3 (P0's Action Phase): P0 CAN manually flip it face-up into Attack Stance!
    s = dispatch(s, { type: 'END_TURN', playerId: 1 });
    s = dispatch(s, { type: 'DRAW_CARD', playerId: 0 });
    expect(canSwitchStance(s, 0, 0)).toBe(true);
    s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
    expect(s.players[0].deploymentZones[0]!.faceUp).toBe(true);
    expect(s.players[0].deploymentZones[0]!.stance).toBe('ATTACK');
  });

  it('AURA_LOCK enforces LOCK_DISCARD (blocking revive & exile) and LOCK_ATTACK atkThreshold (ER-34, ER-59)', () => {
    const lockDiscardField: CardDefinition = {
      id: 'TST-FLD-01',
      printIds: ['TST-FLD-01'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Sanctum of Silence',
      deckZone: 'Reserve Zone',
      category: 'Divine Intervention',
      subtype: 'Field',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: 'TEST_LOCK_DISCARD',
      text: '',
      designNotes: '',
    };
    const lockAttackAura: CardDefinition = {
      id: 'TST-AUR-01',
      printIds: ['TST-AUR-01'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Gravity Ward',
      deckZone: 'Reserve Zone',
      category: 'Spell Card',
      subtype: 'Aura',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: 'TEST_LOCK_ATTACK',
      text: '',
      designNotes: '',
    };
    const reviveSpell: CardDefinition = {
      id: 'TST-REV-01',
      printIds: ['TST-REV-01'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Soul Recall',
      deckZone: 'Reserve Zone',
      category: 'Spell Card',
      subtype: 'Instant',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: 'TEST_REVIVE_EFFECT',
      text: '',
      designNotes: '',
    };

    const effects: EffectDefinition[] = [
      {
        id: 'TEST_LOCK_DISCARD',
        name: 'Discard Seal',
        mode: 'BLOCK',
        trigger: 'DIVINE_INTERVENTION',
        hardOncePerTurn: false,
        steps: [{ action: 'AURA_LOCK', mode: 'LOCK_DISCARD' }],
        aiMeta: { role: 'TERRAIN', priority: 80 },
      },
      {
        id: 'TEST_LOCK_ATTACK',
        name: 'Gravity Ward',
        mode: 'BLOCK',
        trigger: 'AURA',
        hardOncePerTurn: false,
        steps: [{ action: 'AURA_LOCK', mode: 'LOCK_ATTACK', atkThreshold: 1500 }],
        aiMeta: { role: 'UTILITY', priority: 75 },
      },
      {
        id: 'TEST_REVIVE_EFFECT',
        name: 'Soul Recall',
        mode: 'BLOCK',
        trigger: 'INSTANT',
        hardOncePerTurn: false,
        steps: [{ action: 'RANK_UP_FROM_DISCARD', targetPlayer: 'SELF', maxLevel: 4 }],
        aiMeta: { role: 'UTILITY', priority: 80 },
      },
    ];

    withMockCardsAndEffects([lockDiscardField, lockAttackAura, reviveSpell], effects, () => {
      let s = createTestGame();
      // Place Sanctum of Silence in Field Zone
      s.divineIntervention = {
        instance: { instanceId: 'fld-lock', cardId: 'TST-FLD-01', owner: 0 },
        controller: 0,
      };
      // Put a unit in P0's Discard Zone & Soul Recall in hand
      s.players[0].fallenZone.push({ instanceId: 'dead-u1', cardId: 'CT-01', owner: 0 });
      const revInHand = addCardToHand(s, 0, 'TST-REV-01');
      s = revInHand.state;

      // LOCK_DISCARD blocks RANK_UP_FROM_DISCARD activation cleanly!
      expect(() =>
        dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: revInHand.instanceId,
        }),
      ).toThrow(/Discard Zone/i);

      // LOCK_DISCARD also blocks EXILE_FROM_DISCARD step execution
      executeBlockSteps(
        s,
        [{ action: 'EXILE_FROM_DISCARD', target: 'OWN_DISCARD', count: 1 }],
        {
          controller: 0,
          sourceCardName: 'Soul Purge',
          sourceEffectId: 'TEST_EXILE_BLOCKED',
          initiateDiscard: initiateDiscardPrompt,
        },
      );
      expect(s.pendingPrompt).toBeNull();
      expect(s.players[0].voidZone.length).toBe(0);

      // Now test LOCK_ATTACK atkThreshold: 1500
      s = advanceToTurn2Action(s);
      s.players[0].strategyZones[0] = {
        instance: { instanceId: 'aur-grav', cardId: 'TST-AUR-01', owner: 0 },
        faceUp: true,
        setTurn: 1,
        equippedToInstanceId: null,
      };
      // P1 has CT-01 (1800 ATK) and EG-05 (1200 ATK)
      s = placeUnitOnField(s, 1, 0, 'CT-01', { stance: 'ATTACK', faceUp: true }).state;
      s = placeUnitOnField(s, 1, 1, 'EG-05', { stance: 'ATTACK', faceUp: true }).state;
      s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

      // 1800 ATK >= 1500 -> blocked!
      expect(() =>
        dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 1,
          attackerSlot: 0,
          targetSlot: null,
        }),
      ).toThrow(/prevents this unit from declaring an attack/i);

      // 1100 ATK (Ember Imp) < 1500 -> allowed!
      const afterLowAtk = dispatch(s, {
        type: 'DECLARE_ATTACK',
        playerId: 1,
        attackerSlot: 1,
        targetSlot: null,
      });
      expect(afterLowAtk.players[0].hp).toBe(4000 - 1100);
    });
  });

  it('RANK_UP_FROM_DISCARD and RANK_UP_FROM_RESERVE (On Exit recruit) deploy directly to Unit Zone (ER-09, ER-33)', () => {
    let s = createTestGame();
    // 1. RANK_UP_FROM_DISCARD
    s.players[0].fallenZone.push({ instanceId: 'rev-target', cardId: 'CT-01', owner: 0 });
    const paused = executeBlockSteps(
      s,
      [{ action: 'RANK_UP_FROM_DISCARD', targetPlayer: 'SELF', maxLevel: 4, stance: 'ATTACK' }],
      {
        controller: 0,
        sourceCardName: 'Revival Rite',
        sourceEffectId: 'TEST_REVIVE',
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(paused).toBe(true);
    expect(s.pendingPrompt?.type).toBe('SELECT_FALLEN_CARD');
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: ['rev-target'],
    });
    expect(s.players[0].deploymentZones[0]?.instance.instanceId).toBe('rev-target');
    expect(s.players[0].fallenZone.some((c) => c.instanceId === 'rev-target')).toBe(false);

    // 2. RANK_UP_FROM_RESERVE (On Exit recruit matching affinity 0 / maxAtk 1500)
    const recruitInDeck = s.players[0].reserveZone.find((c) => c.cardId === 'CT-05');
    expect(recruitInDeck).toBeDefined();
    const pausedRecruit = executeBlockSteps(
      s,
      [{ action: 'RANK_UP_FROM_RESERVE', affinityIndices: [0], maxAtk: 1500, stance: 'DEFENSE' }],
      {
        controller: 0,
        sourceCardName: 'Tide Recruiter',
        sourceEffectId: 'TEST_RECRUIT',
        initiateDiscard: initiateDiscardPrompt,
      },
    );
    expect(pausedRecruit).toBe(true);
    expect(s.pendingPrompt?.type).toBe('SELECT_RESERVE_CARD');
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [recruitInDeck!.instanceId],
    });
    expect(s.players[0].deploymentZones[1]?.instance.instanceId).toBe(
      recruitInDeck!.instanceId,
    );
    expect(s.players[0].deploymentZones[1]?.stance).toBe('DEFENSE');
  });

  it('DISCARD_HAND triggers BLIND_OPPONENT and REVEALED_OPPONENT on Combat Damage and Instant Spells (ER-25, ER-30, ER-31)', () => {
    const blindRaider: CardDefinition = {
      id: 'TST-RAID-01',
      printIds: ['TST-RAID-01'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Shadow Cutpurse',
      deckZone: 'Reserve Zone',
      category: 'Special Unit',
      subtype: 'Ongoing',
      affinityIndex: 2,
      tagIndex: 0,
      level: 4,
      atk: 1400,
      def: 1000,
      effectId: 'TEST_COMBAT_BLIND_DISCARD',
      text: '',
      designNotes: '',
    };
    const effects: EffectDefinition[] = [
      {
        id: 'TEST_COMBAT_BLIND_DISCARD',
        name: 'Cutpurse Strike',
        mode: 'BLOCK',
        trigger: 'ONGOING',
        hardOncePerTurn: true,
        condition: { kind: 'ON_COMBAT_DAMAGE' },
        steps: [{ action: 'DISCARD', count: 1, discardMode: 'OPPONENT_BLIND' }],
        aiMeta: { role: 'DISCARD', priority: 75 },
      },
    ];

    withMockCardsAndEffects([blindRaider], effects, () => {
      let s = createTestGame();
      s = advanceToTurn2Action(s);
      s = placeUnitOnField(s, 1, 0, 'TST-RAID-01', {
        stance: 'ATTACK',
        faceUp: true,
      }).state;
      s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
      s = dispatch(s, {
        type: 'DECLARE_ATTACK',
        playerId: 1,
        attackerSlot: 0,
        targetSlot: null,
      });

      expect(s.players[0].hp).toBe(4000 - 1400);
      expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');
      if (s.pendingPrompt?.type === 'SELECT_DISCARD') {
        expect(s.pendingPrompt.target).toBe('opponent');
        expect(s.pendingPrompt.revealHandBeforePick).toBe(false);
      }

      // Resolve blind discard
      const victimCardId = s.players[0].hand[0].instanceId;
      s = dispatch(s, {
        type: 'RESOLVE_PROMPT',
        playerId: 1,
        selectedInstanceIds: [victimCardId],
      });
      expect(s.players[0].fallenZone.some((c) => c.instanceId === victimCardId)).toBe(
        true,
      );

      // Also test REVEALED_OPPONENT via block step
      const pausedRev = executeBlockSteps(
        s,
        [{ action: 'DISCARD', count: 1, discardMode: 'OPPONENT_REVEALED' }],
        {
          controller: 1,
          sourceCardName: 'Mind Scrutiny',
          sourceEffectId: 'TEST_REVEALED_DISCARD',
          initiateDiscard: initiateDiscardPrompt,
        },
      );
      expect(pausedRev).toBe(true);
      expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');
      if (s.pendingPrompt?.type === 'SELECT_DISCARD') {
        expect(s.pendingPrompt.revealHandBeforePick).toBe(true);
      }
    });
  });

  it('DEAL_EFFECT_DAMAGE scaling (PER_FACE_UP_SPECIAL), REFLECT_ATTACK_DAMAGE Snare, and simultaneous 0 HP Draw (ER-15, ER-44, ER-60)', () => {
    const mirrorCylinder: CardDefinition = {
      id: 'TST-CYL-01',
      printIds: ['TST-CYL-01'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Arcane Cylinder',
      deckZone: 'Reserve Zone',
      category: 'Trap Card',
      subtype: 'Snare',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: 'TEST_REFLECT_CYLINDER',
      text: '',
      designNotes: '',
    };
    const effects: EffectDefinition[] = [
      {
        id: 'TEST_REFLECT_CYLINDER',
        name: 'Arcane Cylinder',
        mode: 'BLOCK',
        trigger: 'SNARE',
        hardOncePerTurn: false,
        steps: [{ action: 'REFLECT_ATTACK_DAMAGE' }],
        aiMeta: { role: 'BURN', priority: 90 },
      },
    ];

    withMockCardsAndEffects([mirrorCylinder], effects, () => {
      // 1. PER_FACE_UP_SPECIAL scaling
      let s = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-05', { faceUp: true }).state; // Special
      s = placeUnitOnField(s, 1, 0, 'CT-E1', { faceUp: true }).state; // Evolved
      s = placeUnitOnField(s, 1, 1, 'CT-01', { faceUp: true }).state; // Normal (ignored)

      executeBlockSteps(
        s,
        [
          {
            action: 'DEAL_EFFECT_DAMAGE',
            target: 'OPPONENT',
            amount: 300,
            scaling: 'PER_FACE_UP_SPECIAL',
          },
        ],
        {
          controller: 0,
          sourceCardName: 'Arcane Surge',
          sourceEffectId: 'TEST_SPECIAL_BURN',
          initiateDiscard: initiateDiscardPrompt,
        },
      );
      expect(s.players[1].hp).toBe(4000 - 600); // 2 face-up Special/Evolved units * 300

      // 2. REFLECT_ATTACK_DAMAGE Snare (ER-44)
      let s2 = createTestGame();
      s2 = placeSetTrap(s2, 0, 0, 'TST-CYL-01', 1).state;
      s2 = advanceToTurn2Action(s2);
      s2 = placeUnitOnField(s2, 1, 0, 'CT-01', { stance: 'ATTACK', faceUp: true }).state; // 1800 ATK
      s2 = dispatch(s2, { type: 'ENTER_COMBAT', playerId: 1 });
      s2 = dispatch(s2, {
        type: 'DECLARE_ATTACK',
        playerId: 1,
        attackerSlot: 0,
        targetSlot: null,
      });
      expect(s2.pendingPrompt?.type).toBe('CLASH_RESPONSE');
      s2 = dispatch(s2, { type: 'ACTIVATE_TRAP', playerId: 0, strategySlot: 0 });
      expect(s2.players[0].hp).toBe(4000); // Attack negated!
      expect(s2.players[1].hp).toBe(4000 - 1800); // Reflected 1800 Effect Damage!

      // 3. ER-60: Destroy target + deal target ATK to BOTH -> simultaneous 0 HP resolves as DRAW
      let s3 = createTestGame();
      s3.players[0].hp = 1500;
      s3.players[1].hp = 1500;
      s3 = placeUnitOnField(s3, 1, 0, 'CT-01', { stance: 'ATTACK', faceUp: true }).state; // 1800 ATK
      executeBlockSteps(
        s3,
        [
          {
            action: 'DESTROY_UNIT',
            target: 'ENEMY_UNIT',
            targetScope: 'SINGLE',
            dealTargetAtkToBoth: true,
          },
        ],
        {
          controller: 0,
          sourceCardName: 'Ring of Ruin',
          sourceEffectId: 'TEST_RING_OF_RUIN',
          targetSlot: 0,
          initiateDiscard: initiateDiscardPrompt,
        },
      );
      expect(s3.players[0].hp).toBe(0);
      expect(s3.players[1].hp).toBe(0);
      expect(s3.winner).toBe('DRAW');
      expect(s3.winReason).toBe('HP_ZERO');
    });
  });

  it('TAKE_CONTROL enforces open Unit Zone slot and EOT return; DISABLE_STRATEGY_TYPE suppresses Trap prompts (ER-22, ER-37)', () => {
    const trapSilencer: CardDefinition = {
      id: 'TST-SIL-01',
      printIds: ['TST-SIL-01'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Nullwave Sentinel',
      deckZone: 'Reserve Zone',
      category: 'Special Unit',
      subtype: 'Ongoing',
      affinityIndex: 2,
      tagIndex: 0,
      level: 6,
      atk: 2400,
      def: 1500,
      effectId: 'TEST_DISABLE_TRAPS',
      text: '',
      designNotes: '',
    };
    const stealSpell: CardDefinition = {
      id: 'TST-STL-01',
      printIds: ['TST-STL-01'],
      scope: 'UNIVERSE',
      universeId: 'high-fantasy',
      name: 'Heart Snatch',
      deckZone: 'Reserve Zone',
      category: 'Spell Card',
      subtype: 'Instant',
      affinityIndex: null,
      tagIndex: null,
      level: null,
      atk: null,
      def: null,
      effectId: 'TEST_TAKE_CONTROL',
      text: '',
      designNotes: '',
    };
    const effects: EffectDefinition[] = [
      {
        id: 'TEST_DISABLE_TRAPS',
        name: 'Nullwave',
        mode: 'BLOCK',
        trigger: 'ONGOING',
        hardOncePerTurn: false,
        steps: [
          { action: 'DISABLE_STRATEGY_TYPE', strategyType: 'TRAP', scope: 'BOTH' },
        ],
        aiMeta: { role: 'NEGATE', priority: 90 },
      },
      {
        id: 'TEST_TAKE_CONTROL',
        name: 'Heart Snatch',
        mode: 'BLOCK',
        trigger: 'INSTANT',
        hardOncePerTurn: false,
        steps: [
          {
            action: 'TAKE_CONTROL',
            duration: 'UNTIL_END_OF_TURN',
            faceUpOnly: true,
          },
        ],
        aiMeta: { role: 'REMOVAL', priority: 88 },
      },
    ];

    withMockCardsAndEffects([trapSilencer, stealSpell], effects, () => {
      // 1. TAKE_CONTROL rejects when controller's 3 Unit Zones are full
      let s: GameState = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-01').state;
      s = placeUnitOnField(s, 0, 1, 'CT-02').state;
      s = placeUnitOnField(s, 0, 2, 'CT-03').state;
      s = placeUnitOnField(s, 1, 0, 'EG-01', { faceUp: true }).state;
      const stlHand = addCardToHand(s, 0, 'TST-STL-01');
      s = stlHand.state;

      expect(() =>
        dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: stlHand.instanceId,
          targetSlot: 0,
        }),
      ).toThrow(/open Unit Zone/i);

      // Free slot 2 -> TAKE_CONTROL succeeds and returns unit at End Phase!
      s.players[0].deploymentZones[2] = null;
      s = dispatch(s, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: stlHand.instanceId,
        targetSlot: 0,
      });
      expect(s.players[0].deploymentZones[2]?.instance.cardId).toBe('EG-01');
      expect(s.players[1].deploymentZones[0]).toBeNull();

      s = dispatch(s, { type: 'END_TURN', playerId: 0 });
      expect(s.players[0].deploymentZones[2]).toBeNull();
      expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('EG-01');

      // 2. DISABLE_STRATEGY_TYPE (TRAP) suppresses Trap Clash prompts completely
      let s2 = createTestGame();
      s2 = placeSetTrap(s2, 1, 0, 'CT-14', 1).state; // Live Quagmire Pit
      s2 = advanceToTurn3Action(s2);
      s2 = placeUnitOnField(s2, 0, 0, 'TST-SIL-01', {
        stance: 'ATTACK',
        faceUp: true,
      }).state;
      s2 = dispatch(s2, { type: 'ENTER_COMBAT', playerId: 0 });
      s2 = dispatch(s2, {
        type: 'DECLARE_ATTACK',
        playerId: 0,
        attackerSlot: 0,
        targetSlot: null,
      });

      // No Trap prompt opened; attack went straight through!
      expect(s2.pendingPrompt).toBeNull();
      expect(getEligibleTrapSlots(s2, 1)).toEqual([]);
      expect(s2.players[1].hp).toBe(4000 - 2400);
    });
  });

  it('effectValidator and generateEffectText enforce backlog limits and locked universal labels', () => {
    const badMill: EffectDefinition = {
      id: 'BAD_MILL',
      name: 'Too Much Mill',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'MILL_RESERVE', target: 'OPPONENT', count: 5 }],
      aiMeta: { role: 'UTILITY', priority: 60 },
    };
    expect(
      validateEffectDefinition(badMill).errors.some(
        (e) => e.code === 'INVALID_MILL_COUNT',
      ),
    ).toBe(true);

    const modalEff: EffectDefinition = {
      id: 'GOOD_MODAL',
      name: 'Twin Tactics',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [
        {
          action: 'MODAL_CHOICE',
          options: [
            {
              label: 'Conceal Enemy',
              step: { action: 'FORCE_CONCEAL', target: 'ENEMY_UNIT' },
            },
            {
              label: 'Mill 2',
              step: { action: 'MILL_RESERVE', target: 'OPPONENT', count: 2 },
            },
          ],
        },
      ],
      aiMeta: { role: 'UTILITY', priority: 75 },
    };
    expect(validateEffectDefinition(modalEff).errors).toEqual([]);
    const modalText = generateEffectText(modalEff);
    expect(modalText).toContain('Conceal Enemy');
    expect(modalText).toContain('Reserve Zone');
    expect(modalText).toContain('Discard Zone');
  });
});

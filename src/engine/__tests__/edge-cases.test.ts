import { describe, expect, it } from 'vitest';
import { dispatch } from '..';
import {
  addCardToHand,
  advanceToTurn2Action,
  createTestGame,
  placeSetTrap,
  placeUnitOnField,
} from './testUtils';

describe('Additional Rules Edge Cases', () => {
  it('Tidebreaker Colossus triggers 400 Effect Damage when destroying an attacker as a face-up defender', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-E1', { stance: 'ATTACK' }).state; // Water 2700 ATK
    s = placeUnitOnField(s, 1, 0, 'EG-02', { stance: 'ATTACK' }).state; // Wind 1800 ATK (Neutral vs Water)
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    // Combat recoil = 2700 - 1800 = 900; Tidebreaker Colossus Ongoing = 400 => 1300 total
    expect(s.players[1].deploymentZones[0]).toBeNull();
    expect(s.players[1].hp).toBe(4000 - 900 - 400);
  });

  it('causes Deck-Out loss in Step 4 BEFORE Damage Calculation if Sunken Oracle On Reveal draws from an empty Reserve Zone', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-05', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state;
    s = placeUnitOnField(s, 1, 0, 'CT-02', { stance: 'ATTACK' }).state;
    s.players[0].reserveZone = [];

    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(s.winner).toBe(1);
    expect(s.winReason).toBe('DECK_OUT');
    // Deck-Out occurred in Step 4 BEFORE Step 5 Combat Damage was dealt!
    expect(s.players[0].hp).toBe(4000);
    expect(s.pendingPrompt).toBeNull();
  });

  it('resolves Step 4 On Reveal before lethal Step 5 Combat Damage ends the match', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-05', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state; // Water 1500 DEF
    s = placeUnitOnField(s, 1, 0, 'CT-02', { stance: 'ATTACK' }).state; // Earth 1900 + 300 Break = 2200 -> 700 Piercing
    s.players[0].hp = 500;

    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    // Step 4 On Reveal pauses BEFORE Step 5 lethal damage!
    expect(s.winner).toBeNull();
    expect(s.players[0].hp).toBe(500);
    expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');

    // Resolving Step 4 discard proceeds to Step 5 lethal Combat Damage and ends immediately
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [s.players[0].hand[0].instanceId],
    });

    expect(s.players[0].hp).toBe(0);
    expect(s.winner).toBe(1);
    expect(s.winReason).toBe('HP_ZERO');
    expect(s.pendingPrompt).toBeNull();
    expect(s.combat).toBeNull();
  });

  it('On Fallen triggers when sacrificed from field for Promotion, NOT when discarded from hand', () => {
    let s = createTestGame();
    // Put Ember Imp in hand and force End Phase discard -> should NOT deal 400 damage
    for (let i = 0; i < 3; i += 1) {
      s = addCardToHand(s, 0, 'CT-04').state;
    }
    const impHand = addCardToHand(s, 0, 'EG-05');
    s = impHand.state;
    expect(s.players[0].hand.length).toBe(8);

    s = dispatch(s, { type: 'END_TURN', playerId: 0 });
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [impHand.instanceId, s.players[0].hand[0].instanceId],
    });
    expect(s.players[1].hp).toBe(4000); // Discarded from hand -> no On Fallen!

    // Now place Ember Imp on Player 1's field and sacrifice it to Promote Stormcrest Warlord (Lv 6)
    s = dispatch(s, { type: 'DRAW_CARD', playerId: 1 });
    s = placeUnitOnField(s, 1, 0, 'EG-05').state;
    const warlord = addCardToHand(s, 1, 'EG-08');
    s = warlord.state;

    s = dispatch(s, {
      type: 'PROMOTE_UNIT',
      playerId: 1,
      handInstanceId: warlord.instanceId,
      sacrificeSlots: [0],
      targetSlot: 0,
    });
    expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('EG-08');
    expect(s.players[0].hp).toBe(3600); // Sacrificed from field -> On Fallen triggered!
  });

  it('Aegis Rebuttal canceling Rite of Convergence preserves Evolution materials and Evolution Zone', () => {
    let s = createTestGame();
    const m1 = addCardToHand(s, 0, 'CT-01');
    s = m1.state;
    const m2 = addCardToHand(s, 0, 'CT-02');
    s = m2.state;
    const rite = addCardToHand(s, 0, 'SH-01');
    s = rite.state;
    s = placeSetTrap(s, 1, 0, 'SH-02', 0).state;

    const evoId = s.players[0].evolutionZone[0].instanceId;
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: rite.instanceId,
      evolutionInstanceId: evoId,
      materialInstanceIds: [m1.instanceId, m2.instanceId],
      targetDeploymentSlot: 0,
    });

    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[0].evolutionZone.length).toBe(1);
    expect(s.players[0].hand.some((c) => c.instanceId === m1.instanceId)).toBe(
      true,
    );
    expect(s.players[0].hand.some((c) => c.instanceId === m2.instanceId)).toBe(
      true,
    );
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'SH-01')).toBe(true);
  });

  it('Aegis Rebuttal canceling a Divine Intervention preserves the currently active Field', () => {
    let s = createTestGame();
    const bastion = addCardToHand(s, 0, 'CT-13');
    s = bastion.state;
    s = dispatch(s, {
      type: 'ACTIVATE_DIVINE_INTERVENTION',
      playerId: 0,
      handInstanceId: bastion.instanceId,
    });
    expect(s.divineIntervention?.instance.cardId).toBe('CT-13');

    s = placeSetTrap(s, 0, 0, 'SH-02', 0).state;
    s = advanceToTurn2Action(s);
    const ridge = addCardToHand(s, 1, 'EG-13');
    s = ridge.state;

    s = dispatch(s, {
      type: 'ACTIVATE_DIVINE_INTERVENTION',
      playerId: 1,
      handInstanceId: ridge.instanceId,
    });
    expect(s.pendingPrompt?.playerId).toBe(0);

    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 0, strategySlot: 0 });
    expect(s.divineIntervention?.instance.cardId).toBe('CT-13');
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'EG-13')).toBe(true);
  });

  it('Gale-Forged Halberd +500 ATK buff pushes a 1400 ATK attacker into Blazing Ambush >= 1800 threshold', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'EG-E1', { stance: 'ATTACK' }).state;
    s = placeSetTrap(s, 0, 0, 'EG-14', 0).state; // Blazing Ambush

    s = advanceToTurn2Action(s);
    // Player 1 equips Gale-Forged Halberd (+500 ATK) to Silverfin Archer (1400 -> 1900 ATK): Blazing Ambush triggers!
    s = placeUnitOnField(s, 1, 1, 'CT-04', { stance: 'ATTACK' }).state; // 1400 ATK
    const halberd = addCardToHand(s, 1, 'EG-12');
    s = halberd.state;
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 1,
      handInstanceId: halberd.instanceId,
      strategySlot: 0,
      targetPlayer: 1,
      targetSlot: 1,
    });
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 1,
      targetSlot: 0,
    });
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 0,
      eligibleStrategySlots: [0],
    });
  });
});

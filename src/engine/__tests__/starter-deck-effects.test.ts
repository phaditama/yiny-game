import { describe, expect, it } from 'vitest';
import { EngineError, dispatch, getEffectiveStats } from '..';
import {
  addCardToHand,
  advanceToTurn2Action,
  advanceToTurn3Action,
  createTestGame,
  placeSetTrap,
  placeUnitOnField,
} from './testUtils';

describe('All Starter Deck Card Effects (Citadel & Tide + Ember & Gale)', () => {
  it('Sunken Oracle (CT-05): manual flip triggers On Reveal draw/discard and enforces Hard OPT', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-05', {
      stance: 'DEFENSE',
      faceUp: false,
      enteredTurn: 0,
    }).state;
    s = placeUnitOnField(s, 0, 1, 'CT-05', {
      stance: 'DEFENSE',
      faceUp: false,
      enteredTurn: 0,
    }).state;

    const handBefore = s.players[0].hand.length;
    s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.players[0].deploymentZones[0]?.stance).toBe('ATTACK');
    expect(s.players[0].hand.length).toBe(handBefore + 1);
    expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');

    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [s.players[0].hand[0].instanceId],
    });
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[0].hand.length).toBe(handBefore);

    // Flipping a 2nd Sunken Oracle on the SAME turn does NOT trigger On Reveal (Hard OPT!)
    s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 1 });
    expect(s.players[0].deploymentZones[1]?.faceUp).toBe(true);
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[0].hand.length).toBe(handBefore);
  });

  it('Stonecall Shaman (CT-06): On Deploy switches target enemy unit to Defense Stance', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 1, 0, 'EG-01', { stance: 'ATTACK' }).state;
    const shaman = addCardToHand(s, 0, 'CT-06');
    s = shaman.state;

    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: shaman.instanceId,
      slot: 0,
    });
    expect(s.pendingPrompt).toEqual({
      type: 'SELECT_ENEMY_UNIT',
      playerId: 0,
      eligibleSlots: [0],
      reason: 'STONECALL_SHAMAN_DEPLOY',
    });

    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedSlot: 0,
    });
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[1].deploymentZones[0]?.stance).toBe('DEFENSE');
  });

  it('Riptide Stalker (CT-07): On Fallen searches 1 Lv<=4 Water unit from Reserve Zone to hand', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-07', { stance: 'ATTACK' }).state; // 1200 ATK
    s = placeUnitOnField(s, 1, 0, 'EG-02', { stance: 'ATTACK' }).state; // 1800 ATK
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(s.pendingPrompt?.type).toBe('SELECT_RESERVE_CARD');
    if (s.pendingPrompt?.type === 'SELECT_RESERVE_CARD') {
      // Must NOT include Lv 7 Leviathan's Chosen (CT-09) or Earth units
      for (const id of s.pendingPrompt.eligibleInstanceIds) {
        const inst = s.players[0].reserveZone.find((c) => c.instanceId === id)!;
        expect(['CT-01', 'CT-04', 'CT-05', 'CT-07']).toContain(inst.cardId);
      }
      const chosenId = s.pendingPrompt.eligibleInstanceIds[0];
      const handBefore = s.players[0].hand.length;
      s = dispatch(s, {
        type: 'RESOLVE_PROMPT',
        playerId: 0,
        selectedInstanceIds: [chosenId],
      });
      expect(s.pendingPrompt).toBeNull();
      expect(s.players[0].hand.length).toBe(handBefore + 1);
      expect(s.players[0].hand.some((c) => c.instanceId === chosenId)).toBe(true);
    }
  });

  it('Bastion Ironclad (CT-08): Ongoing grants +300 DEF to all friendly Earth Defense units dynamically', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-08', { stance: 'DEFENSE' }).state; // Earth 2000 DEF -> 2300
    s = placeUnitOnField(s, 0, 1, 'CT-03', { stance: 'DEFENSE' }).state; // Earth 2000 DEF -> 2300
    s = placeUnitOnField(s, 0, 2, 'CT-02', { stance: 'ATTACK' }).state; // Earth Attack -> 1100 (no buff)
    s = placeUnitOnField(s, 1, 0, 'CT-03', { stance: 'DEFENSE' }).state; // Enemy Earth -> 2000 (no buff)

    expect(getEffectiveStats(s, 0, 0)?.def).toBe(2300);
    expect(getEffectiveStats(s, 0, 1)?.def).toBe(2300);
    expect(getEffectiveStats(s, 0, 2)?.def).toBe(1100);
    expect(getEffectiveStats(s, 1, 0)?.def).toBe(2000);
  });

  it('Rite of Convergence (SH-01) + Tidebreaker Colossus (CT-E1): uncapped Evolution and 400 Effect Damage on combat kill (HOPT)', () => {
    let s = createTestGame();
    // Use Standard Deployment first to verify Evolution is UNCAPPED!
    const matField = addCardToHand(s, 0, 'CT-01'); // Tideguard Pikeman
    s = matField.state;
    const matHand = addCardToHand(s, 0, 'CT-02'); // Craghorn Berserker
    s = matHand.state;
    const rite = addCardToHand(s, 0, 'SH-01');
    s = rite.state;

    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: matField.instanceId,
      slot: 0,
    });
    expect(s.standardDeploymentUsedThisTurn).toBe(true);

    const evoId = s.players[0].evolutionZone[0].instanceId; // CT-E1 Tidebreaker Colossus
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: rite.instanceId,
      evolutionInstanceId: evoId,
      materialInstanceIds: [matField.instanceId, matHand.instanceId],
      targetDeploymentSlot: 0, // Re-uses vacated slot 0!
    });

    expect(s.players[0].deploymentZones[0]?.instance.cardId).toBe('CT-E1');
    expect(s.players[0].evolutionZone.length).toBe(0);
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-01')).toBe(true);
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-02')).toBe(true);

    // Next turn, Tidebreaker Colossus (Water 2700 ATK) destroys Wind Galewing Skirmisher (1800 ATK)
    // Combat Damage = 900 + Ongoing Effect Damage = 400 => total 1300 damage!
    s = placeUnitOnField(s, 1, 0, 'EG-02', { stance: 'ATTACK' }).state;
    s = advanceToTurn3Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(s.players[1].hp).toBe(4000 - 900 - 400);
  });

  it('Tidal Surge (CT-11) & Runed Tower Shield (CT-12) & Scorching Volley (EG-11) interact dynamically', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 1, 0, 'EG-01', { stance: 'ATTACK' }).state; // DEF 1200

    // Equip Runed Tower Shield (+200 ATK / +500 DEF) onto EG-01 -> DEF becomes 1700 (> 1600!)
    s = advanceToTurn2Action(s);
    const shield = addCardToHand(s, 1, 'CT-12');
    s = shield.state;
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 1,
      handInstanceId: shield.instanceId,
      strategySlot: 0,
      targetPlayer: 1,
      targetSlot: 0,
    });
    expect(getEffectiveStats(s, 1, 0)?.atk).toBe(2050);
    expect(getEffectiveStats(s, 1, 0)?.def).toBe(1700);

    // Turn 3: Player 0 CANNOT target EG-01 with Tidal Surge while DEF is 1700
    s = dispatch(s, { type: 'END_TURN', playerId: 1 });
    s = dispatch(s, { type: 'DRAW_CARD', playerId: 0 });
    const surge = addCardToHand(s, 0, 'CT-11');
    s = surge.state;
    expect(() =>
      dispatch(s, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: surge.instanceId,
        targetSlot: 0,
      }),
    ).toThrowError(EngineError);

    // Player 0 casts Scorching Volley -> deals 500 Effect Damage AND destroys Runed Tower Shield!
    const volley = addCardToHand(s, 0, 'EG-11');
    s = volley.state;
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: volley.instanceId,
      targetStrategyOwner: 1,
      targetStrategySlot: 0,
    });
    expect(s.players[1].hp).toBe(3500);
    expect(s.players[1].strategyZones[0]).toBeNull();
    expect(getEffectiveStats(s, 1, 0)?.def).toBe(1200);

    // Now Tidal Surge CAN destroy EG-01!
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: surge.instanceId,
      targetSlot: 0,
    });
    expect(s.players[1].deploymentZones[0]).toBeNull();
  });

  it('Sunken Bastion (CT-13) & Scorched Ridge (EG-13): global Divine Intervention buffs & replacement', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-01').state; // Water 1800/1400
    s = placeUnitOnField(s, 1, 0, 'EG-01').state; // Fire 1850/1200

    const bastion = addCardToHand(s, 0, 'CT-13');
    s = bastion.state;
    s = dispatch(s, {
      type: 'ACTIVATE_DIVINE_INTERVENTION',
      playerId: 0,
      handInstanceId: bastion.instanceId,
    });
    expect(s.divineIntervention?.instance.cardId).toBe('CT-13');
    expect(getEffectiveStats(s, 0, 0)?.atk).toBe(2000);
    expect(getEffectiveStats(s, 0, 0)?.def).toBe(1600);
    expect(getEffectiveStats(s, 1, 0)?.atk).toBe(1850);

    // Turn 2: Player 1 activates Scorched Ridge -> replaces Sunken Bastion!
    s = advanceToTurn2Action(s);
    const ridge = addCardToHand(s, 1, 'EG-13');
    s = ridge.state;
    s = dispatch(s, {
      type: 'ACTIVATE_DIVINE_INTERVENTION',
      playerId: 1,
      handInstanceId: ridge.instanceId,
    });
    expect(s.divineIntervention?.instance.cardId).toBe('EG-13');
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-13')).toBe(true);
    expect(getEffectiveStats(s, 0, 0)?.atk).toBe(1800);
    expect(getEffectiveStats(s, 1, 0)?.atk).toBe(2150);
    expect(getEffectiveStats(s, 1, 0)?.def).toBe(1100);
  });

  it('Ember Imp (EG-05): On Fallen deals 400 Effect Damage and enforces Hard OPT', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 1, 0, 'EG-05', { stance: 'ATTACK' }).state;
    s = placeUnitOnField(s, 1, 1, 'EG-05', { stance: 'ATTACK' }).state;
    s = placeUnitOnField(s, 0, 0, 'CT-01', { stance: 'ATTACK' }).state;
    s = placeUnitOnField(s, 0, 1, 'CT-02', { stance: 'ATTACK' }).state;

    s = advanceToTurn3Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });

    // Destroy 1st Ember Imp -> Player 0 takes 400 Effect Damage
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(s.players[0].hp).toBe(3600);

    // Destroy 2nd Ember Imp on same turn -> Hard OPT blocks 2nd trigger!
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 1,
      targetSlot: 1,
    });
    expect(s.players[0].hp).toBe(3600);
  });

  it('Tempest Herald (EG-06): On Deploy bounces 1 opponent set Strategy card to hand', () => {
    let s = createTestGame();
    s = placeSetTrap(s, 0, 1, 'CT-14', 0).state;
    s = advanceToTurn2Action(s);

    const herald = addCardToHand(s, 1, 'EG-06');
    s = herald.state;
    const p0HandBefore = s.players[0].hand.length;

    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 1,
      handInstanceId: herald.instanceId,
      slot: 0,
    });
    expect(s.pendingPrompt).toEqual({
      type: 'SELECT_ENEMY_SET_STRATEGY',
      playerId: 1,
      eligibleSlots: [1],
      reason: 'TEMPEST_HERALD_DEPLOY',
    });

    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 1,
      selectedSlot: 1,
    });
    expect(s.players[0].strategyZones[1]).toBeNull();
    expect(s.players[0].hand.length).toBe(p0HandBefore + 1);
    expect(s.players[0].hand.some((c) => c.cardId === 'CT-14')).toBe(true);
  });

  it('Pyre Tactician (EG-07): Active +300 ATK to another Fire/Wind ally until End Phase (HOPT)', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 1, 0, 'EG-07').state; // Pyre Tactician (Fire 1500)
    s = placeUnitOnField(s, 1, 1, 'EG-02').state; // Galewing Skirmisher (Wind 1800)
    s = placeUnitOnField(s, 1, 2, 'CT-01').state; // Water ally (invalid target)
    s = advanceToTurn2Action(s);

    // Cannot target self
    expect(() =>
      dispatch(s, {
        type: 'ACTIVATE_UNIT_EFFECT',
        playerId: 1,
        slot: 0,
        targetPlayer: 1,
        targetSlot: 0,
      }),
    ).toThrowError(EngineError);

    // Cannot target Water ally
    expect(() =>
      dispatch(s, {
        type: 'ACTIVATE_UNIT_EFFECT',
        playerId: 1,
        slot: 0,
        targetPlayer: 1,
        targetSlot: 2,
      }),
    ).toThrowError(EngineError);

    // Buff Wind ally (+300 ATK -> 2100)
    s = dispatch(s, {
      type: 'ACTIVATE_UNIT_EFFECT',
      playerId: 1,
      slot: 0,
      targetPlayer: 1,
      targetSlot: 1,
    });
    expect(getEffectiveStats(s, 1, 1)?.atk).toBe(2100);

    // Cannot activate twice in same turn (HOPT)
    expect(() =>
      dispatch(s, {
        type: 'ACTIVATE_UNIT_EFFECT',
        playerId: 1,
        slot: 0,
        targetPlayer: 1,
        targetSlot: 1,
      }),
    ).toThrowError(EngineError);

    // Expires at End Phase
    s = dispatch(s, { type: 'END_TURN', playerId: 1 });
    expect(getEffectiveStats(s, 1, 1)?.atk).toBe(1800);
  });

  it('Stormcrest Warlord (EG-08): Ongoing deals Piercing damage even without elemental advantage', () => {
    // Stormcrest Warlord (Wind, 2400 ATK) vs Silverfin Archer (Water, 1200 DEF) in Defense
    // Wind vs Water is NEUTRAL (no Break!), yet Stormcrest Warlord deals 1200 Piercing damage!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-04', { stance: 'DEFENSE' }).state;
    s = placeUnitOnField(s, 1, 0, 'EG-08', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[0].hp).toBe(2800); // 4000 - (2400 - 1200)
  });

  it('Gale-Forged Halberd (EG-12) & Inferno Gryphon Knight (EG-E1): equip modifiers & -400 ATK debuff', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-09', { stance: 'ATTACK' }).state; // Water 2800/2400
    s = advanceToTurn2Action(s);

    const mat1 = addCardToHand(s, 1, 'EG-01');
    s = mat1.state;
    const mat2 = addCardToHand(s, 1, 'EG-02');
    s = mat2.state;
    const rite = addCardToHand(s, 1, 'SH-01');
    s = rite.state;
    const halberd = addCardToHand(s, 1, 'EG-12');
    s = halberd.state;

    // Evolve Inferno Gryphon Knight (EG-E1, Fire 2800/2000)
    const evoId = s.players[1].evolutionZone[0].instanceId;
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 1,
      handInstanceId: rite.instanceId,
      evolutionInstanceId: evoId,
      materialInstanceIds: [mat1.instanceId, mat2.instanceId],
      targetDeploymentSlot: 0,
    });
    expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('EG-E1');

    // Equip Gale-Forged Halberd (+500 ATK / -200 DEF -> 3300/1800)
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 1,
      handInstanceId: halberd.instanceId,
      strategySlot: 0,
      targetPlayer: 1,
      targetSlot: 0,
    });
    expect(getEffectiveStats(s, 1, 0)?.atk).toBe(3300);
    expect(getEffectiveStats(s, 1, 0)?.def).toBe(1800);

    // Activate Inferno Gryphon Knight (-400 ATK to enemy Leviathan's Chosen -> 2400 ATK)
    s = dispatch(s, {
      type: 'ACTIVATE_UNIT_EFFECT',
      playerId: 1,
      slot: 0,
      targetPlayer: 0,
      targetSlot: 0,
    });
    expect(getEffectiveStats(s, 0, 0)?.atk).toBe(2400);

    // Debuff expires at End Phase
    s = dispatch(s, { type: 'END_TURN', playerId: 1 });
    expect(getEffectiveStats(s, 0, 0)?.atk).toBe(2800);
  });
});

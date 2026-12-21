import { describe, expect, it } from 'vitest';
import { dispatch, evaluateElementalCombat, previewCombat } from '..';
import {
  advanceToTurn2Action,
  advanceToTurn3Action,
  createTestGame,
  placeUnitOnField,
} from './testUtils';

describe('Initiative-Based Break & Fortify & 6-Step Combat Sequence', () => {
  it('follows the elemental cycle 0 > 1 > 2 > 3 > 0 (Water > Fire > Wind > Earth > Water)', () => {
    expect(evaluateElementalCombat(0, 1, 'ATTACK').outcome).toBe('BREAK');
    expect(evaluateElementalCombat(1, 2, 'DEFENSE').outcome).toBe('BREAK');
    expect(evaluateElementalCombat(2, 3, 'DEFENSE').outcome).toBe('BREAK');
    expect(evaluateElementalCombat(3, 0, 'ATTACK').outcome).toBe('BREAK');

    // Fortify when defender has advantage AND is in Defense Stance
    expect(evaluateElementalCombat(0, 3, 'DEFENSE')).toEqual({
      outcome: 'FORTIFY',
      attackerAtkBonus: 0,
      defenderDefBonus: 500,
      grantsPiercing: false,
    });

    // Open Flank when defender has advantage AND is in Attack Stance (NO bonus!)
    expect(evaluateElementalCombat(0, 3, 'ATTACK')).toEqual({
      outcome: 'OPEN_FLANK',
      attackerAtkBonus: 0,
      defenderDefBonus: 0,
      grantsPiercing: false,
    });

    // Opposite / same affinities are Neutral
    expect(evaluateElementalCombat(0, 2, 'DEFENSE').outcome).toBe('NEUTRAL');
    expect(evaluateElementalCombat(1, 3, 'ATTACK').outcome).toBe('NEUTRAL');
    expect(evaluateElementalCombat(0, 0, 'DEFENSE').outcome).toBe('NEUTRAL');
  });

  it('applies Break (+300 ATK + Piercing) when attacking with elemental advantage into Defense Stance', () => {
    // Player 0: Tideguard Pikeman (Water, 1800 ATK) vs Player 1: Ashen Shieldbearer (Fire, 1900 DEF) in Defense
    // Water > Fire => Break: 1800 + 300 = 2100 ATK + Piercing vs 1900 DEF => 200 Piercing Combat Damage!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-01', { stance: 'ATTACK' }).state;
    s = placeUnitOnField(s, 1, 0, 'EG-03', { stance: 'DEFENSE' }).state;
    s = advanceToTurn3Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });

    const preview = previewCombat(s, 0, 0, 1, 0);
    expect(preview.outcome).toBe('BREAK');
    expect(preview.attackerEffectiveAtk).toBe(2100);
    expect(preview.hasPiercing).toBe(true);
    expect(preview.defenderDefeated).toBe(true);
    expect(preview.defenderDamage).toBe(200);

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(s.players[1].deploymentZones[0]).toBeNull();
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'EG-03')).toBe(true);
    expect(s.players[1].hp).toBe(3800);
    expect(s.players[0].hp).toBe(4000);
  });

  it('applies Fortify (+500 DEF) when defending in Defense Stance with elemental advantage', () => {
    // Player 0: Mossback Tortoisekin (Earth, 2000 DEF) in Defense
    // Player 1: Tideguard Pikeman (Water, 1800 ATK) attacks it
    // Earth > Water in Defense => Fortify: 2000 + 500 = 2500 DEF vs 1800 ATK
    // Attacker takes 700 recoil Combat Damage; neither unit is destroyed!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-03', { stance: 'DEFENSE' }).state;
    s = placeUnitOnField(s, 1, 0, 'CT-01', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(s.players[0].deploymentZones[0]?.instance.cardId).toBe('CT-03');
    expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('CT-01');
    expect(s.players[1].hp).toBe(3300); // 4000 - (2500 - 1800)
    expect(s.players[0].hp).toBe(4000);
  });

  it('applies Open Flank (NO defender elemental bonus) when defending in Attack Stance', () => {
    // Player 0: Leviathan's Chosen (Water, 2800 ATK) in ATTACK Stance
    // Player 1: Solflare Seraph (Fire, 2900 ATK) attacks it
    // Even though Water > Fire, Leviathan's Chosen is in Attack Stance => Open Flank (0 bonus)!
    // Solflare Seraph (2900) defeats Leviathan's Chosen (2800) and deals 100 Combat Damage!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-09', { stance: 'ATTACK' }).state;
    s = placeUnitOnField(s, 1, 0, 'EG-09', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    const preview = previewCombat(s, 1, 0, 0, 0);
    expect(preview.outcome).toBe('OPEN_FLANK');
    expect(preview.attackerEffectiveAtk).toBe(2900);
    expect(preview.defenderEffectiveStat).toBe(2800);
    expect(preview.defenderDefeated).toBe(true);
    expect(preview.defenderDamage).toBe(100);

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('EG-09');
    expect(s.players[0].hp).toBe(3900);
    expect(s.players[1].hp).toBe(4000);
  });

  it('executes exact 6-step Concealed Special Unit order: Step 3 flip -> Step 4 On Reveal BEFORE Damage -> Step 5 Break/Damage -> Step 6 Fallen', () => {
    // Player 0 has Concealed Sunken Oracle (Water, 800 ATK / 1500 DEF, On Reveal: Draw 1, discard 1)
    // Player 1 attacks with Craghorn Berserker (Earth, 1900 ATK)
    // Step 3: Sunken Oracle flips face-up into Defense Stance
    // Step 4: Special Unit reveal banner emitted -> On Reveal activates & pauses BEFORE Damage Calculation!
    // Step 5: After Player 0 resolves discard, Earth > Water => Break! 1900 + 300 = 2200 ATK + Piercing vs 1500 DEF => 700 Combat Damage!
    // Step 6: Sunken Oracle moves to Fallen Zone!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-05', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state;
    s = placeUnitOnField(s, 1, 0, 'CT-02', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    const p0HandBefore = s.players[0].hand.length;
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    // Paused in Step 4 (ON_REVEAL) BEFORE Step 5 Damage Calculation!
    expect(s.combat?.step).toBe('ON_REVEAL');
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
    // Special Unit reveal banner event was emitted
    expect(
      s.log.some(
        (ev) =>
          ev.type === 'SPECIAL_UNIT_REVEALED' &&
          ev.details?.cardId === 'CT-05' &&
          ev.details?.activatesOnFlip === true,
      ),
    ).toBe(true);
    // NO Combat Damage has been dealt yet!
    expect(s.players[0].hp).toBe(4000);
    // Sunken Oracle is STILL on the field (not yet Fallen)
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-05')).toBe(false);
    // Player 0 drew 1 card and is prompted to discard 1 card
    expect(s.players[0].hand.length).toBe(p0HandBefore + 1);
    expect(s.pendingPrompt).toEqual({
      type: 'SELECT_DISCARD',
      playerId: 0,
      target: 'self',
      targetPlayerId: 0,
      revealHandBeforePick: false,
      count: 1,
      reason: 'SUNKEN_ORACLE_REVEAL',
      sourceCardName: 'Sunken Oracle',
    });

    // Resolve Step 4 discard -> automatically runs Step 5 (Break + Damage) & Step 6 (Fallen)!
    const discardId = s.players[0].hand[0].instanceId;
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [discardId],
    });

    expect(s.pendingPrompt).toBeNull();
    expect(s.combat).toBeNull();
    expect(s.players[0].hand.length).toBe(p0HandBefore);
    // Step 5 Break Piercing damage now applied: 4000 - (2200 - 1500) = 3300
    expect(s.players[0].hp).toBe(3300);
    // Step 6: Sunken Oracle moved to Fallen Zone along with the discarded card
    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-05')).toBe(true);
    expect(s.players[0].fallenZone.some((c) => c.instanceId === discardId)).toBe(
      true,
    );
  });

  it('Concealed Normal Unit flips in Step 3 and skips straight to Step 5 Break/Fortify without a Special Unit reveal banner', () => {
    // Player 0 has Concealed Mossback Tortoisekin (Normal Unit, Earth, 2000 DEF)
    // Player 1 attacks with Tideguard Pikeman (Water, 1800 ATK)
    // Step 3 flips Mossback face-up -> Normal Unit skips Step 4 -> Step 5 Fortify (+500 DEF = 2500) -> 700 recoil!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-03', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state;
    s = placeUnitOnField(s, 1, 0, 'CT-01', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.log.some((ev) => ev.type === 'SPECIAL_UNIT_REVEALED')).toBe(false);
    expect(s.players[1].hp).toBe(3300);
  });

  it('Concealed Special Unit with Ongoing turns on its Ongoing effect in Step 4 before Step 5 Damage Calculation', () => {
    // Player 0 has Concealed Bastion Ironclad (Special Unit, Ongoing, Earth, 2000 DEF -> +300 DEF = 2300 DEF)
    // Player 1 attacks with Craghorn Berserker (Earth, 1900 ATK, Neutral matchup)
    // Step 3 flips Bastion face-up -> Step 4 emits banner & turns on Ongoing (+300 DEF) -> Step 5: 2300 vs 1900 => 400 recoil!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-08', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state;
    s = placeUnitOnField(s, 1, 0, 'CT-02', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(
      s.log.some(
        (ev) =>
          ev.type === 'SPECIAL_UNIT_REVEALED' &&
          ev.details?.cardId === 'CT-08' &&
          ev.details?.activatesOnFlip === true,
      ),
    ).toBe(true);
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.players[1].hp).toBe(3600); // 4000 - (2300 - 1900)
  });

  it('On Deploy, Active, and On Fallen Special Units do NOT trigger on flip in Step 4', () => {
    // 1. Stonecall Shaman (On Deploy, Earth, 1400 DEF) attacked by Silverfin Archer (Water, 1400 ATK)
    //    Earth > Water in Defense -> Fortify (+500 DEF = 1900) -> 500 recoil, and Stonecall Shaman's On Deploy does NOT trigger!
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-06', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state;
    s = placeUnitOnField(s, 1, 0, 'CT-04', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(
      s.log.some(
        (ev) =>
          ev.type === 'SPECIAL_UNIT_REVEALED' &&
          ev.details?.cardId === 'CT-06' &&
          ev.details?.activatesOnFlip === false,
      ),
    ).toBe(true);
    expect(s.pendingPrompt).toBeNull();
    // Attacker stayed in Attack Stance (On Deploy did NOT trigger)
    expect(s.players[1].deploymentZones[0]?.stance).toBe('ATTACK');

    // 2. Ember Imp (On Fallen, Fire, 800 DEF) attacked by Sunken Oracle (Water, 800 ATK) -> wait: Water > Fire breaks (1100 ATK).
    //    Use Mossback Tortoisekin (Earth, 900 ATK -> wait 900 > 800). Use Sunken Oracle vs Earth? Better: Ember Imp (800 DEF) vs another 800 ATK Fire/Earth unit?
    //    Wait: Pyre Tactician (Active, Fire, 1300 DEF) vs Mossback Tortoisekin (Earth, 900 ATK, Neutral): survives & Active does NOT trigger.
    //    And Ember Imp (800 DEF, Fire) + Runed Tower Shield? Even simpler: Ember Imp (800 DEF) vs Sunken Oracle? No, Water breaks Fire.
    //    Ember Imp (800 DEF) vs Riptide Stalker? Water breaks Fire.
    //    Give Ember Imp +500 DEF? Actually Sunken Oracle (800 ATK) attacking Ember Imp with 1100 ATK defeats it in Step 6.
    //    Let's test Ember Imp (800 DEF, Fire) attacked by Mossback Tortoisekin (Earth, 900 ATK) when Ember Imp has Scorched Ridge? No, test with Defender HP unchanged when Ember Imp SURVIVES:
    //    Put Runed Tower Shield (+500 DEF -> 1300 DEF) or use Wind Zephyr Raider? Better: Ember Imp (800 DEF, Fire) vs Wind? Fire > Wind in Defense gives Fortify (+500 DEF = 1300 DEF)!
    //    Wait: Wind attacker with <= 1300 ATK? What if Ember Imp (Fire, 800 DEF) is attacked by Inferno-debuffed unit, OR simply verify Ember Imp survives vs a <= 800 ATK neutral unit (put tempModifier -400 ATK on Mossback 900->500 ATK)!
    let s2 = createTestGame();
    s2 = placeUnitOnField(s2, 0, 0, 'EG-05', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state; // Ember Imp (Fire 800 DEF)
    s2 = placeUnitOnField(s2, 1, 0, 'CT-03', { stance: 'ATTACK' }).state; // Earth 900 ATK
    s2.players[1].deploymentZones[0]!.tempModifiers.push({
      id: 'test-debuff',
      sourceCardName: 'Test',
      atkDelta: -200,
      defDelta: 0,
      expiresAtEndOfTurn: 99,
    }); // 700 ATK vs 800 DEF -> Ember Imp survives!
    s2 = advanceToTurn2Action(s2);
    s2 = dispatch(s2, { type: 'ENTER_COMBAT', playerId: 1 });
    s2 = dispatch(s2, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    expect(
      s2.log.some(
        (ev) =>
          ev.type === 'SPECIAL_UNIT_REVEALED' &&
          ev.details?.cardId === 'EG-05' &&
          ev.details?.activatesOnFlip === false,
      ),
    ).toBe(true);
    expect(s2.players[0].deploymentZones[0]?.faceUp).toBe(true);
    // Player 1 took only 100 recoil Combat Damage, NOT 400 Effect Damage (On Fallen did NOT trigger on flip!)
    expect(s2.players[1].hp).toBe(3900);
  });

  it('aborts the attack and skips Damage Calculation if either combatant leaves the Deployment Zone during Step 4 On Reveal', () => {
    // Case A: Attacker removed from Deployment Zone during Step 4 On Reveal
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-05', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state;
    s = placeUnitOnField(s, 1, 0, 'CT-02', { stance: 'ATTACK' }).state; // Earth 1900 (+300 Break = 2200)
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(s.combat?.step).toBe('ON_REVEAL');

    // Simulate an On Reveal effect destroying/removing the attacker before Step 4 finishes
    const withAttackerRemoved = structuredClone(s);
    withAttackerRemoved.players[1].deploymentZones[0] = null;

    const afterA = dispatch(withAttackerRemoved, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [withAttackerRemoved.players[0].hand[0].instanceId],
    });
    expect(afterA.combat).toBeNull();
    expect(afterA.log.some((ev) => ev.type === 'COMBAT_ABORTED')).toBe(true);
    expect(afterA.log.some((ev) => ev.type === 'COMBAT_CALCULATED')).toBe(false);
    // Zero Combat Damage dealt; Sunken Oracle survives!
    expect(afterA.players[0].hp).toBe(4000);
    expect(afterA.players[1].hp).toBe(4000);
    expect(afterA.players[0].deploymentZones[0]?.instance.cardId).toBe('CT-05');

    // Case B: Defender removed from Deployment Zone during Step 4 On Reveal
    const withDefenderRemoved = structuredClone(s);
    withDefenderRemoved.players[0].deploymentZones[0] = null;

    const afterB = dispatch(withDefenderRemoved, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [withDefenderRemoved.players[0].hand[0].instanceId],
    });
    expect(afterB.combat).toBeNull();
    expect(afterB.log.some((ev) => ev.type === 'COMBAT_ABORTED')).toBe(true);
    expect(afterB.log.some((ev) => ev.type === 'COMBAT_CALCULATED')).toBe(false);
    expect(afterB.players[0].hp).toBe(4000);
    expect(afterB.players[1].hp).toBe(4000);
  });

  it('handles direct attacks, mutual destruction, and HP=0 victory cleanly', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-01', { stance: 'ATTACK' }).state; // 1800
    s = placeUnitOnField(s, 1, 0, 'EG-02', { stance: 'ATTACK' }).state; // 1800 Wind (Neutral vs Water)
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    // Mutual destruction: 1800 vs 1800 -> both destroyed, 0 damage
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[1].deploymentZones[0]).toBeNull();
    expect(s.players[0].hp).toBe(4000);
    expect(s.players[1].hp).toBe(4000);

    // Direct attack with lethal damage ends the game
    s = placeUnitOnField(s, 1, 1, 'EG-09', { stance: 'ATTACK' }).state; // 2900
    s.players[0].hp = 2500;
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 1,
      targetSlot: null,
    });
    expect(s.players[0].hp).toBe(0);
    expect(s.winner).toBe(1);
    expect(s.winReason).toBe('HP_ZERO');
  });
});

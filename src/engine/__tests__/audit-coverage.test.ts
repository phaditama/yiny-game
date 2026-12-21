import { describe, expect, it } from 'vitest';
import {
  EngineError,
  canSwitchStance,
  dispatch,
  getEffectiveStats,
  getEligibleTrapSlots,
  previewCombat,
} from '..';
import {
  addCardToHand,
  advanceToTurn2Action,
  advanceToTurn3Action,
  createTestGame,
  placeSetTrap,
  placeUnitOnField,
} from './testUtils';

describe('Audit Coverage: Engine Rules, Card Interactions & Guardrails (Gaps #1–#6)', () => {
  it('Gap #1: Stormcrest Warlord + Elemental Break applies +300 ATK and deals Piercing once (no double-stacking)', () => {
    // Stormcrest Warlord (Wind, 2400 ATK, Ongoing Piercing) vs Mossback Tortoisekin (Earth, 2000 DEF, Defense)
    // Wind > Earth => Break (+300 ATK = 2700 ATK) + Piercing => 2700 - 2000 = 700 Piercing damage ONCE (not 1400!)
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-03', { stance: 'DEFENSE' }).state;
    s = placeUnitOnField(s, 1, 0, 'EG-08', { stance: 'ATTACK' }).state;
    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

    const preview = previewCombat(s, 1, 0, 0, 0);
    expect(preview.outcome).toBe('BREAK');
    expect(preview.attackerEffectiveAtk).toBe(2700);
    expect(preview.hasPiercing).toBe(true);
    expect(preview.defenderDamage).toBe(700);

    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[0].hp).toBe(3300); // 4000 - 700
  });

  it('Gap #2: Entry-turn stance locking applies to CONCEAL_UNIT, PROMOTE_UNIT, and EVOLVE', () => {
    // 1. CONCEAL_UNIT cannot be manually flipped on the same turn
    let s = createTestGame();
    const oracle = addCardToHand(s, 0, 'CT-05');
    s = oracle.state;
    s = dispatch(s, {
      type: 'CONCEAL_UNIT',
      playerId: 0,
      handInstanceId: oracle.instanceId,
      slot: 0,
    });
    expect(canSwitchStance(s, 0, 0)).toBe(false);
    expect(() =>
      dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 }),
    ).toThrowError(EngineError);

    // 2. PROMOTE_UNIT cannot manually switch stance on entry turn
    let s2 = createTestGame();
    s2 = placeUnitOnField(s2, 0, 0, 'CT-01').state;
    const bastion = addCardToHand(s2, 0, 'CT-08');
    s2 = bastion.state;
    s2 = dispatch(s2, {
      type: 'PROMOTE_UNIT',
      playerId: 0,
      handInstanceId: bastion.instanceId,
      sacrificeSlots: [0],
      targetSlot: 0,
    });
    expect(canSwitchStance(s2, 0, 0)).toBe(false);
    expect(() =>
      dispatch(s2, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 }),
    ).toThrowError(EngineError);

    // 3. EVOLVE (Rite of Convergence) cannot manually switch stance on entry turn
    let s3 = createTestGame();
    const m1 = addCardToHand(s3, 0, 'CT-01');
    s3 = m1.state;
    const m2 = addCardToHand(s3, 0, 'CT-02');
    s3 = m2.state;
    const rite = addCardToHand(s3, 0, 'SH-01');
    s3 = rite.state;
    s3 = dispatch(s3, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: rite.instanceId,
      evolutionInstanceId: s3.players[0].evolutionZone[0].instanceId,
      materialInstanceIds: [m1.instanceId, m2.instanceId],
      targetDeploymentSlot: 0,
    });
    expect(canSwitchStance(s3, 0, 0)).toBe(false);
    expect(() =>
      dispatch(s3, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 }),
    ).toThrowError(EngineError);
  });

  it('Gap #3: Relics are sent to Fallen Zone when equipped unit leaves via Combat, Tidal Surge, Promote, or Evolve', () => {
    const equipShieldToP0Slot0 = (base = createTestGame()) => {
      let s = placeUnitOnField(base, 0, 0, 'CT-01', { stance: 'ATTACK' }).state; // 1800/1400 -> 2000/1900 w/ Shield
      const shield = addCardToHand(s, 0, 'CT-12');
      s = shield.state;
      s = dispatch(s, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: shield.instanceId,
        strategySlot: 0,
        targetPlayer: 0,
        targetSlot: 0,
      });
      return s;
    };

    // A. Combat defeat -> Relic sent to Fallen Zone
    let sCombat = equipShieldToP0Slot0();
    sCombat = placeUnitOnField(sCombat, 1, 0, 'EG-09', { stance: 'ATTACK' }).state; // 2900 ATK
    sCombat = advanceToTurn2Action(sCombat);
    sCombat = dispatch(sCombat, { type: 'ENTER_COMBAT', playerId: 1 });
    sCombat = dispatch(sCombat, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(sCombat.players[0].strategyZones[0]).toBeNull();
    expect(sCombat.players[0].fallenZone.some((c) => c.cardId === 'CT-12')).toBe(
      true,
    );

    // B. Tidal Surge destruction (equip Gale-Forged Halberd -200 DEF so DEF <= 1600) -> Relic sent to Fallen Zone
    let sTidal = createTestGame();
    sTidal = placeUnitOnField(sTidal, 1, 0, 'EG-01', { stance: 'ATTACK' }).state; // 1850/1200
    sTidal = advanceToTurn2Action(sTidal);
    const halberd = addCardToHand(sTidal, 1, 'EG-12');
    sTidal = halberd.state;
    sTidal = dispatch(sTidal, {
      type: 'ACTIVATE_SPELL',
      playerId: 1,
      handInstanceId: halberd.instanceId,
      strategySlot: 0,
      targetPlayer: 1,
      targetSlot: 0,
    });
    sTidal = dispatch(sTidal, { type: 'END_TURN', playerId: 1 });
    sTidal = dispatch(sTidal, { type: 'DRAW_CARD', playerId: 0 });
    const surge = addCardToHand(sTidal, 0, 'CT-11');
    sTidal = surge.state;
    sTidal = dispatch(sTidal, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: surge.instanceId,
      targetSlot: 0,
    });
    expect(sTidal.players[1].strategyZones[0]).toBeNull();
    expect(sTidal.players[1].fallenZone.some((c) => c.cardId === 'EG-12')).toBe(
      true,
    );

    // C. PROMOTE_UNIT sacrifice -> Relic sent to Fallen Zone
    let sPromo = equipShieldToP0Slot0();
    const bastion = addCardToHand(sPromo, 0, 'CT-08');
    sPromo = bastion.state;
    sPromo = dispatch(sPromo, {
      type: 'PROMOTE_UNIT',
      playerId: 0,
      handInstanceId: bastion.instanceId,
      sacrificeSlots: [0],
      targetSlot: 0,
    });
    expect(sPromo.players[0].strategyZones[0]).toBeNull();
    expect(sPromo.players[0].fallenZone.some((c) => c.cardId === 'CT-12')).toBe(
      true,
    );

    // D. Rite of Convergence field material -> Relic sent to Fallen Zone
    let sEvo = equipShieldToP0Slot0();
    const fieldMatId = sEvo.players[0].deploymentZones[0]!.instance.instanceId;
    const handMat = addCardToHand(sEvo, 0, 'CT-02');
    sEvo = handMat.state;
    const rite = addCardToHand(sEvo, 0, 'SH-01');
    sEvo = rite.state;
    sEvo = dispatch(sEvo, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: rite.instanceId,
      evolutionInstanceId: sEvo.players[0].evolutionZone[0].instanceId,
      materialInstanceIds: [fieldMatId, handMat.instanceId],
      targetDeploymentSlot: 0,
    });
    expect(sEvo.players[0].strategyZones[0]).toBeNull();
    expect(sEvo.players[0].fallenZone.some((c) => c.cardId === 'CT-12')).toBe(
      true,
    );
  });

  it('Gap #4 & Finding #3: Enforces Hard Once Per Turn across Stonecall Shaman, Tempest Herald, Riptide Stalker, Inferno Gryphon Knight, and Tidebreaker Colossus (no burn on mutual destruction)', () => {
    // 1. Stonecall Shaman HOPT (2nd copy deployed same turn via reset flag does not trigger)
    let sShaman = createTestGame();
    sShaman = placeUnitOnField(sShaman, 1, 0, 'EG-01', { stance: 'ATTACK' }).state;
    sShaman = placeUnitOnField(sShaman, 1, 1, 'EG-02', { stance: 'ATTACK' }).state;
    const sh1 = addCardToHand(sShaman, 0, 'CT-06');
    sShaman = sh1.state;
    const sh2 = addCardToHand(sShaman, 0, 'CT-06');
    sShaman = sh2.state;
    sShaman = dispatch(sShaman, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: sh1.instanceId,
      slot: 0,
    });
    sShaman = dispatch(sShaman, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedSlot: 0,
    });
    sShaman.standardDeploymentUsedThisTurn = false;
    sShaman = dispatch(sShaman, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: sh2.instanceId,
      slot: 1,
    });
    expect(sShaman.pendingPrompt).toBeNull(); // HOPT blocked 2nd On Deploy!

    // 2. Tempest Herald HOPT
    let sHerald = createTestGame();
    sHerald = placeSetTrap(sHerald, 0, 0, 'CT-14', 0).state;
    sHerald = placeSetTrap(sHerald, 0, 1, 'SH-02', 0).state;
    sHerald = advanceToTurn2Action(sHerald);
    const h1 = addCardToHand(sHerald, 1, 'EG-06');
    sHerald = h1.state;
    const h2 = addCardToHand(sHerald, 1, 'EG-06');
    sHerald = h2.state;
    sHerald = dispatch(sHerald, {
      type: 'DEPLOY_UNIT',
      playerId: 1,
      handInstanceId: h1.instanceId,
      slot: 0,
    });
    sHerald = dispatch(sHerald, {
      type: 'RESOLVE_PROMPT',
      playerId: 1,
      selectedSlot: 0,
    });
    sHerald.standardDeploymentUsedThisTurn = false;
    sHerald = dispatch(sHerald, {
      type: 'DEPLOY_UNIT',
      playerId: 1,
      handInstanceId: h2.instanceId,
      slot: 1,
    });
    expect(sHerald.pendingPrompt).toBeNull(); // HOPT blocked 2nd Tempest Herald!

    // 3. Riptide Stalker HOPT (2 copies sacrificed in one Lv 7 Promotion -> only 1 search prompt!)
    let sRip = createTestGame();
    sRip = placeUnitOnField(sRip, 0, 0, 'CT-07').state;
    sRip = placeUnitOnField(sRip, 0, 1, 'CT-07').state;
    const ace = addCardToHand(sRip, 0, 'CT-09');
    sRip = ace.state;
    sRip = dispatch(sRip, {
      type: 'PROMOTE_UNIT',
      playerId: 0,
      handInstanceId: ace.instanceId,
      sacrificeSlots: [0, 1],
      targetSlot: 0,
    });
    expect(sRip.pendingPrompt?.type).toBe('SELECT_RESERVE_CARD');
    if (sRip.pendingPrompt?.type === 'SELECT_RESERVE_CARD') {
      sRip = dispatch(sRip, {
        type: 'RESOLVE_PROMPT',
        playerId: 0,
        selectedInstanceIds: [sRip.pendingPrompt.eligibleInstanceIds[0]],
      });
    }
    // 2nd Riptide Stalker trigger skipped via HOPT!
    expect(sRip.pendingPrompt).toBeNull();
    expect(sRip.log.some((ev) => ev.type === 'EFFECT_HOPT_SKIPPED')).toBe(true);

    // 4. Inferno Gryphon Knight HOPT (even with 2 copies on field)
    let sGryph = createTestGame();
    sGryph = placeUnitOnField(sGryph, 0, 0, 'CT-09').state;
    sGryph = placeUnitOnField(sGryph, 1, 0, 'EG-E1').state;
    sGryph = placeUnitOnField(sGryph, 1, 1, 'EG-E1').state;
    sGryph = advanceToTurn2Action(sGryph);
    sGryph = dispatch(sGryph, {
      type: 'ACTIVATE_UNIT_EFFECT',
      playerId: 1,
      slot: 0,
      targetPlayer: 0,
      targetSlot: 0,
    });
    expect(() =>
      dispatch(sGryph, {
        type: 'ACTIVATE_UNIT_EFFECT',
        playerId: 1,
        slot: 1,
        targetPlayer: 0,
        targetSlot: 0,
      }),
    ).toThrowError(EngineError);

    // 5. Tidebreaker Colossus HOPT (2 copies destroying 2 enemies in same Combat Phase -> only 1 burn of 400!)
    let sCol = createTestGame();
    sCol = placeUnitOnField(sCol, 0, 0, 'CT-E1', { stance: 'ATTACK' }).state; // Water 2700
    sCol = placeUnitOnField(sCol, 0, 1, 'CT-E1', { stance: 'ATTACK' }).state; // Water 2700
    sCol = placeUnitOnField(sCol, 1, 0, 'EG-02', { stance: 'DEFENSE' }).state; // Wind 1300 DEF (Neutral, 0 combat dmg)
    sCol = placeUnitOnField(sCol, 1, 1, 'EG-02', { stance: 'DEFENSE' }).state; // Wind 1300 DEF
    sCol = advanceToTurn3Action(sCol);
    sCol = dispatch(sCol, { type: 'ENTER_COMBAT', playerId: 0 });
    sCol = dispatch(sCol, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(sCol.players[1].hp).toBe(3600); // First 400 burn
    sCol = dispatch(sCol, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 1,
      targetSlot: 1,
    });
    expect(sCol.players[1].hp).toBe(3600); // HOPT blocks 2nd 400 burn!

    // 6. Tidebreaker Colossus mutual destruction -> NO 400 burn (Finding #3 on-field Ongoing guardrail)
    let sMutual = createTestGame();
    sMutual = placeUnitOnField(sMutual, 0, 0, 'CT-E1', { stance: 'ATTACK' }).state; // 2700
    sMutual = placeUnitOnField(sMutual, 1, 0, 'CT-E1', { stance: 'ATTACK' }).state; // 2700
    sMutual = advanceToTurn3Action(sMutual);
    sMutual = dispatch(sMutual, { type: 'ENTER_COMBAT', playerId: 0 });
    sMutual = dispatch(sMutual, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: 0,
    });
    expect(sMutual.players[0].deploymentZones[0]).toBeNull();
    expect(sMutual.players[1].deploymentZones[0]).toBeNull();
    expect(sMutual.players[0].hp).toBe(4000);
    expect(sMutual.players[1].hp).toBe(4000);
  });

  it('Gap #5: 2-Snare LIFO chain (Blazing Ambush over Quagmire Pit) resolves cleanly and attacker cannot trigger own Snares', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-02', { stance: 'ATTACK' }).state; // 1900 ATK
    // Attacker (P0) also has Quagmire Pit & Blazing Ambush set — must NOT be eligible on P0's own attack!
    s = placeSetTrap(s, 0, 0, 'CT-14', 0).state;
    s = placeSetTrap(s, 0, 1, 'EG-14', 0).state;
    // Defender (P1) has Quagmire Pit (slot 0) and Blazing Ambush (slot 1)
    s = placeSetTrap(s, 1, 0, 'CT-14', 0).state;
    s = placeSetTrap(s, 1, 1, 'EG-14', 0).state;

    s = advanceToTurn3Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: null,
    });

    // Attacker (P0) has NO eligible Snare slots on own attack
    expect(getEligibleTrapSlots(s, 0)).toEqual([]);
    // Defender (P1) activates Quagmire Pit (Link 1) -> priority auto-passes P0 -> returns to P1 for Blazing Ambush (Link 2)
    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 1,
      eligibleStrategySlots: [1],
    });
    // Defender chains Blazing Ambush (Link 2) on top!
    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 1 });

    // LIFO unwind: Blazing Ambush destroys attacker first, then Quagmire Pit resolves cleanly as no-op -> both Traps in Fallen Zone!
    expect(s.combat).toBeNull();
    expect(s.clash).toBeNull();
    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-02')).toBe(true);
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'CT-14')).toBe(true);
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'EG-14')).toBe(true);
    expect(s.players[1].hp).toBe(4000);
  });

  it('Gap #6: DEF floor clamps at 0, Scorching Volley rules, Bastion Ironclad dynamic aura removal, Rite of Convergence edge cases, and empty-target skips', () => {
    // 1. DEF floor clamping at 0 (Ember Imp 800 DEF - 100 Scorched Ridge - 4*200 Halberds = clamped at 0)
    let sDef = createTestGame();
    sDef = placeUnitOnField(sDef, 1, 0, 'EG-05').state; // Fire 1100/800
    sDef = advanceToTurn2Action(sDef);
    const ridge = addCardToHand(sDef, 1, 'EG-13');
    sDef = ridge.state;
    sDef = dispatch(sDef, {
      type: 'ACTIVATE_DIVINE_INTERVENTION',
      playerId: 1,
      handInstanceId: ridge.instanceId,
    });
    // Equip 3 Halberds (-600 DEF) + a temp -300 DEF -> raw 800 - 100 - 600 - 300 = -200 -> clamped to 0!
    for (const slot of [0, 1, 2] as const) {
      const h = addCardToHand(sDef, 1, 'EG-12');
      sDef = h.state;
      sDef = dispatch(sDef, {
        type: 'ACTIVATE_SPELL',
        playerId: 1,
        handInstanceId: h.instanceId,
        strategySlot: slot,
        targetPlayer: 1,
        targetSlot: 0,
      });
    }
    sDef.players[1].deploymentZones[0]!.tempModifiers.push({
      id: 'mod-neg',
      sourceCardName: 'Test',
      atkDelta: 0,
      defDelta: -300,
      expiresAtEndOfTurn: 99,
    });
    expect(getEffectiveStats(sDef, 1, 0)?.def).toBe(0);

    // 2. Scorching Volley: pure 500 burn with no Relics, rejects Divine Intervention / Set Trap targets, requires Relic if present
    let sVol = createTestGame();
    const field = addCardToHand(sVol, 0, 'CT-13');
    sVol = field.state;
    sVol = dispatch(sVol, {
      type: 'ACTIVATE_DIVINE_INTERVENTION',
      playerId: 0,
      handInstanceId: field.instanceId,
    });
    sVol = placeSetTrap(sVol, 1, 0, 'CT-14', 0).state;
    const volley1 = addCardToHand(sVol, 0, 'EG-11');
    sVol = volley1.state;
    // Pure 500 burn succeeds even with Divine Intervention and Set Trap on board (neither is an Aura/Relic Spell)
    sVol = dispatch(sVol, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: volley1.instanceId,
    });
    expect(sVol.players[1].hp).toBe(3500);
    expect(sVol.divineIntervention?.instance.cardId).toBe('CT-13');
    expect(sVol.players[1].strategyZones[0]).not.toBeNull();

    // Now equip a Relic -> Scorching Volley MUST specify a valid Aura/Relic target
    sVol = placeUnitOnField(sVol, 0, 0, 'CT-01').state;
    const sh = addCardToHand(sVol, 0, 'CT-12');
    sVol = sh.state;
    sVol = dispatch(sVol, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: sh.instanceId,
      strategySlot: 0,
      targetPlayer: 0,
      targetSlot: 0,
    });
    const volley2 = addCardToHand(sVol, 0, 'EG-11');
    sVol = volley2.state;
    expect(() =>
      dispatch(sVol, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: volley2.instanceId,
      }),
    ).toThrowError(EngineError);
    // Rejects targeting Set Trap slot
    expect(() =>
      dispatch(sVol, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: volley2.instanceId,
        targetStrategyOwner: 1,
        targetStrategySlot: 0,
      }),
    ).toThrowError(EngineError);

    // 3. Bastion Ironclad dynamic aura removal (switching Earth ally to Attack or removing Bastion)
    let sBas = createTestGame();
    sBas = placeUnitOnField(sBas, 0, 0, 'CT-08', {
      stance: 'DEFENSE',
      enteredTurn: 0,
    }).state;
    sBas = placeUnitOnField(sBas, 0, 1, 'CT-03', {
      stance: 'DEFENSE',
      enteredTurn: 0,
    }).state;
    expect(getEffectiveStats(sBas, 0, 1)?.def).toBe(2300);
    sBas = dispatch(sBas, { type: 'SWITCH_STANCE', playerId: 0, slot: 1 });
    expect(getEffectiveStats(sBas, 0, 1)?.def).toBe(2000); // Switched to Attack -> aura no longer applies
    sBas.players[0].deploymentZones[1]!.stance = 'DEFENSE';
    sBas.players[0].deploymentZones[0] = null; // Bastion left field
    expect(getEffectiveStats(sBas, 0, 1)?.def).toBe(2000);

    // 4. Rite of Convergence: Concealed field unit allowed as material, wrong/duplicate materials rejected
    let sRite = createTestGame();
    const fieldConcealed = placeUnitOnField(sRite, 0, 0, 'CT-01', {
      stance: 'DEFENSE',
      faceUp: false,
    });
    sRite = fieldConcealed.state;
    const handMat = addCardToHand(sRite, 0, 'CT-02');
    sRite = handMat.state;
    const wrongMat = addCardToHand(sRite, 0, 'CT-03');
    sRite = wrongMat.state;
    const riteCard = addCardToHand(sRite, 0, 'SH-01');
    sRite = riteCard.state;

    // Duplicate material rejected
    expect(() =>
      dispatch(sRite, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: riteCard.instanceId,
        evolutionInstanceId: sRite.players[0].evolutionZone[0].instanceId,
        materialInstanceIds: [fieldConcealed.instanceId, fieldConcealed.instanceId],
        targetDeploymentSlot: 0,
      }),
    ).toThrowError(EngineError);

    // Wrong material rejected
    expect(() =>
      dispatch(sRite, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: riteCard.instanceId,
        evolutionInstanceId: sRite.players[0].evolutionZone[0].instanceId,
        materialInstanceIds: [fieldConcealed.instanceId, wrongMat.instanceId],
        targetDeploymentSlot: 0,
      }),
    ).toThrowError(EngineError);

    // Concealed field unit + hand material succeeds!
    // Verifies field material fires UNIT_TO_FALLEN (field-leave cleanup & On Fallen path) while hand material does NOT!
    sRite = dispatch(sRite, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: riteCard.instanceId,
      evolutionInstanceId: sRite.players[0].evolutionZone[0].instanceId,
      materialInstanceIds: [fieldConcealed.instanceId, handMat.instanceId],
      targetDeploymentSlot: 0,
    });
    expect(sRite.players[0].deploymentZones[0]?.instance.cardId).toBe('CT-E1');
    const fieldFallenEvents = sRite.log.filter(
      (ev) => ev.type === 'UNIT_TO_FALLEN',
    );
    expect(fieldFallenEvents.length).toBe(1);
    expect(fieldFallenEvents[0].details?.instanceId).toBe(
      fieldConcealed.instanceId,
    );
    expect(
      sRite.players[0].fallenZone.some((c) => c.instanceId === handMat.instanceId),
    ).toBe(true);

    // 5. Graceful empty-target skips: Stonecall Shaman, Tempest Herald, Riptide Stalker
    let sSkip = createTestGame();
    const shCard = addCardToHand(sSkip, 0, 'CT-06');
    sSkip = shCard.state;
    sSkip = dispatch(sSkip, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: shCard.instanceId,
      slot: 0,
    });
    expect(sSkip.pendingPrompt).toBeNull();
    expect(sSkip.log.some((ev) => ev.type === 'EFFECT_NO_TARGET')).toBe(true);

    sSkip = advanceToTurn2Action(sSkip);
    const thCard = addCardToHand(sSkip, 1, 'EG-06');
    sSkip = thCard.state;
    sSkip = dispatch(sSkip, {
      type: 'DEPLOY_UNIT',
      playerId: 1,
      handInstanceId: thCard.instanceId,
      slot: 0,
    });
    expect(sSkip.pendingPrompt).toBeNull();

    // Riptide Stalker with 0 Lv<=4 Water units in Reserve Zone skips cleanly
    let sRipEmpty = createTestGame();
    sRipEmpty.players[0].reserveZone = [];
    sRipEmpty = placeUnitOnField(sRipEmpty, 0, 0, 'CT-07').state;
    const promoAce = addCardToHand(sRipEmpty, 0, 'CT-08');
    sRipEmpty = promoAce.state;
    sRipEmpty = dispatch(sRipEmpty, {
      type: 'PROMOTE_UNIT',
      playerId: 0,
      handInstanceId: promoAce.instanceId,
      sacrificeSlots: [0],
      targetSlot: 0,
    });
    expect(sRipEmpty.pendingPrompt).toBeNull();
    expect(sRipEmpty.log.some((ev) => ev.type === 'EFFECT_NO_TARGET')).toBe(true);
  });
});

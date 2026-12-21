import { describe, expect, it } from 'vitest';
import { EngineError, dispatch, getEligibleTrapSlots } from '..';
import {
  addCardToHand,
  advanceToTurn2Action,
  advanceToTurn3Action,
  createTestGame,
  placeSetTrap,
  placeUnitOnField,
} from './testUtils';

describe('LIFO Trap Clash Stack, Same-Turn Trap Lock & Counter Hierarchy', () => {
  it('enforces Trap same-turn lock: cannot activate on the turn it was Set, live starting next turn', () => {
    let s = createTestGame();
    // Turn 1: Player 0 sets Aegis Rebuttal (SH-02)
    const trap = addCardToHand(s, 0, 'SH-02');
    s = trap.state;
    s = dispatch(s, {
      type: 'SET_TRAP',
      playerId: 0,
      handInstanceId: trap.instanceId,
      strategySlot: 0,
    });
    expect(s.players[0].strategyZones[0]?.setTurn).toBe(1);

    // Even if Player 1 somehow had a Spell on Turn 1, setTurn === turnNumber locks it;
    // let's test directly on Turn 2: Player 1 sets Quagmire Pit on Turn 2 AND Player 0 has Aegis Rebuttal from Turn 1
    s = advanceToTurn2Action(s);
    const p1Trap = addCardToHand(s, 1, 'SH-02');
    s = p1Trap.state;
    s = dispatch(s, {
      type: 'SET_TRAP',
      playerId: 1,
      handInstanceId: p1Trap.instanceId,
      strategySlot: 0,
    });
    expect(s.players[1].strategyZones[0]?.setTurn).toBe(2);

    // Player 1 activates Scorching Volley on Turn 2
    const volley = addCardToHand(s, 1, 'EG-11');
    s = volley.state;
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 1,
      handInstanceId: volley.instanceId,
    });

    // Player 0's Aegis Rebuttal (set Turn 1) IS eligible on Turn 2!
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 0,
      eligibleStrategySlots: [0],
    });

    // Player 0 activates Aegis Rebuttal (pays 500 HP -> 3500 HP)
    s = dispatch(s, {
      type: 'ACTIVATE_TRAP',
      playerId: 0,
      strategySlot: 0,
    });

    // Player 1's Aegis Rebuttal was Set on Turn 2 (SAME TURN!), so it is LOCKED and CANNOT chain!
    // Therefore Clash resolves immediately without pausing for Player 1!
    expect(s.pendingPrompt).toBeNull();
    expect(s.clash).toBeNull();
    // Scorching Volley was canceled (Player 0 took NO 500 burn damage, only paid 500 cost)
    expect(s.players[0].hp).toBe(3500);
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'EG-11')).toBe(true);
    expect(s.players[1].strategyZones[0]?.faceUp).toBe(false); // Still face-down!
  });

  it('resolves Counter-vs-Counter LIFO Clashes (Spell -> Aegis -> Aegis) with non-refundable HP costs', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 1, 0, 'EG-01', { stance: 'ATTACK' }).state; // DEF 1200 <= 1600
    // Both players have Aegis Rebuttal set on Turn 0 (prior turn)
    s = placeSetTrap(s, 0, 0, 'SH-02', 0).state;
    s = placeSetTrap(s, 1, 0, 'SH-02', 0).state;

    const surge = addCardToHand(s, 0, 'CT-11'); // Tidal Surge
    s = surge.state;

    // Link 1: Player 0 activates Tidal Surge targeting EG-01
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: surge.instanceId,
      targetSlot: 0,
    });
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 1,
      eligibleStrategySlots: [0],
    });

    // Link 2: Player 1 chains Aegis Rebuttal (pays 500 HP -> 3500)
    s = dispatch(s, {
      type: 'ACTIVATE_TRAP',
      playerId: 1,
      strategySlot: 0,
    });
    expect(s.players[1].hp).toBe(3500);
    // Priority passes to Player 0 who has a live Counter Trap!
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 0,
      eligibleStrategySlots: [0],
    });

    // Link 3: Player 0 chains Aegis Rebuttal (pays 500 HP -> 3500)
    s = dispatch(s, {
      type: 'ACTIVATE_TRAP',
      playerId: 0,
      strategySlot: 0,
    });

    // LIFO Resolution:
    // Link 3 cancels Link 2 -> Link 2 skipped (HP stays 3500) -> Link 1 (Tidal Surge) RESOLVES and destroys EG-01!
    expect(s.clash).toBeNull();
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[0].hp).toBe(3500);
    expect(s.players[1].hp).toBe(3500);
    expect(s.players[1].deploymentZones[0]).toBeNull();
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'EG-01')).toBe(true);
    expect(s.players[1].fallenZone.some((c) => c.cardId === 'SH-02')).toBe(true);
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'SH-02')).toBe(true);
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-11')).toBe(true);
  });

  it('enforces Counter Trap Hierarchy: Snare Traps cannot chain to Counter Traps', () => {
    let s = createTestGame();
    // Player 0 has an attacker + live Aegis Rebuttal
    s = placeUnitOnField(s, 0, 0, 'CT-02', { stance: 'ATTACK' }).state; // 1900 ATK
    s = placeSetTrap(s, 0, 0, 'SH-02', 0).state;
    // Player 1 has BOTH Quagmire Pit (slot 0, Snare), Blazing Ambush (slot 1, Snare), and Aegis Rebuttal (slot 2, Counter)
    s = placeSetTrap(s, 1, 0, 'CT-14', 0).state;
    s = placeSetTrap(s, 1, 1, 'EG-14', 0).state;
    s = placeSetTrap(s, 1, 2, 'SH-02', 0).state;

    s = advanceToTurn3Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: null,
    });

    // Before any Spell/Trap is on stack, ONLY Snares (slots 0 & 1) are eligible; Aegis Rebuttal (slot 2) is not
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 1,
      eligibleStrategySlots: [0, 1],
    });

    // Player 1 activates Quagmire Pit (slot 0, NORMAL)
    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
    // Player 0 chains Aegis Rebuttal (slot 0, COUNTER)
    expect(s.pendingPrompt?.playerId).toBe(0);
    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 0, strategySlot: 0 });

    // Now top of Clash stack is COUNTER!
    // Player 1's Blazing Ambush (slot 1, Snare) MUST NOT be eligible — ONLY Aegis Rebuttal (slot 2, Counter)!
    expect(getEligibleTrapSlots(s, 1)).toEqual([2]);
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 1,
      eligibleStrategySlots: [2],
    });

    // Attempting to force-activate Blazing Ambush (Snare) against a Counter Trap throws
    expect(() =>
      dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 1 }),
    ).toThrowError(EngineError);

    // Player 1 chains Aegis Rebuttal (slot 2) -> cancels Player 0's Aegis Rebuttal -> Quagmire Pit resolves!
    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 2 });
    expect(s.combat).toBeNull();
    // Attacker was negated and switched to Defense Stance; Player 1 took 0 Combat Damage (only 500 HP cost)
    expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
    expect(s.players[1].hp).toBe(3500);
  });

  it('aborts combat before Step 3 when Quagmire Pit or Blazing Ambush resolves (Concealed unit stays face-down)', () => {
    // Quagmire Pit vs attack on Concealed unit
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-05', {
      stance: 'DEFENSE',
      faceUp: false,
    }).state;
    s = placeSetTrap(s, 0, 0, 'CT-14', 0).state; // Quagmire Pit
    s = placeUnitOnField(s, 1, 0, 'EG-01', { stance: 'ATTACK' }).state; // 1850 ATK

    s = advanceToTurn2Action(s);
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 0, strategySlot: 0 });
    expect(s.combat).toBeNull();
    // Concealed Sunken Oracle stayed face-down!
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(false);
    // Attacker switched to Defense Stance
    expect(s.players[1].deploymentZones[0]?.stance).toBe('DEFENSE');
  });

  it('enforces Blazing Ambush >= 1800 effective ATK threshold and cleans up equipped Relics on destruction', () => {
    let s = createTestGame();
    // Player 0 has Silverfin Archer (1400 ATK) + Tideguard Pikeman (1800 ATK)
    s = placeUnitOnField(s, 0, 0, 'CT-04', { stance: 'ATTACK' }).state; // 1400 ATK
    s = placeUnitOnField(s, 0, 1, 'CT-01', { stance: 'ATTACK' }).state; // 1800 ATK
    s = placeSetTrap(s, 1, 0, 'EG-14', 0).state; // Blazing Ambush

    s = advanceToTurn3Action(s);
    // Equip Runed Tower Shield (+200 ATK/+500 DEF) onto Tideguard Pikeman (now 2000 ATK)
    const shield = addCardToHand(s, 0, 'CT-12');
    s = shield.state;
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: shield.instanceId,
      strategySlot: 0,
      targetPlayer: 0,
      targetSlot: 1,
    });

    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });

    // Attack with 1400 ATK Silverfin Archer -> Blazing Ambush is NOT eligible -> no pause, direct hit for 1400!
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 0,
      targetSlot: null,
    });
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[1].hp).toBe(2600);

    // Attack with 2000 ATK Tideguard Pikeman -> Blazing Ambush IS eligible!
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 0,
      attackerSlot: 1,
      targetSlot: null,
    });
    expect(s.pendingPrompt).toEqual({
      type: 'CLASH_RESPONSE',
      playerId: 1,
      eligibleStrategySlots: [0],
    });

    s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
    expect(s.players[0].deploymentZones[1]).toBeNull();
    // Equipped Runed Tower Shield was automatically sent to Fallen Zone too!
    expect(s.players[0].strategyZones[0]).toBeNull();
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-12')).toBe(true);
    expect(s.players[1].hp).toBe(2600); // No attack damage taken
  });

  it('prevents Aegis Rebuttal activation when controller HP is 500 or less', () => {
    let s = createTestGame();
    s = placeSetTrap(s, 1, 0, 'SH-02', 0).state;
    s.players[1].hp = 500; // Cannot pay 500 HP without hitting 0

    const volley = addCardToHand(s, 0, 'EG-11');
    s = volley.state;

    // Auto-resolves without prompting Player 1 because Aegis Rebuttal is not live
    s = dispatch(s, {
      type: 'ACTIVATE_SPELL',
      playerId: 0,
      handInstanceId: volley.instanceId,
    });
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[1].hp).toBe(0);
    expect(s.winner).toBe(0);
  });
});

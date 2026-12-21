import { describe, expect, it } from 'vitest';
import {
  EngineError,
  STARTING_HAND_SIZE,
  STARTING_HP,
  canEnterCombat,
  canSwitchStance,
  dispatch,
} from '..';
import {
  addCardToHand,
  advanceToTurn2Action,
  advanceToTurn3Action,
  createTestGame,
  placeUnitOnField,
} from './testUtils';

describe('Turn Structure, Restrictions, Deployments, Stance Locking & Win Conditions', () => {
  it('starts with 4000 HP, 4-card hands, and skips Turn-1 Draw & Combat for Player 0', () => {
    const state = createTestGame();

    expect(state.turnNumber).toBe(1);
    expect(state.activePlayer).toBe(0);
    expect(state.phase).toBe('ACTION');
    expect(state.players[0].hp).toBe(STARTING_HP);
    expect(state.players[1].hp).toBe(STARTING_HP);
    expect(state.players[0].hand.length).toBe(STARTING_HAND_SIZE);
    expect(state.players[1].hand.length).toBe(STARTING_HAND_SIZE);
    expect(state.players[0].reserveZone.length).toBe(16);
    expect(state.players[1].reserveZone.length).toBe(16);

    // Turn-1 player cannot enter Combat Phase
    expect(canEnterCombat(state, 0)).toBe(false);
    expect(() =>
      dispatch(state, { type: 'ENTER_COMBAT', playerId: 0 }),
    ).toThrowError(EngineError);

    // Turn 2: Player 1 starts in DRAW phase, draws 5th card, and CAN enter Combat
    const turn2Draw = dispatch(state, { type: 'END_TURN', playerId: 0 });
    expect(turn2Draw.turnNumber).toBe(2);
    expect(turn2Draw.activePlayer).toBe(1);
    expect(turn2Draw.phase).toBe('DRAW');

    const turn2Action = dispatch(turn2Draw, { type: 'DRAW_CARD', playerId: 1 });
    expect(turn2Action.phase).toBe('ACTION');
    expect(turn2Action.players[1].hand.length).toBe(5);
    expect(canEnterCombat(turn2Action, 1)).toBe(true);

    const turn2Combat = dispatch(turn2Action, {
      type: 'ENTER_COMBAT',
      playerId: 1,
    });
    expect(turn2Combat.phase).toBe('COMBAT');

    // No Main Phase 2: from COMBAT, player cannot deploy units, only attack or END_TURN
    expect(() =>
      dispatch(turn2Combat, {
        type: 'DEPLOY_UNIT',
        playerId: 1,
        handInstanceId: turn2Combat.players[1].hand[0].instanceId,
        slot: 0,
      }),
    ).toThrowError(EngineError);
  });

  it('enforces shared 1-per-turn Standard Deployment across Deploy, Conceal, and Promote', () => {
    let s = createTestGame();
    const c1 = addCardToHand(s, 0, 'CT-01');
    s = c1.state;
    const c2 = addCardToHand(s, 0, 'CT-03');
    s = c2.state;
    const boss = addCardToHand(s, 0, 'CT-08'); // Lv 6
    s = boss.state;

    // 1. Deploy uses the Standard Deployment
    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: c1.instanceId,
      slot: 0,
    });
    expect(s.standardDeploymentUsedThisTurn).toBe(true);

    // Cannot Conceal on the same turn
    expect(() =>
      dispatch(s, {
        type: 'CONCEAL_UNIT',
        playerId: 0,
        handInstanceId: c2.instanceId,
        slot: 1,
      }),
    ).toThrowError(EngineError);

    // Cannot Promote on the same turn
    expect(() =>
      dispatch(s, {
        type: 'PROMOTE_UNIT',
        playerId: 0,
        handInstanceId: boss.instanceId,
        sacrificeSlots: [0],
        targetSlot: 0,
      }),
    ).toThrowError(EngineError);

    // Next turn (Turn 3), Player 0 can Promote Lv 6 Bastion Ironclad by sacrificing 1 unit
    s = advanceToTurn3Action(s);
    s = dispatch(s, {
      type: 'PROMOTE_UNIT',
      playerId: 0,
      handInstanceId: boss.instanceId,
      sacrificeSlots: [0],
      targetSlot: 0,
    });
    expect(s.players[0].deploymentZones[0]?.instance.cardId).toBe('CT-08');
    expect(s.players[0].fallenZone.some((c) => c.cardId === 'CT-01')).toBe(true);
    expect(s.standardDeploymentUsedThisTurn).toBe(true);
  });

  it('requires 2 sacrifices for Lv 7+ Promotion and allows vacating a full 3-unit board', () => {
    let s = createTestGame();
    s = placeUnitOnField(s, 0, 0, 'CT-01').state;
    s = placeUnitOnField(s, 0, 1, 'CT-02').state;
    s = placeUnitOnField(s, 0, 2, 'CT-03').state;
    const ace = addCardToHand(s, 0, 'CT-09'); // Leviathan's Chosen, Lv 7
    s = ace.state;

    // Cannot free-deploy Lv 7
    expect(() =>
      dispatch(s, {
        type: 'DEPLOY_UNIT',
        playerId: 0,
        handInstanceId: ace.instanceId,
        slot: 0,
      }),
    ).toThrowError(EngineError);

    // 1 sacrifice is insufficient for Lv 7
    expect(() =>
      dispatch(s, {
        type: 'PROMOTE_UNIT',
        playerId: 0,
        handInstanceId: ace.instanceId,
        sacrificeSlots: [0],
        targetSlot: 0,
      }),
    ).toThrowError(EngineError);

    // 2 sacrifices on a full board succeeds when targeting one of the vacated slots
    s = dispatch(s, {
      type: 'PROMOTE_UNIT',
      playerId: 0,
      handInstanceId: ace.instanceId,
      sacrificeSlots: [0, 1],
      targetSlot: 1,
    });
    expect(s.players[0].deploymentZones[0]).toBeNull();
    expect(s.players[0].deploymentZones[1]?.instance.cardId).toBe('CT-09');
    expect(s.players[0].deploymentZones[2]?.instance.cardId).toBe('CT-03');
  });

  it('enforces stance locking on entry turn and once-per-turn manual stance change afterwards', () => {
    let s = createTestGame();
    const u = addCardToHand(s, 0, 'CT-01');
    s = u.state;

    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: u.instanceId,
      slot: 0,
    });

    // Cannot switch stance on the turn it entered
    expect(canSwitchStance(s, 0, 0)).toBe(false);
    expect(() =>
      dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 }),
    ).toThrowError(EngineError);

    // On Turn 3, can switch ATTACK -> DEFENSE once, then locked for remainder of turn
    s = advanceToTurn3Action(s);
    expect(canSwitchStance(s, 0, 0)).toBe(true);
    s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
    expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
    expect(canSwitchStance(s, 0, 0)).toBe(false);
    expect(() =>
      dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 }),
    ).toThrowError(EngineError);
  });

  it('allows manually switching a Concealed unit flipped by enemy combat (Step 3) to Attack next turn without re-triggering On Reveal', () => {
    // Turn 1: P1 Conceals Sunken Oracle (CT-05, Water 800/1500, On Reveal) in slot 0
    let s = createTestGame();
    const oracle = addCardToHand(s, 0, 'CT-05');
    s = oracle.state;
    s = dispatch(s, {
      type: 'CONCEAL_UNIT',
      playerId: 0,
      handInstanceId: oracle.instanceId,
      slot: 0,
    });
    expect(s.players[0].deploymentZones[0]?.enteredTurn).toBe(1);
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(false);
    expect(canSwitchStance(s, 0, 0)).toBe(false);

    // Turn 2: P2 deploys weaker Ember Imp (EG-05, Fire 1100/800) and attacks P1's Concealed Sunken Oracle
    s = advanceToTurn2Action(s);
    const imp = addCardToHand(s, 1, 'EG-05');
    s = imp.state;
    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 1,
      handInstanceId: imp.instanceId,
      slot: 0,
    });
    s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
    s = dispatch(s, {
      type: 'DECLARE_ATTACK',
      playerId: 1,
      attackerSlot: 0,
      targetSlot: 0,
    });

    // Combat Step 3 flipped Sunken Oracle face-up into Defense Stance without touching enteredTurn or stanceChangedThisTurn,
    // and Step 4 paused on Sunken Oracle's On Reveal discard prompt.
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
    expect(s.players[0].deploymentZones[0]?.enteredTurn).toBe(1);
    expect(s.players[0].deploymentZones[0]?.stanceChangedThisTurn).toBe(false);
    expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');

    // Resolve Sunken Oracle's On Reveal discard -> combat resumes -> Sunken Oracle survives (2000 Fortify DEF > 1100 ATK)
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [s.players[0].hand[0].instanceId],
    });
    expect(s.combat).toBeNull();
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
    expect(s.players[0].deploymentZones[0]?.enteredTurn).toBe(1);

    // Turn 3: P1 enters Action Phase -> SWITCH_STANCE to Attack must be legal and MUST NOT re-trigger On Reveal
    s = dispatch(s, { type: 'END_TURN', playerId: 1 });
    s = dispatch(s, { type: 'DRAW_CARD', playerId: 0 });
    expect(s.turnNumber).toBe(3);
    expect(s.activePlayer).toBe(0);
    expect(s.phase).toBe('ACTION');
    expect(canSwitchStance(s, 0, 0)).toBe(true);

    const handCountBefore = s.players[0].hand.length;
    const reserveCountBefore = s.players[0].reserveZone.length;
    const logLenBefore = s.log.length;

    s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
    const newEvents = s.log.slice(logLenBefore);

    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.players[0].deploymentZones[0]?.stance).toBe('ATTACK');
    expect(s.players[0].deploymentZones[0]?.stanceChangedThisTurn).toBe(true);
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[0].hand.length).toBe(handCountBefore);
    expect(s.players[0].reserveZone.length).toBe(reserveCountBefore);
    expect(newEvents.some((e) => e.type === 'STANCE_SWITCHED')).toBe(true);
    expect(newEvents.some((e) => e.type === 'EFFECT_TRIGGERED')).toBe(false);
    expect(newEvents.some((e) => e.type === 'UNIT_FLIPPED_MANUAL')).toBe(false);

    // Cannot manually switch back to Defense on the same turn
    expect(canSwitchStance(s, 0, 0)).toBe(false);
    expect(() =>
      dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 }),
    ).toThrowError(EngineError);
  });

  it('prevents manually switching back to Defense on the same turn after manually flipping a Concealed unit', () => {
    // Turn 1: P1 Conceals Sunken Oracle (CT-05) in slot 0
    let s = createTestGame();
    const oracle = addCardToHand(s, 0, 'CT-05');
    s = oracle.state;
    s = dispatch(s, {
      type: 'CONCEAL_UNIT',
      playerId: 0,
      handInstanceId: oracle.instanceId,
      slot: 0,
    });

    // Advance cleanly to Turn 3 Action Phase without combat
    s = advanceToTurn3Action(s);
    expect(canSwitchStance(s, 0, 0)).toBe(true);

    // P1 manually flips Sunken Oracle face-up into Attack Stance -> triggers On Reveal
    s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
    expect(s.players[0].deploymentZones[0]?.faceUp).toBe(true);
    expect(s.players[0].deploymentZones[0]?.stance).toBe('ATTACK');
    expect(s.players[0].deploymentZones[0]?.stanceChangedThisTurn).toBe(true);
    expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');

    // Resolve On Reveal discard
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [s.players[0].hand[0].instanceId],
    });
    expect(s.pendingPrompt).toBeNull();

    // Negative check: cannot switch back to Defense on Turn 3
    expect(canSwitchStance(s, 0, 0)).toBe(false);
    try {
      dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
      expect.unreachable('Expected EngineError for second manual stance switch');
    } catch (err) {
      expect(err).toBeInstanceOf(EngineError);
      expect((err as EngineError).code).toBe('STANCE_ALREADY_CHANGED');
    }
  });

  it('blocks manual stance change if a unit already declared an attack this turn, and allows switching back after a card-effect stance shift', () => {
    // Part A: Card effect (Stonecall Shaman) switching enemy unit to Defense on Turn 2 does NOT block P1 switching back on Turn 3
    let s = createTestGame();
    const pikeman = addCardToHand(s, 0, 'CT-01');
    s = pikeman.state;
    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 0,
      handInstanceId: pikeman.instanceId,
      slot: 0,
    });
    s = advanceToTurn2Action(s);
    const shaman = addCardToHand(s, 1, 'CT-06'); // Stonecall Shaman
    s = shaman.state;
    s = dispatch(s, {
      type: 'DEPLOY_UNIT',
      playerId: 1,
      handInstanceId: shaman.instanceId,
      slot: 0,
    });
    s = dispatch(s, { type: 'RESOLVE_PROMPT', playerId: 1, selectedSlot: 0 });
    expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
    expect(s.players[0].deploymentZones[0]?.stanceChangedThisTurn).toBe(false);

    // Turn 3: P1 can manually switch Tideguard Pikeman back to Attack Stance
    s = dispatch(s, { type: 'END_TURN', playerId: 1 });
    s = dispatch(s, { type: 'DRAW_CARD', playerId: 0 });
    expect(canSwitchStance(s, 0, 0)).toBe(true);
    s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
    expect(s.players[0].deploymentZones[0]?.stance).toBe('ATTACK');

    // Part B: Direct check of the 3rd Duel Links restriction (hasAttackedThisTurn blocks manual stance change)
    const attackedState = structuredClone(s);
    attackedState.players[0].deploymentZones[0]!.stanceChangedThisTurn = false;
    attackedState.players[0].deploymentZones[0]!.hasAttackedThisTurn = true;
    expect(canSwitchStance(attackedState, 0, 0)).toBe(false);
    try {
      dispatch(attackedState, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
      expect.unreachable('Expected EngineError when hasAttackedThisTurn is true');
    } catch (err) {
      expect(err).toBeInstanceOf(EngineError);
      expect((err as EngineError).code).toBe('STANCE_LOCKED_ATTACKED');
    }
  });

  it('enforces End Phase 6-card hand size limit with discard prompt', () => {
    let s = createTestGame();
    // Player 0 starts with 4 cards; add 4 more -> 8 cards (2 excess)
    for (let i = 0; i < 4; i += 1) {
      s = addCardToHand(s, 0, 'CT-04').state;
    }
    expect(s.players[0].hand.length).toBe(8);

    s = dispatch(s, { type: 'END_TURN', playerId: 0 });
    expect(s.phase).toBe('END');
    expect(s.pendingPrompt).toEqual({
      type: 'SELECT_DISCARD',
      playerId: 0,
      target: 'self',
      targetPlayerId: 0,
      revealHandBeforePick: false,
      count: 2,
      reason: 'END_PHASE_HAND_LIMIT',
      sourceCardName: undefined,
    });

    const toDiscard = [
      s.players[0].hand[0].instanceId,
      s.players[0].hand[1].instanceId,
    ];
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: toDiscard,
    });

    expect(s.pendingPrompt).toBeNull();
    expect(s.players[0].hand.length).toBe(6);
    expect(s.players[0].fallenZone.length).toBe(2);
    expect(s.turnNumber).toBe(2);
    expect(s.activePlayer).toBe(1);
    expect(s.phase).toBe('DRAW');
  });

  it('detects Deck-Out loss when drawing from an empty Reserve Zone', () => {
    let s = createTestGame();
    s = dispatch(s, { type: 'END_TURN', playerId: 0 });
    const emptyDeckState = structuredClone(s);
    emptyDeckState.players[1].reserveZone = [];

    const afterDraw = dispatch(emptyDeckState, {
      type: 'DRAW_CARD',
      playerId: 1,
    });
    expect(afterDraw.winner).toBe(0);
    expect(afterDraw.winReason).toBe('DECK_OUT');
  });

  it('preserves strict immutability across dispatches', () => {
    const initial = createTestGame();
    const snapshot = JSON.stringify(initial);

    const next = advanceToTurn2Action(initial);
    expect(JSON.stringify(initial)).toBe(snapshot);
    expect(next.turnNumber).toBe(2);
  });
});

import { describe, expect, it } from 'vitest';
import {
  EngineError,
  dispatch,
  getDiscardPromptView,
  triggerDiscardEffect,
} from '..';
import { createTestGame } from './testUtils';

describe('Structured Discard Resolution Rules', () => {
  it('Own Hand Discard (target: "self"): exposes own hand face-up and moves chosen card(s) to own Fallen Zone', () => {
    const initial = createTestGame();
    const p0HandBefore = initial.players[0].hand.length;
    const chosen = initial.players[0].hand[0];

    let s = triggerDiscardEffect(initial, {
      actorPlayerId: 0,
      target: 'self',
      count: 1,
      sourceCardName: 'Test Self Discard',
    });

    expect(s.pendingPrompt).toEqual({
      type: 'SELECT_DISCARD',
      playerId: 0,
      target: 'self',
      targetPlayerId: 0,
      revealHandBeforePick: false,
      count: 1,
      reason: 'CARD_EFFECT',
      sourceCardName: 'Test Self Discard',
    });

    // Own hand is always face-up to the acting player
    const view = getDiscardPromptView(s);
    expect(view).not.toBeNull();
    expect(view!.length).toBe(p0HandBefore);
    expect(view!.every((c) => c.faceUp && c.cardId !== null)).toBe(true);

    // Rejects picking an opponent's card when target is 'self'
    expect(() =>
      dispatch(s, {
        type: 'RESOLVE_PROMPT',
        playerId: 0,
        selectedInstanceIds: [s.players[1].hand[0].instanceId],
      }),
    ).toThrowError(EngineError);

    // Resolving moves selected card from P0 hand -> P0 Fallen Zone
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [chosen.instanceId],
    });

    expect(s.pendingPrompt).toBeNull();
    expect(s.players[0].hand.length).toBe(p0HandBefore - 1);
    expect(
      s.players[0].fallenZone.some((c) => c.instanceId === chosen.instanceId),
    ).toBe(true);
    expect(s.players[1].fallenZone.length).toBe(0);

    const discardEv = s.log.find((ev) => ev.type === 'CARD_DISCARDED');
    expect(discardEv?.details?.target).toBe('self');
    expect(discardEv?.details?.blindReveal).toBe(false);
  });

  it('Opponent Hand Discard — Blind (target: "opponent", revealHandBeforePick defaults to false): hides cards before pick, then reveals chosen card to both players and moves to opponent Fallen Zone', () => {
    const initial = createTestGame();
    const p1HandBefore = initial.players[1].hand.length;
    const targetCard = initial.players[1].hand[1];

    // Omit revealHandBeforePick to verify default false behavior
    let s = triggerDiscardEffect(initial, {
      actorPlayerId: 0,
      target: 'opponent',
      count: 1,
      sourceCardName: 'Mind Snare',
    });

    expect(s.pendingPrompt).toEqual({
      type: 'SELECT_DISCARD',
      playerId: 0,
      target: 'opponent',
      targetPlayerId: 1,
      revealHandBeforePick: false,
      count: 1,
      reason: 'CARD_EFFECT',
      sourceCardName: 'Mind Snare',
    });

    // Blind mode: every card in opponent's hand MUST be face-down with cardId hidden (null)
    const view = getDiscardPromptView(s);
    expect(view).not.toBeNull();
    expect(view!.length).toBe(p1HandBefore);
    expect(view!.every((c) => c.faceUp === false && c.cardId === null)).toBe(
      true,
    );

    // Acting player (P0) blindly selects the hidden instanceId
    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [targetCard.instanceId],
    });

    expect(s.pendingPrompt).toBeNull();
    // Opponent (P1) lost the card to P1's Fallen Zone; P0's hand/Fallen untouched
    expect(s.players[1].hand.length).toBe(p1HandBefore - 1);
    expect(
      s.players[1].fallenZone.some(
        (c) => c.instanceId === targetCard.instanceId,
      ),
    ).toBe(true);
    expect(s.players[0].fallenZone.length).toBe(0);

    // Event flags blindReveal: true and exposes the chosen cardId & cardName for the reveal banner/modal
    const discardEv = s.log.find((ev) => ev.type === 'CARD_DISCARDED');
    expect(discardEv?.details?.target).toBe('opponent');
    expect(discardEv?.details?.targetPlayerId).toBe(1);
    expect(discardEv?.details?.revealHandBeforePick).toBe(false);
    expect(discardEv?.details?.blindReveal).toBe(true);
    expect(discardEv?.details?.cardId).toBe(targetCard.cardId);
    expect(typeof discardEv?.details?.cardName).toBe('string');
  });

  it('Opponent Hand Discard — Revealed (target: "opponent", revealHandBeforePick: true): exposes full opponent hand face-up before pick and moves chosen card(s) to opponent Fallen Zone', () => {
    const initial = createTestGame();
    const p1HandBefore = initial.players[1].hand.length;
    const chosen1 = initial.players[1].hand[0];
    const chosen2 = initial.players[1].hand[2];

    let s = triggerDiscardEffect(initial, {
      actorPlayerId: 0,
      target: 'opponent',
      count: 2,
      revealHandBeforePick: true,
      sourceCardName: 'Oracle Sight',
    });

    expect(s.pendingPrompt).toEqual({
      type: 'SELECT_DISCARD',
      playerId: 0,
      target: 'opponent',
      targetPlayerId: 1,
      revealHandBeforePick: true,
      count: 2,
      reason: 'CARD_EFFECT',
      sourceCardName: 'Oracle Sight',
    });

    // Revealed mode: full opponent hand is exposed face-up with real cardIds
    const view = getDiscardPromptView(s);
    expect(view).not.toBeNull();
    expect(view!.length).toBe(p1HandBefore);
    expect(view!.every((c) => c.faceUp === true && c.cardId !== null)).toBe(
      true,
    );
    expect(view!.map((c) => c.cardId)).toEqual(
      initial.players[1].hand.map((c) => c.cardId),
    );

    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [chosen1.instanceId, chosen2.instanceId],
    });

    expect(s.pendingPrompt).toBeNull();
    expect(s.players[1].hand.length).toBe(p1HandBefore - 2);
    expect(
      s.players[1].fallenZone.some((c) => c.instanceId === chosen1.instanceId),
    ).toBe(true);
    expect(
      s.players[1].fallenZone.some((c) => c.instanceId === chosen2.instanceId),
    ).toBe(true);

    const discardEvents = s.log.filter((ev) => ev.type === 'CARD_DISCARDED');
    expect(discardEvents.length).toBe(2);
    expect(
      discardEvents.every(
        (ev) =>
          ev.details?.target === 'opponent' &&
          ev.details?.revealHandBeforePick === true &&
          ev.details?.blindReveal === false,
      ),
    ).toBe(true);
  });

  it('Empty Hand Edge Case: resolves cleanly as a no-op for self, blind opponent, and revealed opponent discards', () => {
    const emptyBoth = createTestGame();
    emptyBoth.players[0].hand = [];
    emptyBoth.players[1].hand = [];

    // 1. Self empty hand -> no-op
    const sSelf = triggerDiscardEffect(emptyBoth, {
      actorPlayerId: 0,
      target: 'self',
      count: 1,
      sourceCardName: 'Empty Self Test',
    });
    expect(sSelf.pendingPrompt).toBeNull();
    expect(getDiscardPromptView(sSelf)).toBeNull();
    expect(sSelf.log.some((ev) => ev.type === 'DISCARD_NOOP')).toBe(true);

    // 2. Opponent empty hand (blind) -> no-op
    const sOppBlind = triggerDiscardEffect(emptyBoth, {
      actorPlayerId: 0,
      target: 'opponent',
      count: 1,
      revealHandBeforePick: false,
      sourceCardName: 'Empty Blind Test',
    });
    expect(sOppBlind.pendingPrompt).toBeNull();
    expect(sOppBlind.log.some((ev) => ev.type === 'DISCARD_NOOP')).toBe(true);

    // 3. Opponent empty hand (revealed) -> no-op
    const sOppRev = triggerDiscardEffect(emptyBoth, {
      actorPlayerId: 0,
      target: 'opponent',
      count: 2,
      revealHandBeforePick: true,
      sourceCardName: 'Empty Revealed Test',
    });
    expect(sOppRev.pendingPrompt).toBeNull();
    expect(sOppRev.log.some((ev) => ev.type === 'DISCARD_NOOP')).toBe(true);
  });

  it('clamps discard count when target hand holds fewer cards than requested', () => {
    const base = createTestGame();
    base.players[1].hand = [base.players[1].hand[0]]; // Only 1 card left

    let s = triggerDiscardEffect(base, {
      actorPlayerId: 0,
      target: 'opponent',
      count: 3,
      revealHandBeforePick: false,
      sourceCardName: 'Hand Crush',
    });

    expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');
    if (s.pendingPrompt?.type === 'SELECT_DISCARD') {
      expect(s.pendingPrompt.count).toBe(1);
    }

    s = dispatch(s, {
      type: 'RESOLVE_PROMPT',
      playerId: 0,
      selectedInstanceIds: [base.players[1].hand[0].instanceId],
    });
    expect(s.pendingPrompt).toBeNull();
    expect(s.players[1].hand.length).toBe(0);
    expect(s.players[1].fallenZone.length).toBe(1);
  });
});

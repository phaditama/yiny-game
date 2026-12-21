import { describe, expect, it } from 'vitest';
import {
  createGame,
  dispatch,
  triggerDiscardEffect,
  type GameState,
  type PlayerId,
} from '../../engine';
import {
  addCardToHand,
  advanceToTurn2Action,
  advanceToTurn3Action,
  createTestGame,
  placeSetTrap,
  placeUnitOnField,
} from '../../engine/__tests__/testUtils';
import {
  chooseBotAction,
  decideBotActionFromView,
  sanitizeGameStateForPlayer,
} from '../index';

describe('Scripted AI Bot (Milestone 1D)', () => {
  describe('(a) Strict Anti-Cheat Sanitization', () => {
    it('strips opponent hand card IDs, Reserve Zone cards, Concealed units, and Set Traps', () => {
      let s = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-05', {
        stance: 'DEFENSE',
        faceUp: false,
      }).state;
      s = placeSetTrap(s, 0, 0, 'CT-14', 0).state;
      s = placeUnitOnField(s, 0, 1, 'CT-01', {
        stance: 'ATTACK',
        faceUp: true,
      }).state;

      const viewForP1 = sanitizeGameStateForPlayer(s, 1);

      // Opponent (P0) hand must have cardId: null for every card
      expect(viewForP1.players[0].hand.length).toBeGreaterThan(0);
      expect(viewForP1.players[0].hand.every((c) => c.cardId === null)).toBe(
        true,
      );

      // Opponent (P0) Reserve Zone exposes count only, never card IDs
      expect(viewForP1.players[0].reserveCount).toBe(
        s.players[0].reserveZone.length,
      );
      expect(viewForP1.players[0].searchableReserveCards).toBeNull();

      // Opponent (P0) Evolution Zone exposes count only, with cardId: null (Finding #10)
      expect(viewForP1.players[0].evolutionCount).toBe(
        s.players[0].evolutionZone.length,
      );
      expect(
        viewForP1.players[0].evolutionZone.every((c) => c.cardId === null),
      ).toBe(true);
      // AI's own Evolution Zone IS visible
      expect(
        viewForP1.players[1].evolutionZone.every((c) => c.cardId !== null),
      ).toBe(true);

      // Opponent Concealed unit is completely hidden (cardId: null, stats: null, revealedStats: null)
      const concealed = viewForP1.players[0].deploymentZones[0]!;
      expect(concealed.faceUp).toBe(false);
      expect(concealed.instance.cardId).toBeNull();
      expect(concealed.stats).toBeNull();
      expect(concealed.revealedStats).toBeNull();

      // Opponent face-up unit IS visible
      const visible = viewForP1.players[0].deploymentZones[1]!;
      expect(visible.faceUp).toBe(true);
      expect(visible.instance.cardId).toBe('CT-01');
      expect(visible.stats?.atk).toBe(1800);

      // Opponent face-down Set Trap is completely hidden
      const setTrap = viewForP1.players[0].strategyZones[0]!;
      expect(setTrap.faceUp).toBe(false);
      expect(setTrap.instance.cardId).toBeNull();

      // AI's OWN hand IS visible
      expect(viewForP1.players[1].hand.every((c) => c.cardId !== null)).toBe(
        true,
      );
    });

    it('produces identical decisions regardless of hidden opponent Concealed/Trap/Hand card identities', () => {
      let sA = createTestGame();
      sA = placeUnitOnField(sA, 0, 0, 'CT-03', {
        stance: 'DEFENSE',
        faceUp: false,
      }).state; // Mossback 2000 DEF
      sA = placeSetTrap(sA, 0, 0, 'CT-14', 0).state; // Quagmire Pit
      sA = placeUnitOnField(sA, 1, 0, 'EG-01', { stance: 'ATTACK' }).state; // 1850 ATK
      sA = advanceToTurn2Action(sA);
      sA = dispatch(sA, { type: 'ENTER_COMBAT', playerId: 1 });

      // Identical visible board, but completely different hidden opponent cards!
      const sB = structuredClone(sA);
      sB.players[0].deploymentZones[0]!.instance.cardId = 'CT-07'; // 900 DEF instead of 2000 DEF
      sB.players[0].strategyZones[0]!.instance.cardId = 'EG-14'; // Blazing Ambush instead of Quagmire Pit
      sB.players[0].hand[0].cardId = 'CT-09';

      const actionA = chooseBotAction(sA, 1);
      const actionB = chooseBotAction(sB, 1);
      expect(actionA).toEqual(actionB);
    });
  });

  describe('(b) Break, Fortify & Open Flank Tactical Combat Heuristics', () => {
    it('exploits Break (+300 ATK + Piercing) over neutral targets', () => {
      // AI (P0) has Tideguard Pikeman (Water, 1800 ATK)
      // Enemy (P1) has Ashen Shieldbearer (Fire, 1900 DEF, Defense) & Mossback Tortoisekin (Earth, 2000 DEF, Defense)
      // Against Fire: Water > Fire -> Break (+300 = 2100 ATK + Piercing -> defeats Fire & deals 200 damage!)
      // Against Earth: Earth > Water -> Fortify (+500 = 2500 DEF -> suicidal recoil!)
      let s = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-01', { stance: 'ATTACK' }).state;
      s = placeUnitOnField(s, 1, 0, 'CT-03', { stance: 'DEFENSE' }).state; // Earth 2000 DEF
      s = placeUnitOnField(s, 1, 1, 'EG-03', { stance: 'DEFENSE' }).state; // Fire 1900 DEF
      s = advanceToTurn3Action(s);
      s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });

      const action = chooseBotAction(s, 0);
      expect(action).toEqual({
        type: 'DECLARE_ATTACK',
        playerId: 0,
        attackerSlot: 0,
        targetSlot: 1, // Breaks Fire instead of slamming into Fortified Earth!
      });
    });

    it('avoids suicidal attacks into Fortified Defense walls', () => {
      // AI (P1) has Tideguard Pikeman (Water, 1800 ATK)
      // Enemy (P0) has ONLY Mossback Tortoisekin (Earth, 2000 DEF -> 2500 with Fortify!)
      let s = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-03', { stance: 'DEFENSE' }).state;
      s = placeUnitOnField(s, 1, 0, 'CT-01', { stance: 'ATTACK' }).state;
      s = advanceToTurn2Action(s);
      s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

      // Must NOT attack into Fortify wall; ends turn instead
      const action = chooseBotAction(s, 1);
      expect(action).toEqual({ type: 'END_TURN', playerId: 1 });
    });

    it('switches an elementally advantaged unit into Defense Stance during Action Phase to trigger Fortify (+500 DEF)', () => {
      // AI (P1) has Silverfin Archer (Water, 1400 ATK / 1200 DEF) in Attack Stance (entered Turn 0)
      // Enemy (P0) has Cinderblade Vanguard (Fire, 1850 ATK) in Attack Stance
      // Wait: Water beats Fire! Against Fire (1850), Water in Attack Stance only has 1400+300=1700 ATK (can't beat 1850!),
      // and on Enemy's turn Fire attacks Water in Open Flank (1850 > 1400!).
      // Better Fortify case: AI (P1) has Craghorn Berserker (Earth, 1900 ATK / 1100 DEF) vs Tideguard? No, Mossback (Earth 900/2000) in Attack Stance vs Leviathan's Chosen (Water 2800)!
      // Actually: AI (P1) has Ashen Shieldbearer (Fire, 1000 ATK / 1900 DEF) in Attack Stance vs Stormcrest Warlord (Wind, 2400 ATK)!
      // In Attack Stance, Fire takes 1400 damage & dies; in Defense Stance, Fire > Wind triggers Fortify (+500 DEF = 2400 DEF) and SURVIVES!
      let s = createTestGame();
      s.players[1].hand = []; // Isolate stance decision
      s = placeUnitOnField(s, 0, 0, 'EG-08', { stance: 'ATTACK' }).state; // Wind 2400 ATK
      s = placeUnitOnField(s, 1, 0, 'EG-03', {
        stance: 'ATTACK',
        enteredTurn: 0,
      }).state; // Fire 1000 ATK / 1900 DEF -> 2400 DEF with Fortify!
      s = advanceToTurn2Action(s);
      s.players[1].hand = [];

      const action = chooseBotAction(s, 1);
      expect(action).toEqual({
        type: 'SWITCH_STANCE',
        playerId: 1,
        slot: 0,
      });
    });

    it('exploits Open Flank (no defender elemental bonus in Attack Stance)', () => {
      // AI (P1) has Solflare Seraph (Fire, 2900 ATK)
      // Enemy (P0) has Leviathan's Chosen (Water, 2800 ATK) in ATTACK Stance
      // Water beats Fire, BUT Attack Stance has Open Flank (0 bonus) => 2900 > 2800 win!
      let s = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-09', { stance: 'ATTACK' }).state;
      s = placeUnitOnField(s, 1, 0, 'EG-09', { stance: 'ATTACK' }).state;
      s = advanceToTurn2Action(s);
      s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });

      const action = chooseBotAction(s, 1);
      expect(action).toEqual({
        type: 'DECLARE_ATTACK',
        playerId: 1,
        attackerSlot: 0,
        targetSlot: 0,
      });
    });
  });

  describe('(c) Trap Clash, Evolution & Structured Discard Decisions', () => {
    it('activates Quagmire Pit / Aegis Rebuttal against dangerous threats and handles all 3 discard modes', () => {
      // 1. Blazing Ambush / Quagmire Pit vs 1900 ATK direct attack
      let s = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-02', { stance: 'ATTACK' }).state; // 1900 ATK
      s = placeSetTrap(s, 1, 0, 'EG-14', 0).state; // Blazing Ambush
      s = advanceToTurn3Action(s);
      s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 0 });
      s = dispatch(s, {
        type: 'DECLARE_ATTACK',
        playerId: 0,
        attackerSlot: 0,
        targetSlot: null,
      });
      expect(s.pendingPrompt?.type).toBe('CLASH_RESPONSE');
      const trapAction = chooseBotAction(s, 1);
      expect(trapAction).toEqual({
        type: 'ACTIVATE_TRAP',
        playerId: 1,
        strategySlot: 0,
      });

      // 2. Own Hand Discard -> discards lowest-value card (unplayable Lv 7 ace with empty field over Rite/beatstick)
      let dSelf = createTestGame();
      dSelf.players[0].hand = [];
      dSelf = addCardToHand(dSelf, 0, 'SH-01').state; // Rite of Convergence (high keep)
      const brick = addCardToHand(dSelf, 0, 'CT-09'); // Leviathan's Chosen Lv 7 with 0 units on board (brick!)
      dSelf = brick.state;
      dSelf = addCardToHand(dSelf, 0, 'CT-11').state; // Tidal Surge (high keep)
      dSelf = triggerDiscardEffect(dSelf, {
        actorPlayerId: 0,
        target: 'self',
        count: 1,
      });
      const selfPick = chooseBotAction(dSelf, 0);
      expect(selfPick).toEqual({
        type: 'RESOLVE_PROMPT',
        playerId: 0,
        selectedInstanceIds: [brick.instanceId],
      });

      // 3. Opponent Blind Discard -> picks a valid hidden opponent card without seeing cardIds
      let dBlind = createTestGame();
      dBlind = triggerDiscardEffect(dBlind, {
        actorPlayerId: 0,
        target: 'opponent',
        count: 1,
        revealHandBeforePick: false,
      });
      const blindView = sanitizeGameStateForPlayer(dBlind, 0);
      expect(blindView.players[1].hand.every((c) => c.cardId === null)).toBe(true);
      const blindPick = decideBotActionFromView(blindView);
      const afterBlind = dispatch(dBlind, blindPick);
      expect(afterBlind.pendingPrompt).toBeNull();
      expect(afterBlind.players[1].fallenZone.length).toBe(1);

      // 4. Opponent Revealed Discard -> picks highest-threat card (Rite of Convergence over Silverfin Archer)
      let dRev = createTestGame();
      dRev.players[1].hand = [];
      dRev = addCardToHand(dRev, 1, 'CT-04').state; // Silverfin Archer
      const highThreat = addCardToHand(dRev, 1, 'SH-01'); // Rite of Convergence (92 threat)
      dRev = highThreat.state;
      dRev = triggerDiscardEffect(dRev, {
        actorPlayerId: 0,
        target: 'opponent',
        count: 1,
        revealHandBeforePick: true,
      });
      const revPick = chooseBotAction(dRev, 0);
      expect(revPick).toEqual({
        type: 'RESOLVE_PROMPT',
        playerId: 0,
        selectedInstanceIds: [highThreat.instanceId],
      });
    });

    it('prioritizes Evolve with Rite of Convergence when holding valid materials', () => {
      let s = createTestGame();
      s.players[0].hand = [];
      s = addCardToHand(s, 0, 'CT-01').state; // Tideguard Pikeman
      s = addCardToHand(s, 0, 'CT-02').state; // Craghorn Berserker
      const rite = addCardToHand(s, 0, 'SH-01'); // Rite of Convergence
      s = rite.state;

      const action = chooseBotAction(s, 0);
      expect(action.type).toBe('ACTIVATE_SPELL');
      if (action.type === 'ACTIVATE_SPELL') {
        expect(action.handInstanceId).toBe(rite.instanceId);
        expect(action.evolutionInstanceId).toBe(
          s.players[0].evolutionZone[0].instanceId,
        );
      }

      const next = dispatch(s, action);
      expect(next.players[0].deploymentZones[0]?.instance.cardId).toBe('CT-E1');
    });

    it('Finding #9: selects a field material to vacate a slot when all 3 Deployment Zones are full', () => {
      let s = createTestGame();
      s.players[0].hand = [];
      // Full 3-unit board containing Tideguard Pikeman on slot 1
      s = placeUnitOnField(s, 0, 0, 'CT-03').state;
      s = placeUnitOnField(s, 0, 1, 'CT-01').state; // Tideguard Pikeman on field
      s = placeUnitOnField(s, 0, 2, 'CT-04').state;
      // Hand ALSO has Tideguard Pikeman + Craghorn Berserker + Rite of Convergence
      s = addCardToHand(s, 0, 'CT-01').state;
      s = addCardToHand(s, 0, 'CT-02').state;
      const rite = addCardToHand(s, 0, 'SH-01');
      s = rite.state;

      const action = chooseBotAction(s, 0);
      expect(action.type).toBe('ACTIVATE_SPELL');
      const next = dispatch(s, action);
      // Evolved Tidebreaker Colossus cleanly into vacated slot 1!
      expect(next.players[0].deploymentZones[1]?.instance.cardId).toBe('CT-E1');
    });

    it('Gap #7 & Finding #5: AI uses post-reveal Ongoing/Field stats for own Concealed unit and passes on Quagmire Pit when Bastion Ironclad survives', () => {
      // AI (P0) has Concealed Bastion Ironclad (Earth, 2000 DEF + 300 Ongoing on flip = 2300 DEF!)
      // Enemy (P1) attacks with Craghorn Berserker (Earth, 1900 ATK, Neutral)
      // Since Bastion Ironclad flips in Step 3/4 and survives with 2300 DEF > 1900 ATK, AI should PASS Quagmire Pit!
      let s = createTestGame();
      s = placeUnitOnField(s, 0, 0, 'CT-08', {
        stance: 'DEFENSE',
        faceUp: false,
      }).state;
      s = placeSetTrap(s, 0, 0, 'CT-14', 0).state; // Quagmire Pit
      s = placeUnitOnField(s, 1, 0, 'CT-02', { stance: 'ATTACK' }).state; // 1900 ATK
      s = advanceToTurn2Action(s);
      s = dispatch(s, { type: 'ENTER_COMBAT', playerId: 1 });
      s = dispatch(s, {
        type: 'DECLARE_ATTACK',
        playerId: 1,
        attackerSlot: 0,
        targetSlot: 0,
      });

      expect(s.pendingPrompt?.type).toBe('CLASH_RESPONSE');
      const action = chooseBotAction(s, 0);
      expect(action).toEqual({ type: 'PASS_CLASH', playerId: 0 });
    });

    it('Gap #7 & Finding #6: AI activates Aegis Rebuttal at 501–1099 HP to save a key unit from Tidal Surge and passes on low-impact spells', () => {
      // At 800 HP, opponent casts Tidal Surge targeting AI's key frontline unit (1850 ATK) -> AI counters!
      let sSave = createTestGame();
      sSave.players[1].hp = 800;
      sSave = placeUnitOnField(sSave, 1, 0, 'EG-01', { stance: 'ATTACK' }).state; // 1850 ATK / 1200 DEF
      sSave = placeSetTrap(sSave, 1, 0, 'SH-02', 0).state; // Aegis Rebuttal
      const surge = addCardToHand(sSave, 0, 'CT-11');
      sSave = surge.state;

      sSave = dispatch(sSave, {
        type: 'ACTIVATE_SPELL',
        playerId: 0,
        handInstanceId: surge.instanceId,
        targetSlot: 0,
      });
      expect(sSave.pendingPrompt?.type).toBe('CLASH_RESPONSE');
      expect(chooseBotAction(sSave, 1)).toEqual({
        type: 'ACTIVATE_TRAP',
        playerId: 1,
        strategySlot: 0,
      });

      // At 800 HP, opponent activates Sunken Bastion (non-lethal Field) -> AI conserves HP and passes!
      let sConserve = createTestGame();
      sConserve.players[1].hp = 800;
      sConserve = placeSetTrap(sConserve, 1, 0, 'SH-02', 0).state;
      const field = addCardToHand(sConserve, 0, 'CT-13');
      sConserve = field.state;
      sConserve = dispatch(sConserve, {
        type: 'ACTIVATE_DIVINE_INTERVENTION',
        playerId: 0,
        handInstanceId: field.instanceId,
      });
      expect(sConserve.pendingPrompt?.type).toBe('CLASH_RESPONSE');
      expect(chooseBotAction(sConserve, 1)).toEqual({
        type: 'PASS_CLASH',
        playerId: 1,
      });
    });
  });

  describe('(d) Full AI-vs-AI Simulated Matches', () => {
    it('completes 12 seeded AI-vs-AI matches cleanly with zero illegal actions or infinite loops', () => {
      const seeds = [1, 7, 13, 42, 99, 101, 256, 512, 777, 1337, 2026, 9999];
      let hpZeroWins = 0;
      let deckOutWins = 0;

      for (const seed of seeds) {
        const swapped = seed % 2 === 0;
        let state: GameState = createGame({
          player0Deck: swapped ? 'ember-and-gale' : 'citadel-and-tide',
          player1Deck: swapped ? 'citadel-and-tide' : 'ember-and-gale',
          seed,
          shuffle: true,
        });

        let steps = 0;
        const maxSteps = 600;

        while (state.winner === null && steps < maxSteps) {
          const actor: PlayerId =
            state.pendingPrompt?.playerId ?? state.activePlayer;
          const action = chooseBotAction(state, actor);
          // Every bot action MUST be legal and accepted by the engine without throwing!
          state = dispatch(state, action);
          steps += 1;
        }

        expect(state.winner).not.toBeNull();
        expect(steps).toBeLessThan(maxSteps);
        expect(['HP_ZERO', 'DECK_OUT']).toContain(state.winReason);

        if (state.winReason === 'HP_ZERO') hpZeroWins += 1;
        if (state.winReason === 'DECK_OUT') deckOutWins += 1;
      }

      // Sanity check: real combat victories are happening (not stalling into 100% Deck-Outs!)
      expect(hpZeroWins + deckOutWins).toBe(seeds.length);
      expect(hpZeroWins).toBeGreaterThanOrEqual(8);
    });
  });
});

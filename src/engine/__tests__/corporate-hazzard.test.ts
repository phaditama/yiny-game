import { afterEach, describe, expect, it } from 'vitest';
import { chooseBotAction } from '../../ai';
import {
  DEFAULT_UNIVERSE_ID,
  EFFECT_DATABASE,
  SHARED_CARDS,
  buildUniverseCardIndex,
  expandDeckList,
  getCardById,
  getStarterDeckById,
  getUniversePack,
  listUniversePacks,
  requireCardById,
  setActiveRuntimeUniverseId,
  withRuntimeCardIndex,
} from '../../data';
import {
  createGame,
  dispatch,
  generateEffectText,
  getEffectiveStats,
  validateCardDefinition,
  validateDeckList,
  validateEffectDefinition,
  type CardInstance,
  type DeployedUnit,
  type GameState,
  type PlayerId,
} from '../index';

const CH_ID = 'corporate-hazzard';

function getChIndex() {
  const pack = getUniversePack(CH_ID);
  if (!pack) throw new Error('corporate-hazzard pack not discovered');
  return buildUniverseCardIndex(pack, SHARED_CARDS);
}

function makeInst(
  state: GameState,
  owner: PlayerId,
  cardId: string,
): CardInstance {
  const id = `test-p${owner}-${state.nextEntityId++}`;
  return { instanceId: id, cardId, owner };
}

function makeUnit(
  state: GameState,
  owner: PlayerId,
  cardId: string,
  opts: {
    stance?: 'ATTACK' | 'DEFENSE';
    faceUp?: boolean;
    enteredTurn?: number;
  } = {},
): DeployedUnit {
  return {
    instance: makeInst(state, owner, cardId),
    stance: opts.stance ?? 'ATTACK',
    faceUp: opts.faceUp ?? true,
    enteredTurn: opts.enteredTurn ?? 1,
    stanceChangedThisTurn: false,
    hasAttackedThisTurn: false,
    attacksDeclaredThisTurn: 0,
    protectionUsedThisTurn: false,
    tempModifiers: [],
  };
}

function createChGame(seed = 4201): GameState {
  const pack = getUniversePack(CH_ID)!;
  const d0 = expandDeckList(pack.decks[0]);
  const d1 = expandDeckList(pack.decks[1]);
  return createGame({
    seed,
    shuffle: false,
    player0Name: pack.decks[0].name,
    player1Name: pack.decks[1].name,
    player0Deck: { universeId: CH_ID, ...d0 },
    player1Deck: { universeId: CH_ID, ...d1 },
  });
}

afterEach(() => {
  setActiveRuntimeUniverseId(DEFAULT_UNIVERSE_ID);
});

describe('Corporate Hazzard Universe Pack — Discovery, Schema & Decks', () => {
  it('auto-discovers corporate-hazzard alongside high-fantasy with valid manifest and skinOverrides', () => {
    const ids = listUniversePacks().map((p) => p.manifest.id);
    expect(ids).toContain('high-fantasy');
    expect(ids).toContain(CH_ID);

    const pack = getUniversePack(CH_ID)!;
    expect(pack.manifest.title).toBe('Corporate Hazzard');
    expect(pack.manifest.sharedPoolPolicy).toBe('WHITELIST');
    expect(pack.manifest.sharedCardIds).toEqual(['SH-01', 'SH-02']);
    expect(pack.cards.length).toBe(44);
    expect(pack.decks.length).toBe(2);

    const index = getChIndex();
    expect(index.pool.length).toBe(46); // 44 UNIVERSE + 2 SHARED
    expect(index.byIdOrPrintId.get('SH-01')?.name).toBe('Emergency Merger');
    expect(index.byIdOrPrintId.get('SH-02')?.name).toBe('Missing Hanko');
  });

  it('passes Blueprint effectValidator and cardValidator with 0 errors across all 44 cards and 36 effects', () => {
    const pack = getUniversePack(CH_ID)!;
    const index = getChIndex();

    const chEffects = Object.values(EFFECT_DATABASE).filter((e) =>
      e.id.startsWith('CH_EFF_'),
    );
    expect(chEffects.length).toBe(36);

    for (const eff of chEffects) {
      const res = validateEffectDefinition(eff);
      expect(res.errors, `Effect ${eff.id} errors`).toEqual([]);
      expect(eff.mode).toBe('BLOCK');
    }

    // Confirm boundUniverseId is set strictly on the 4 department/tag-bound effects
    const boundIds = chEffects
      .filter((e) => e.boundUniverseId === CH_ID)
      .map((e) => e.id)
      .sort();
    expect(boundIds).toEqual([
      'CH_EFF_CITY_HALL_BASEMENT',
      'CH_EFF_MIDNIGHT_SERVER_ROOM',
      'CH_EFF_OVERTIME_PAYROLL_DEPLOY',
      'CH_EFF_TEMP_ARCHIVIST_EXIT',
    ]);

    for (const card of pack.cards) {
      const res = validateCardDefinition(card, index.pool, EFFECT_DATABASE);
      expect(res.errors, `Card ${card.id} (${card.name}) errors`).toEqual([]);
      expect(card.imagePath).toBeUndefined();
    }
  });

  it('validates both starter decks (24 Reserve + 2 Evolution) and glossary prose generation', () => {
    const pack = getUniversePack(CH_ID)!;
    const index = getChIndex();
    const resolveCard = (id: string) => index.byIdOrPrintId.get(id);

    for (const deck of pack.decks) {
      const expanded = expandDeckList(deck);
      expect(expanded.reserveCardIds.length).toBe(24);
      expect(expanded.evolutionCardIds.length).toBe(2);
      const check = validateDeckList(
        { universeId: CH_ID, ...expanded },
        resolveCard,
      );
      expect(check.errors, `Deck ${deck.id} errors`).toEqual([]);
      expect(check.valid).toBe(true);
    }

    const redactText = generateEffectText(
      EFFECT_DATABASE.CH_EFF_CROSS_OUT_REDACTION,
      undefined,
      pack.glossary,
    );
    expect(redactText).toContain('Archive');

    const crashText = generateEffectText(
      EFFECT_DATABASE.CH_EFF_TOTAL_SERVER_CRASH,
      undefined,
      pack.glossary,
    );
    expect(crashText).toContain('Dismiss');

    const taxText = generateEffectText(
      EFFECT_DATABASE.CH_EFF_TAX_AUDIT_CHIEF_ONGOING,
      undefined,
      pack.glossary,
    );
    expect(taxText).toContain('Branch Lead');
    expect(taxText).toContain('Red Tape');
  });

  it('syncs active runtime universe cleanly for engine, AI, and starter deck lookups', () => {
    setActiveRuntimeUniverseId(CH_ID);
    expect(getCardById('CH-D1-01')?.name).toBe('Bank Teller');
    expect(requireCardById('SH-01').name).toBe('Emergency Merger');
    expect(getStarterDeckById('vault-and-red-tape').name).toBe('Vault & Red Tape');

    const state = createGame({
      seed: 101,
      player0Deck: 'vault-and-red-tape',
      player1Deck: 'overtime-and-outage',
    });
    expect(state.players[0].hand.length).toBe(4);
    expect(state.players[0].reserveZone.length).toBe(20);
    expect(state.players[0].evolutionZone.length).toBe(2);

    const aiAction = chooseBotAction(state, 0);
    expect(() => dispatch(state, aiAction)).not.toThrow();
  });
});

describe('Corporate Hazzard — Multi-Seed AI vs AI Full Match Stability', () => {
  it('terminates cleanly across 5 deterministic seeds with 0 illegal actions or infinite loops', () => {
    const index = getChIndex();
    const seeds = [4201, 4202, 4203, 4204, 4205];

    withRuntimeCardIndex(index, () => {
      for (const seed of seeds) {
        const pack = getUniversePack(CH_ID)!;
        const d0 = expandDeckList(pack.decks[0]);
        const d1 = expandDeckList(pack.decks[1]);
        let state = createGame({
          seed,
          shuffle: true,
          player0Name: pack.decks[0].name,
          player1Name: pack.decks[1].name,
          player0Deck: { universeId: CH_ID, ...d0 },
          player1Deck: { universeId: CH_ID, ...d1 },
        });

        let steps = 0;
        while (state.winner === null && state.turnNumber <= 120 && steps < 900) {
          const actor = state.pendingPrompt?.playerId ?? state.activePlayer;
          const action = chooseBotAction(state, actor);
          state = dispatch(state, action);
          steps += 1;
        }

        expect(state.winner, `Seed ${seed} failed to conclude`).not.toBeNull();
        expect(steps).toBeLessThan(900);
      }
    });
  });
});

describe('Corporate Hazzard — Targeted ER-xx Card Resolutions', () => {
  it('resolves Deck 1 Specialists & Spells (CH-D1-05..18, CH-D1-E2)', () => {
    const index = getChIndex();
    withRuntimeCardIndex(index, () => {
      // CH-D1-05 (ER-10 EXILE_FROM_DISCARD on Reveal)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-05', {
          stance: 'DEFENSE',
          faceUp: false,
          enteredTurn: 1,
        });
        const f1 = makeInst(s, 1, 'CH-D2-01');
        const f2 = makeInst(s, 1, 'CH-D2-02');
        s.players[1].fallenZone.push(f1, f2);
        s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
        expect(s.pendingPrompt?.type).toBe('SELECT_FALLEN_CARD');
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [f1.instanceId, f2.instanceId],
        });
        expect(s.players[1].fallenZone.length).toBe(0);
        expect(s.players[1].voidZone.length).toBe(2);
      }

      // CH-D1-06 (ER-25/31 BLIND DISCARD on Deploy)
      {
        let s = createChGame();
        const inst = makeInst(s, 0, 'CH-D1-06');
        s.players[0].hand.push(inst);
        const oppCardId = s.players[1].hand[0].instanceId;
        s = dispatch(s, {
          type: 'DEPLOY_UNIT',
          playerId: 0,
          handInstanceId: inst.instanceId,
          slot: 0,
        });
        expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');
        if (s.pendingPrompt?.type === 'SELECT_DISCARD') {
          expect(s.pendingPrompt.revealHandBeforePick).toBe(false);
        }
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [oppCardId],
        });
        expect(s.players[1].fallenZone.some((c) => c.instanceId === oppCardId)).toBe(true);
      }

      // CH-D1-07 (ER-33 On Exit RANK_UP_FROM_RESERVE Public Desk Lv <= 3 in Defense)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.activePlayer = 1;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-07', { stance: 'ATTACK' });
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D2-01', { stance: 'ATTACK' });
        const fax = makeInst(s, 0, 'CH-D1-03');
        s.players[0].reserveZone.push(fax);
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 1,
          attackerSlot: 0,
          targetSlot: 0,
        });
        expect(s.pendingPrompt?.type).toBe('SELECT_RESERVE_CARD');
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [fax.instanceId],
        });
        expect(s.players[0].deploymentZones[0]?.instance.cardId).toBe('CH-D1-03');
        expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
      }

      // CH-D1-08 (ER-55 SHUFFLE_DISCARD_TO_RESERVE + Draw 1)
      {
        let s = createChGame();
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-08');
        const g1 = makeInst(s, 0, 'CH-D1-01');
        const g2 = makeInst(s, 0, 'CH-D1-02');
        const g3 = makeInst(s, 0, 'CH-D1-03');
        s.players[0].fallenZone.push(g1, g2, g3);
        const handBefore = s.players[0].hand.length;
        const resBefore = s.players[0].reserveZone.length;
        s = dispatch(s, { type: 'ACTIVATE_UNIT_EFFECT', playerId: 0, slot: 0 });
        expect(s.pendingPrompt?.type).toBe('SELECT_FALLEN_CARD');
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [g1.instanceId, g2.instanceId, g3.instanceId],
        });
        expect(s.players[0].fallenZone.length).toBe(0);
        expect(s.players[0].hand.length).toBe(handBefore + 1);
        expect(s.players[0].reserveZone.length).toBe(resBefore + 2); // +3 shuffled, -1 drawn
      }

      // CH-D1-09 (ER-58 FORCE_CONCEAL SELF)
      {
        let s = createChGame();
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-09');
        s = dispatch(s, { type: 'ACTIVATE_UNIT_EFFECT', playerId: 0, slot: 0 });
        expect(s.players[0].deploymentZones[0]?.faceUp).toBe(false);
        expect(s.players[0].deploymentZones[0]?.stance).toBe('DEFENSE');
      }

      // CH-D1-10 (ER-37 DISABLE_STRATEGY_TYPE TRAP suppresses Clash prompt)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-10');
        s.players[1].strategyZones[0] = {
          instance: makeInst(s, 1, 'CH-D2-20'),
          faceUp: false,
          setTurn: 1,
          equippedToInstanceId: null,
        };
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: null,
        });
        expect(s.pendingPrompt).toBeNull();
        expect(s.players[1].hp).toBe(4000 - 2200);
      }

      // CH-D1-11 (ER-64 RANK_UP_FROM_DISCARD Auditor Lv <= 4 in Defense)
      {
        let s = createChGame();
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-01');
        const auditor = makeInst(s, 0, 'CH-D1-02');
        s.players[0].fallenZone.push(auditor);
        const lead = makeInst(s, 0, 'CH-D1-11');
        s.players[0].hand.push(lead);
        s = dispatch(s, {
          type: 'PROMOTE_UNIT',
          playerId: 0,
          handInstanceId: lead.instanceId,
          sacrificeSlots: [0],
          targetSlot: 0,
        });
        expect(s.pendingPrompt?.type).toBe('SELECT_FALLEN_CARD');
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [auditor.instanceId],
        });
        expect(s.players[0].deploymentZones[1]?.instance.cardId).toBe('CH-D1-02');
        expect(s.players[0].deploymentZones[1]?.stance).toBe('DEFENSE');
      }

      // CH-D1-12 (ER-39 DESTROY_UNIT CONCEALED -> VOID bypasses On Exit)
      {
        let s = createChGame();
        const botUnit = makeUnit(s, 1, 'CH-D2-08', { stance: 'DEFENSE', faceUp: false });
        s.players[1].deploymentZones[0] = botUnit;
        const spell = makeInst(s, 0, 'CH-D1-12');
        s.players[0].hand.push(spell);
        const resBefore = s.players[0].reserveZone.length;
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: spell.instanceId,
          targetPlayer: 1,
          targetSlot: 0,
        });
        expect(s.players[1].deploymentZones[0]).toBeNull();
        expect(s.players[1].voidZone.some((c) => c.cardId === 'CH-D2-08')).toBe(true);
        // Spam Ticket Bot's On Exit mill did NOT trigger
        expect(s.players[0].reserveZone.length).toBe(resBefore);
      }

      // CH-D1-13 (ER-61 MODAL_CHOICE both options)
      {
        let s = createChGame();
        const m1 = makeInst(s, 0, 'CH-D1-13');
        s.players[0].hand.push(m1);
        const handBefore = s.players[0].hand.length - 1;
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: m1.instanceId,
        });
        expect(s.pendingPrompt?.type).toBe('SELECT_MODAL_CHOICE');
        s = dispatch(s, { type: 'RESOLVE_PROMPT', playerId: 0, choiceIndex: 1 });
        expect(s.players[0].hand.length).toBe(handBefore + 1);
      }

      // CH-D1-14 (ER-30 REVEALED DISCARD) & CH-D1-15 (ER-51 SEARCH_RESERVE)
      {
        let s = createChGame();
        const audit = makeInst(s, 0, 'CH-D1-14');
        s.players[0].hand.push(audit);
        const targetCard = s.players[1].hand[0].instanceId;
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: audit.instanceId,
        });
        expect(s.pendingPrompt?.type).toBe('SELECT_DISCARD');
        if (s.pendingPrompt?.type === 'SELECT_DISCARD') {
          expect(s.pendingPrompt.revealHandBeforePick).toBe(true);
        }
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [targetCard],
        });
        expect(s.players[1].fallenZone.some((c) => c.instanceId === targetCard)).toBe(true);

        const job = makeInst(s, 0, 'CH-D1-15');
        const teller = makeInst(s, 0, 'CH-D1-01');
        s.players[0].hand.push(job);
        s.players[0].reserveZone.push(teller);
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: job.instanceId,
        });
        expect(s.pendingPrompt?.type).toBe('SELECT_RESERVE_CARD');
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [teller.instanceId],
        });
        expect(s.players[0].hand.some((c) => c.instanceId === teller.instanceId)).toBe(true);
      }

      // CH-D1-16 (ER-59 LOCK_DISCARD), CH-D1-17 (ER-45 negative Relic), CH-D1-18 (Field), CH-D1-E2 (ER-50)
      {
        let s = createChGame();
        const lockAura = makeInst(s, 0, 'CH-D1-16');
        s.players[0].hand.push(lockAura);
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: lockAura.instanceId,
        });
        // Confirm Shredder Specialist cannot exile while Closed Window Policy is active
        s.turnNumber = 2;
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-05', {
          stance: 'DEFENSE',
          faceUp: false,
          enteredTurn: 1,
        });
        s.players[1].fallenZone.push(makeInst(s, 1, 'CH-D2-01'));
        s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
        expect(s.pendingPrompt).toBeNull();
        expect(s.players[1].voidZone.length).toBe(0);

        // Hostile Relic debuff -500/-300 on enemy unit
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D2-01'); // 1850 / 1200
        const briefcase = makeInst(s, 0, 'CH-D1-17');
        s.players[0].hand.push(briefcase);
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: briefcase.instanceId,
          targetPlayer: 1,
          targetSlot: 0,
        });
        expect(getEffectiveStats(s, 1, 0)?.atk).toBe(1350);
        expect(getEffectiveStats(s, 1, 0)?.def).toBe(900);

        // Field City Hall Basement (+200/+300 to Finance 0 & Public Desk 3)
        const basement = makeInst(s, 0, 'CH-D1-18');
        s.players[0].hand.push(basement);
        s = dispatch(s, {
          type: 'ACTIVATE_DIVINE_INTERVENTION',
          playerId: 0,
          handInstanceId: basement.instanceId,
        });
        expect(getEffectiveStats(s, 0, 0)?.atk).toBe(1200); // Shredder 1000 + 200
        expect(getEffectiveStats(s, 0, 0)?.def).toBe(1500); // Shredder 1200 + 300

        // CH-D1-E2 (ER-50 FORCE_CONCEAL ENEMY_UNIT)
        s.players[0].deploymentZones[1] = makeUnit(s, 0, 'CH-D1-E2');
        s = dispatch(s, {
          type: 'ACTIVATE_UNIT_EFFECT',
          playerId: 0,
          slot: 1,
          targetPlayer: 1,
          targetSlot: 0,
        });
        expect(s.players[1].deploymentZones[0]?.faceUp).toBe(false);
        expect(s.players[1].deploymentZones[0]?.stance).toBe('DEFENSE');
      }
    });
  });

  it('resolves Deck 1 Snare Traps (CH-D1-19 reflect, CH-D1-20 burn per Special Unit)', () => {
    const index = getChIndex();
    withRuntimeCardIndex(index, () => {
      // CH-D1-19 (ER-44 REFLECT_ATTACK_DAMAGE)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D2-01'); // 1850 ATK
        s.players[1].strategyZones[0] = {
          instance: makeInst(s, 1, 'CH-D1-19'),
          faceUp: false,
          setTurn: 1,
          equippedToInstanceId: null,
        };
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: null,
        });
        expect(s.pendingPrompt?.type).toBe('CLASH_RESPONSE');
        s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
        expect(s.players[0].hp).toBe(4000 - 1850);
        expect(s.players[1].hp).toBe(4000);
      }

      // CH-D1-20 (ER-42 DEAL_EFFECT_DAMAGE PER_FACE_UP_SPECIAL)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D2-06'); // Special 1000 ATK
        s.players[0].deploymentZones[1] = makeUnit(s, 0, 'CH-D2-07'); // Special 1050 ATK
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D1-E2'); // Evolved
        s.players[1].strategyZones[0] = {
          instance: makeInst(s, 1, 'CH-D1-20'),
          faceUp: false,
          setTurn: 1,
          equippedToInstanceId: null,
        };
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: null,
        });
        s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
        // 3 face-up Special/Evolved units * 300 = 900 Effect Damage
        expect(s.players[0].hp).toBe(4000 - 900);
      }
    });
  });

  it('resolves Deck 2 Specialists, Spells, Auras, Traps & Evos (CH-D2-05..20, CH-D2-E1..E2)', () => {
    const index = getChIndex();
    withRuntimeCardIndex(index, () => {
      // CH-D2-05 (ER-07 RETURN_TO_HAND Evolved -> Evolution Zone)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D2-05', {
          stance: 'DEFENSE',
          faceUp: false,
          enteredTurn: 1,
        });
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D1-E2');
        s = dispatch(s, { type: 'SWITCH_STANCE', playerId: 0, slot: 0 });
        expect(s.pendingPrompt?.type).toBe('SELECT_ENEMY_UNIT');
        s = dispatch(s, { type: 'RESOLVE_PROMPT', playerId: 0, selectedSlot: 0 });
        expect(s.players[1].deploymentZones[0]).toBeNull();
        expect(s.players[1].evolutionZone.some((c) => c.cardId === 'CH-D1-E2')).toBe(true);
      }

      // CH-D2-06 (ER-29 CAN_ATTACK_DIRECTLY) & CH-D2-07 (ER-38 MULTI_ATTACK)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D2-06'); // 1000 direct
        s.players[0].deploymentZones[1] = makeUnit(s, 0, 'CH-D2-07'); // 1050 x2
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D1-07', { stance: 'ATTACK' }); // 700
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: null,
        });
        expect(s.players[1].hp).toBe(3000);
        // Dual-Monitor attacks enemy unit, then attacks directly a second time
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 1,
          targetSlot: 0,
        });
        // Resolve Temp Archivist On Exit if triggered
        if (s.pendingPrompt?.type === 'SELECT_RESERVE_CARD') {
          s.pendingPrompt = null;
        }
        s.players[1].deploymentZones[0] = null;
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 1,
          targetSlot: null,
        });
        expect(s.players[0].deploymentZones[1]?.hasAttackedThisTurn).toBe(true);
      }

      // CH-D2-08 (ER-47 MILL_RESERVE), CH-D2-09 (ER-49 AUTO_RETURN_TO_HAND_END)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D2-09');
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D2-08', { stance: 'ATTACK' });
        const p0ResBefore = s.players[0].reserveZone.length;
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: 0,
        });
        expect(s.players[0].reserveZone.length).toBe(p0ResBefore - 2);
        expect(s.players[0].fallenZone.length).toBe(2);
        s = dispatch(s, { type: 'END_TURN', playerId: 0 });
        expect(s.players[0].deploymentZones[0]).toBeNull();
        expect(s.players[0].hand.some((c) => c.cardId === 'CH-D2-09')).toBe(true);
      }

      // CH-D2-10 (ER-52 RANK_UP_FROM_HAND) & CH-D2-11 (ER-40 RETURN_STRATEGY_TO_HAND)
      {
        let s = createChGame();
        const rec = makeInst(s, 0, 'CH-D2-10');
        const sprinter = makeInst(s, 0, 'CH-D2-06');
        s.players[0].hand.push(rec, sprinter);
        s = dispatch(s, {
          type: 'DEPLOY_UNIT',
          playerId: 0,
          handInstanceId: rec.instanceId,
          slot: 0,
        });
        expect(s.pendingPrompt?.type).toBe('SELECT_HAND_CARD');
        s = dispatch(s, {
          type: 'RESOLVE_PROMPT',
          playerId: 0,
          selectedInstanceIds: [sprinter.instanceId],
        });
        expect(s.players[0].deploymentZones[1]?.instance.cardId).toBe('CH-D2-06');

        s.standardDeploymentUsedThisTurn = false;
        s.players[0].strategyZones[0] = {
          instance: makeInst(s, 0, 'CH-D2-15'),
          faceUp: true,
          setTurn: 1,
          equippedToInstanceId: null,
        };
        s.players[1].strategyZones[0] = {
          instance: makeInst(s, 1, 'CH-D1-19'),
          faceUp: false,
          setTurn: 1,
          equippedToInstanceId: null,
        };
        const incLead = makeInst(s, 0, 'CH-D2-11');
        s.players[0].hand.push(incLead);
        s = dispatch(s, {
          type: 'PROMOTE_UNIT',
          playerId: 0,
          handInstanceId: incLead.instanceId,
          sacrificeSlots: [0],
          targetSlot: 0,
        });
        expect(s.players[0].strategyZones[0]).toBeNull();
        expect(s.players[1].strategyZones[0]).toBeNull();
      }

      // CH-D2-12 (ER-22 TAKE_CONTROL until End Phase)
      {
        let s = createChGame();
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D1-01');
        const poach = makeInst(s, 0, 'CH-D2-12');
        s.players[0].hand.push(poach);
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: poach.instanceId,
          targetPlayer: 1,
          targetSlot: 0,
        });
        expect(s.players[0].deploymentZones[0]?.instance.cardId).toBe('CH-D1-01');
        expect(s.players[1].deploymentZones[0]).toBeNull();
        s = dispatch(s, { type: 'END_TURN', playerId: 0 });
        expect(s.players[0].deploymentZones[0]).toBeNull();
        expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('CH-D1-01');
      }

      // CH-D2-13 (ER-62 SPECIAL_DEPLOY_TO_OPPONENT)
      {
        let s = createChGame();
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D1-01');
        s.players[1].deploymentZones[1] = makeUnit(s, 1, 'CH-D1-02');
        const legacy = makeInst(s, 0, 'CH-D2-13');
        s.players[0].hand.push(legacy);
        s = dispatch(s, {
          type: 'SPECIAL_DEPLOY_TO_OPPONENT',
          playerId: 0,
          handInstanceId: legacy.instanceId,
          sacrificeEnemySlots: [0, 1],
          targetSlot: 0,
        });
        expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('CH-D2-13');
        expect(s.players[1].deploymentZones[1]).toBeNull();
        expect(s.players[1].fallenZone.length).toBe(2);
      }

      // CH-D2-14 (ER-24 RELIC_STEAL)
      {
        let s = createChGame();
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D1-04');
        const vacuum = makeInst(s, 0, 'CH-D2-14');
        s.players[0].hand.push(vacuum);
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: vacuum.instanceId,
          targetPlayer: 1,
          targetSlot: 0,
        });
        expect(s.players[0].deploymentZones[0]?.instance.cardId).toBe('CH-D1-04');
        expect(s.players[1].deploymentZones[0]).toBeNull();
      }

      // CH-D2-15 (ER-41 NO_CONCEAL) & CH-D2-16 (ER-34 LOCK_ATTACK + 300 HP upkeep)
      {
        let s = createChGame();
        const glass = makeInst(s, 0, 'CH-D2-15');
        const outage = makeInst(s, 0, 'CH-D2-16');
        const u = makeInst(s, 0, 'CH-D2-01');
        s.players[0].hand.push(glass, outage, u);
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: glass.instanceId,
        });
        expect(() =>
          dispatch(s, {
            type: 'CONCEAL_UNIT',
            playerId: 0,
            handInstanceId: u.instanceId,
            slot: 0,
          }),
        ).toThrow(/Conceal/i);

        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: outage.instanceId,
        });
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D2-01'); // 1850 >= 1500
        s.players[0].deploymentZones[1] = makeUnit(s, 0, 'CH-D2-06'); // 1000 < 1500
        expect(() =>
          dispatch(s, {
            type: 'DECLARE_ATTACK',
            playerId: 0,
            attackerSlot: 0,
            targetSlot: null,
          }),
        ).toThrow(/Aura/i);
        // Low-ATK unit can still attack under Scheduled Outage Notice
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 1,
          targetSlot: null,
        });
        expect(s.players[1].hp).toBe(3000);
        // End Phase pays 300 HP upkeep
        s = dispatch(s, { type: 'END_TURN', playerId: 0 });
        expect(s.players[0].hp).toBe(3700);
      }

      // CH-D2-17 (ER-36 SHUFFLE_HAND_REDRAW)
      {
        let s = createChGame();
        const reset = makeInst(s, 0, 'CH-D2-17');
        s.players[0].hand.push(reset);
        const p0Before = s.players[0].hand.length - 1;
        const p1Before = s.players[1].hand.length;
        s = dispatch(s, {
          type: 'ACTIVATE_SPELL',
          playerId: 0,
          handInstanceId: reset.instanceId,
        });
        expect(s.players[0].hand.length).toBe(p0Before);
        expect(s.players[1].hand.length).toBe(p1Before);
      }

      // CH-D2-19 (ER-60 DESTROY_UNIT dealTargetAtkToBoth -> simultaneous 0 HP Draw!)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].hp = 1500;
        s.players[1].hp = 1500;
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-01'); // 1800 ATK
        s.players[1].strategyZones[0] = {
          instance: makeInst(s, 1, 'CH-D2-19'),
          faceUp: false,
          setTurn: 1,
          equippedToInstanceId: null,
        };
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: null,
        });
        s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
        expect(s.pendingPrompt?.type).toBe('SELECT_ENEMY_UNIT');
        s = dispatch(s, { type: 'RESOLVE_PROMPT', playerId: 1, selectedSlot: 0 });
        expect(s.players[0].hp).toBe(0);
        expect(s.players[1].hp).toBe(0);
        expect(s.winner).toBe('DRAW');
      }

      // CH-D1-E1 (Native EXILE_COMBAT_DEFEATED — sends combat-defeated unit to Void, bypassing On Exit)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-E1'); // 2600 ATK
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D2-08', { stance: 'ATTACK' }); // 900 ATK, On Exit mill 2
        const p0ResBefore = s.players[0].reserveZone.length;
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: 0,
        });
        expect(s.players[1].deploymentZones[0]).toBeNull();
        expect(s.players[1].fallenZone.length).toBe(0);
        expect(s.players[1].voidZone.some((c) => c.cardId === 'CH-D2-08')).toBe(true);
        // Spam Ticket Bot's On Exit mill was bypassed because it went straight to Void Zone
        expect(s.players[0].reserveZone.length).toBe(p0ResBefore);
      }

      // CH-D2-20 (ER-26 PROTECT_FROM_DESTRUCTION on Snare saves attacked unit ONCE, then expires)
      {
        let s = createChGame();
        s.turnNumber = 2;
        s.phase = 'COMBAT';
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D1-04'); // 2800 ATK
        s.players[0].deploymentZones[1] = makeUnit(s, 0, 'CH-D1-01'); // 1800 ATK (second attacker)
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D2-01', { stance: 'ATTACK' }); // 1850 ATK (loses to 2800 & breaks/loses to Finance 1800+300=2100!)
        s.players[1].strategyZones[0] = {
          instance: makeInst(s, 1, 'CH-D2-20'),
          faceUp: false,
          setTurn: 1,
          equippedToInstanceId: null,
        };
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 0,
          targetSlot: 0,
        });
        s = dispatch(s, { type: 'ACTIVATE_TRAP', playerId: 1, strategySlot: 0 });
        // 1st lethal hit: unit survives combat destruction thanks to IT Firewall Patch!
        expect(s.players[1].deploymentZones[0]?.instance.cardId).toBe('CH-D2-01');
        expect(s.players[1].deploymentZones[0]?.protectionUsedThisTurn).toBe(true);

        // 2nd lethal hit in the same turn (Finance 1800 + 300 Break = 2100 vs Sales 1850): protection is consumed -> destroyed!
        s = dispatch(s, {
          type: 'DECLARE_ATTACK',
          playerId: 0,
          attackerSlot: 1,
          targetSlot: 0,
        });
        expect(s.players[1].deploymentZones[0]).toBeNull();
        expect(s.players[1].fallenZone.some((c) => c.cardId === 'CH-D2-01')).toBe(true);
      }

      // CH-D2-E1 (ER-56 MODIFY_STATS_PAY_HP) & CH-D2-E2 (ER-35 RELIC_ABSORB_UNIT)
      {
        let s = createChGame();
        s.players[0].deploymentZones[0] = makeUnit(s, 0, 'CH-D2-E1'); // 2700/2000
        s.players[0].deploymentZones[1] = makeUnit(s, 0, 'CH-D2-E2'); // 2200/2100
        s.players[1].deploymentZones[0] = makeUnit(s, 1, 'CH-D1-01'); // 1800/1400

        s = dispatch(s, { type: 'ACTIVATE_UNIT_EFFECT', playerId: 0, slot: 0 });
        expect(s.players[0].hp).toBe(3500);
        expect(getEffectiveStats(s, 0, 0)?.atk).toBe(3300);

        s = dispatch(s, {
          type: 'ACTIVATE_UNIT_EFFECT',
          playerId: 0,
          slot: 1,
          targetPlayer: 1,
          targetSlot: 0,
        });
        expect(s.players[1].deploymentZones[0]).toBeNull();
        expect(s.players[0].strategyZones[0]?.absorbedUnitCardId).toBe('CH-D1-01');
        expect(getEffectiveStats(s, 0, 1)?.atk).toBe(2200 + 1800);
        expect(getEffectiveStats(s, 0, 1)?.def).toBe(2100 + 1400);
      }
    });
  });
});

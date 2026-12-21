import { requireCardById } from '../data';
import {
  canUnitAttackDirectly,
  getMandatoryAttackTargetSlots,
  getUnitMultiAttackConfig,
  hasActiveAuraLock,
  tryConsumeDestructionProtection,
  unitExilesCombatDefeated,
} from './auraRules';
import { openClash } from './clash';
import {
  triggerBlockCombatDamageOngoing,
  triggerBlockCombatDestroyOngoing,
} from './effectInterpreter';
import {
  drainPendingTriggers,
  initiateDiscardPrompt,
  triggerOnReveal,
} from './effects';
import {
  applyDamage,
  countUnitsOnField,
  findUnitByInstanceId,
  opponentOf,
  pushEvent,
  sendDeployedUnitToFallen,
  sendDeployedUnitToVoid,
} from './helpers';
import { computeUnitStats, previewCombat } from './stats';
import type { GameState, PlayerId, ZoneSlotIndex } from './types';
import { EngineError } from './types';

/**
 * Exact 6-Step Combat Sequence:
 * 1. Attack declared.
 * 2. Trap Clash window (LIFO).
 * 3. Concealed target flips face-up into Defense Stance.
 * 4. Special Unit Reveal Check: Normal Units skip straight to Step 5. For Special Units,
 *    emit a reveal banner event, turn on any `Ongoing` effect, and activate/resolve any
 *    `On Reveal` effect BEFORE Damage Calculation (`On Deploy`, `Active`, and `On Fallen`
 *    do not trigger on flip). If an `On Reveal` effect destroys or removes either combatant
 *    from the Deployment Zone, abort the attack and skip Damage Calculation.
 * 5. Apply Break/Fortify bonuses and calculate Combat Damage.
 * 6. Send defeated unit(s) to Fallen Zone and resolve `On Fallen` effect (if any).
 */
export function startAttack(
  state: GameState,
  playerId: PlayerId,
  attackerSlot: ZoneSlotIndex,
  targetSlot: ZoneSlotIndex | null,
): void {
  if (state.phase !== 'COMBAT') {
    throw new EngineError('WRONG_PHASE', 'Attacks can only be declared in the Combat Phase.');
  }
  if (state.activePlayer !== playerId) {
    throw new EngineError('WRONG_PLAYER', 'Only the active Commander may declare attacks.');
  }
  if (state.combat !== null) {
    throw new EngineError('COMBAT_IN_PROGRESS', 'A combat sequence is already in progress.');
  }

  const attacker = state.players[playerId].deploymentZones[attackerSlot];
  if (!attacker || !attacker.faceUp || attacker.stance !== 'ATTACK') {
    throw new EngineError(
      'INVALID_ATTACKER',
      'Attacker must be a face-up unit in Attack Stance.',
    );
  }
  // ER-18: PREVENT_ATTACK check
  if (
    state.preventAttackUntilTurn &&
    state.preventAttackUntilTurn[playerId] >= state.turnNumber
  ) {
    throw new EngineError(
      'ATTACK_PREVENTED',
      'Attacks are prevented for this Player this turn.',
    );
  }
  // ER-17 / ER-34: AURA_LOCK LOCK_ATTACK check (with optional atkThreshold)
  const attackerStats = computeUnitStats(state, playerId, attacker);
  if (hasActiveAuraLock(state, 'LOCK_ATTACK', attackerStats.atk)) {
    throw new EngineError(
      'ATTACK_LOCKED_BY_AURA',
      'An active Aura or Field effect prevents this unit from declaring an attack.',
    );
  }

  // ER-38: MULTI_ATTACK support (synced with hasAttackedThisTurn)
  const multiCfg = getUnitMultiAttackConfig(state, attacker);
  const declaredSoFar =
    attacker.attacksDeclaredThisTurn ?? (attacker.hasAttackedThisTurn ? 1 : 0);
  if (declaredSoFar >= multiCfg.maxAttacks) {
    throw new EngineError(
      'ALREADY_ATTACKED',
      'This unit has already declared an attack this turn.',
    );
  }

  const defenderPlayer = opponentOf(playerId);
  const defenderUnitCount = countUnitsOnField(state, defenderPlayer);
  const mandatoryTargets = getMandatoryAttackTargetSlots(state, defenderPlayer);

  let targetInstanceId: string | null = null;
  if (targetSlot === null) {
    const canBypassDirect = canUnitAttackDirectly(state, attacker);
    if (defenderUnitCount > 0 && !canBypassDirect) {
      throw new EngineError(
        'CANNOT_DIRECT_ATTACK',
        'Cannot declare a direct attack while the opponent controls units.',
      );
    }
    if (declaredSoFar > 0 && multiCfg.unitsOnlyAfterFirst) {
      throw new EngineError(
        'CANNOT_DIRECT_ATTACK',
        'Additional attacks from this unit can only target enemy units.',
      );
    }
    if (mandatoryTargets.length > 0 && !canBypassDirect) {
      throw new EngineError(
        'TAUNT_TARGET_REQUIRED',
        'You must target the opponent unit with Redirect Attack (Taunt).',
      );
    }
  } else {
    const defender = state.players[defenderPlayer].deploymentZones[targetSlot];
    if (!defender) {
      throw new EngineError('INVALID_TARGET', 'Target Deployment Zone is empty.');
    }
    if (mandatoryTargets.length > 0 && !mandatoryTargets.includes(targetSlot)) {
      throw new EngineError(
        'TAUNT_TARGET_REQUIRED',
        'You must target the opponent unit with Redirect Attack (Taunt).',
      );
    }
    targetInstanceId = defender.instance.instanceId;
  }

  // Step 1: Attack declared
  attacker.attacksDeclaredThisTurn = declaredSoFar + 1;
  attacker.hasAttackedThisTurn =
    attacker.attacksDeclaredThisTurn >= multiCfg.maxAttacks;
  state.combat = {
    step: 'DECLARE',
    attackerPlayer: playerId,
    attackerSlot,
    attackerInstanceId: attacker.instance.instanceId,
    defenderPlayer,
    targetSlot,
    targetInstanceId,
    negated: false,
    flippedDefender: false,
    defeatedAttacker: false,
    defeatedDefender: false,
  };

  const attackerCard = requireCardById(attacker.instance.cardId);
  const targetLabel =
    targetSlot === null
      ? `${state.players[defenderPlayer].name} directly`
      : state.players[defenderPlayer].deploymentZones[targetSlot]!.faceUp
        ? requireCardById(
            state.players[defenderPlayer].deploymentZones[targetSlot]!.instance
              .cardId,
          ).name
        : 'a Concealed unit';

  pushEvent(
    state,
    'ATTACK_DECLARED',
    `${attackerCard.name} declares an attack against ${targetLabel}!`,
    playerId,
    { attackerSlot, targetSlot },
  );

  // Step 2: Trap Clash window (LIFO)
  state.combat.step = 'TRAP_CLASH';
  const resolvedImmediately = openClash(
    state,
    'ATTACK_DECLARED',
    null,
    defenderPlayer,
  );

  if (resolvedImmediately && state.pendingPrompt === null) {
    continueCombatAfterClash(state);
  }
}

/**
 * Resumes Combat Sequence from Step 3 after Step 2 Trap Clash completes.
 */
export function continueCombatAfterClash(state: GameState): void {
  const combat = state.combat;
  if (!combat) return;

  if (state.winner !== null) {
    state.combat = null;
    return;
  }

  // Check if attack was negated or attacker left field / is no longer in Attack Stance
  const attackerCheck = findUnitByInstanceId(state, combat.attackerInstanceId);
  if (
    combat.negated ||
    !attackerCheck ||
    attackerCheck.playerId !== combat.attackerPlayer ||
    attackerCheck.unit.stance !== 'ATTACK'
  ) {
    pushEvent(
      state,
      'COMBAT_ABORTED',
      'The attack ended during the Trap Clash window.',
      combat.attackerPlayer,
    );
    state.combat = null;
    drainPendingTriggers(state);
    return;
  }

  // If targeting a unit, ensure target still exists
  const defenderUnit =
    combat.targetSlot !== null
      ? state.players[combat.defenderPlayer].deploymentZones[combat.targetSlot]
      : null;

  if (combat.targetSlot !== null && !defenderUnit) {
    pushEvent(
      state,
      'COMBAT_ABORTED',
      'Attack target left the field; combat ended.',
      combat.attackerPlayer,
    );
    state.combat = null;
    drainPendingTriggers(state);
    return;
  }

  // Step 3: Concealed target flips face-up into Defense Stance
  // Note: Combat reveal is NOT a new Deployment Zone entry or a manual stance change,
  // so `enteredTurn` and `stanceChangedThisTurn` are intentionally left untouched.
  combat.step = 'FLIP_CONCEALED';
  if (defenderUnit && !defenderUnit.faceUp) {
    defenderUnit.faceUp = true;
    defenderUnit.stance = 'DEFENSE';
    combat.flippedDefender = true;
    const defCard = requireCardById(defenderUnit.instance.cardId);
    pushEvent(
      state,
      'CONCEALED_FLIPPED',
      `Concealed ${defCard.name} flipped face-up into Defense Stance!`,
      combat.defenderPlayer,
      { cardId: defCard.id, slot: combat.targetSlot },
    );

    // Step 4: Special Unit Reveal Check (BEFORE Damage Calculation)
    // Normal Units skip straight to Step 5.
    if (
      defCard.category === 'Special Unit' ||
      defCard.category === 'Evolved Unit'
    ) {
      combat.step = 'ON_REVEAL';
      const activatesOnFlip =
        defCard.subtype === 'Ongoing' || defCard.subtype === 'On Reveal';

      const revealSummary =
        defCard.subtype === 'Ongoing'
          ? `${defCard.name} (${defCard.subtype}) revealed — Ongoing effect is now active before Damage Calculation!`
          : defCard.subtype === 'On Reveal'
            ? `${defCard.name} (${defCard.subtype}) revealed — On Reveal activates before Damage Calculation!`
            : `${defCard.name} (${defCard.subtype}) revealed — ${defCard.subtype} does not trigger on flip.`;

      pushEvent(
        state,
        'SPECIAL_UNIT_REVEALED',
        revealSummary,
        combat.defenderPlayer,
        {
          cardId: defCard.id,
          cardName: defCard.name,
          subtype: defCard.subtype,
          text: defCard.text,
          activatesOnFlip,
        },
      );

      // Ongoing effects are already live now that `defenderUnit.faceUp = true`.
      // Activate/resolve any On Reveal effect now; On Deploy, Active, and On Fallen do NOT trigger on flip.
      if (defCard.subtype === 'On Reveal') {
        triggerOnReveal(state, combat.defenderPlayer, defenderUnit);
        if (state.winner !== null) {
          state.combat = null;
          return;
        }
        if (state.pendingPrompt !== null) {
          // Pause at Step 4 until player resolves On Reveal prompt (e.g. Sunken Oracle discard)
          return;
        }
      }
    }
  }

  continueCombatAfterReveal(state);
}

/**
 * Resumes Combat Sequence into Step 5 (Break/Fortify & Damage Calculation) after Step 4
 * Special Unit Reveal / On Reveal completes.
 *
 * If an On Reveal effect destroyed or removed either combatant from the Deployment Zone,
 * aborts the attack and skips Damage Calculation.
 */
export function continueCombatAfterReveal(state: GameState): void {
  const combat = state.combat;
  if (!combat) return;

  if (state.winner !== null) {
    state.combat = null;
    return;
  }

  // Verify both combatants are still on the Deployment Zone
  const attackerAtSlot =
    state.players[combat.attackerPlayer].deploymentZones[combat.attackerSlot];
  const attackerValid =
    attackerAtSlot !== null &&
    attackerAtSlot.instance.instanceId === combat.attackerInstanceId &&
    attackerAtSlot.faceUp &&
    attackerAtSlot.stance === 'ATTACK';

  let defenderValid = true;
  let defenderUnit = null;
  if (combat.targetSlot !== null) {
    defenderUnit =
      state.players[combat.defenderPlayer].deploymentZones[combat.targetSlot];
    defenderValid =
      defenderUnit !== null &&
      defenderUnit.instance.instanceId === combat.targetInstanceId;
  }

  if (!attackerValid || !defenderValid) {
    pushEvent(
      state,
      'COMBAT_ABORTED',
      'A combatant left the Deployment Zone during On Reveal; attack aborted and Damage Calculation skipped.',
      combat.attackerPlayer,
      { attackerValid, defenderValid },
    );
    state.combat = null;
    drainPendingTriggers(state);
    return;
  }

  // Step 5: Apply Break/Fortify bonuses and calculate Combat Damage
  combat.step = 'CALCULATE_DAMAGE';
  const result = previewCombat(
    state,
    combat.attackerPlayer,
    combat.attackerSlot,
    combat.defenderPlayer,
    combat.targetSlot,
  );

  combat.defeatedAttacker = result.attackerDefeated;
  combat.defeatedDefender = result.defenderDefeated;

  const attackerCard = requireCardById(attackerAtSlot.instance.cardId);

  pushEvent(
    state,
    'COMBAT_CALCULATED',
    `Combat resolved (${result.outcome}): Attacker ATK ${result.attackerEffectiveAtk} vs Defender ${combat.targetSlot === null ? 'Direct' : result.defenderEffectiveStat}.`,
    combat.attackerPlayer,
    {
      outcome: result.outcome,
      attackerEffectiveAtk: result.attackerEffectiveAtk,
      attackerBreakBonus: result.attackerBreakBonus,
      defenderEffectiveStat: result.defenderEffectiveStat,
      defenderFortifyBonus: result.defenderFortifyBonus,
      hasPiercing: result.hasPiercing,
      attackerDamage: result.attackerDamage,
      defenderDamage: result.defenderDamage,
      attackerDefeated: result.attackerDefeated,
      defenderDefeated: result.defenderDefeated,
    },
  );

  const defenderDamagePrevented =
    Boolean(combat.preventCombatDamage) ||
    Boolean(
      state.preventCombatDamageUntilTurn &&
        state.preventCombatDamageUntilTurn[combat.defenderPlayer] >=
          state.turnNumber,
    );
  const attackerDamagePrevented =
    Boolean(combat.preventCombatDamage) ||
    Boolean(
      state.preventCombatDamageUntilTurn &&
        state.preventCombatDamageUntilTurn[combat.attackerPlayer] >=
          state.turnNumber,
    );

  const actualDefenderDamage = defenderDamagePrevented ? 0 : result.defenderDamage;
  const actualAttackerDamage = attackerDamagePrevented ? 0 : result.attackerDamage;

  if (actualDefenderDamage > 0) {
    applyDamage(
      state,
      combat.defenderPlayer,
      actualDefenderDamage,
      'COMBAT',
      attackerCard.name,
    );
  }
  if (actualAttackerDamage > 0) {
    const defLabel =
      defenderUnit !== null
        ? requireCardById(defenderUnit.instance.cardId).name
        : 'Combat recoil';
    applyDamage(
      state,
      combat.attackerPlayer,
      actualAttackerDamage,
      'COMBAT',
      defLabel,
    );
  }

  if (state.winner !== null) {
    state.combat = null;
    return;
  }

  finishCombatStep6(state, actualDefenderDamage > 0);
}

/**
 * Step 6: Send defeated unit(s) to Fallen Zone and resolve `On Fallen` effects
 * (plus Ongoing combat-destruction and combat-damage triggers).
 */
export function finishCombatStep6(
  state: GameState,
  dealtCombatDamageToDefender = false,
): void {
  const combat = state.combat;
  if (!combat) return;

  if (state.winner !== null) {
    state.combat = null;
    return;
  }

  combat.step = 'ON_FALLEN';

  const attackerUnit =
    state.players[combat.attackerPlayer].deploymentZones[combat.attackerSlot];
  const attackerCard = attackerUnit
    ? requireCardById(attackerUnit.instance.cardId)
    : null;

  const defenderUnit =
    combat.targetSlot !== null
      ? state.players[combat.defenderPlayer].deploymentZones[combat.targetSlot]
      : null;
  const defenderCard = defenderUnit
    ? requireCardById(defenderUnit.instance.cardId)
    : null;

  const attackerExilesDefeated = unitExilesCombatDefeated(attackerUnit);
  const defenderExilesDefeated = unitExilesCombatDefeated(defenderUnit);

  // Send defeated unit(s) to Discard Zone (or Void Zone for EXILE_COMBAT_DEFEATED, honoring ER-26 protection)
  let attackerActuallyDestroyed = false;
  if (combat.defeatedAttacker) {
    if (
      !tryConsumeDestructionProtection(
        state,
        combat.attackerPlayer,
        combat.attackerSlot,
        'COMBAT',
      )
    ) {
      if (defenderExilesDefeated && defenderCard) {
        sendDeployedUnitToVoid(
          state,
          combat.attackerPlayer,
          combat.attackerSlot,
          defenderCard.name,
        );
      } else {
        sendDeployedUnitToFallen(
          state,
          combat.attackerPlayer,
          combat.attackerSlot,
          'defeated in combat',
        );
      }
      attackerActuallyDestroyed = true;
    }
  }
  let defenderActuallyDestroyed = false;
  if (combat.defeatedDefender && combat.targetSlot !== null) {
    if (
      !tryConsumeDestructionProtection(
        state,
        combat.defenderPlayer,
        combat.targetSlot,
        'COMBAT',
      )
    ) {
      if (attackerExilesDefeated && attackerCard) {
        sendDeployedUnitToVoid(
          state,
          combat.defenderPlayer,
          combat.targetSlot,
          attackerCard.name,
        );
      } else {
        sendDeployedUnitToFallen(
          state,
          combat.defenderPlayer,
          combat.targetSlot,
          'defeated in combat',
        );
      }
      defenderActuallyDestroyed = true;
    }
  }

  // Ongoing combat-destruction triggers (e.g., Tidebreaker Colossus):
  // Enforces on-field guardrail — unit must remain on the field after combat.
  if (defenderActuallyDestroyed && !attackerActuallyDestroyed && attackerCard) {
    triggerBlockCombatDestroyOngoing(
      state,
      combat.attackerPlayer,
      combat.attackerSlot,
      attackerCard,
      initiateDiscardPrompt,
    );
  }

  if (
    state.winner === null &&
    attackerActuallyDestroyed &&
    !defenderActuallyDestroyed &&
    combat.targetSlot !== null &&
    defenderCard
  ) {
    triggerBlockCombatDestroyOngoing(
      state,
      combat.defenderPlayer,
      combat.targetSlot,
      defenderCard,
      initiateDiscardPrompt,
    );
  }

  // ER-30 / ER-31: Ongoing Combat Damage triggers (e.g. Blind/Revealed Opponent Discard on hit)
  if (
    state.winner === null &&
    state.pendingPrompt === null &&
    dealtCombatDamageToDefender &&
    !attackerActuallyDestroyed &&
    attackerCard
  ) {
    triggerBlockCombatDamageOngoing(
      state,
      combat.attackerPlayer,
      combat.attackerSlot,
      attackerCard,
      initiateDiscardPrompt,
    );
  }

  state.combat = null;

  // Resolve queued On Fallen triggers (Ember Imp, Riptide Stalker, etc.)
  drainPendingTriggers(state);
}

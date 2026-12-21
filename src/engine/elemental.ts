import type { AffinityIndex } from '../data/types';
import { BREAK_ATK_BONUS, FORTIFY_DEF_BONUS } from './constants';
import type { ElementalOutcome, Stance } from './types';

/**
 * Returns true if `attacker` has affinity advantage over `defender`
 * according to the universal 4-affinity cycle: 0 > 1 > 2 > 3 > 0
 * (High Fantasy: Water > Fire > Wind > Earth > Water).
 */
export function hasElementalAdvantage(
  attacker: AffinityIndex,
  defender: AffinityIndex,
): boolean {
  return ((attacker + 1) % 4) === defender;
}

export interface ElementalCombatModifiers {
  outcome: ElementalOutcome;
  attackerAtkBonus: number;
  defenderDefBonus: number;
  grantsPiercing: boolean;
}

/**
 * Evaluates Initiative-Based "Break & Fortify" affinity combat rules:
 * - Break (Attacker's Advantage): +300 ATK and Piercing.
 * - Fortify (Defender's Advantage in Defense Stance): +500 DEF.
 * - Open Flank (Defender's Advantage in Attack Stance): NO affinity bonus.
 * - Neutral: no bonus.
 */
export function evaluateElementalCombat(
  attackerAffinity: AffinityIndex,
  defenderAffinity: AffinityIndex,
  defenderStance: Stance,
): ElementalCombatModifiers {
  if (hasElementalAdvantage(attackerAffinity, defenderAffinity)) {
    return {
      outcome: 'BREAK',
      attackerAtkBonus: BREAK_ATK_BONUS,
      defenderDefBonus: 0,
      grantsPiercing: true,
    };
  }

  if (hasElementalAdvantage(defenderAffinity, attackerAffinity)) {
    if (defenderStance === 'DEFENSE') {
      return {
        outcome: 'FORTIFY',
        attackerAtkBonus: 0,
        defenderDefBonus: FORTIFY_DEF_BONUS,
        grantsPiercing: false,
      };
    }
    return {
      outcome: 'OPEN_FLANK',
      attackerAtkBonus: 0,
      defenderDefBonus: 0,
      grantsPiercing: false,
    };
  }

  return {
    outcome: 'NEUTRAL',
    attackerAtkBonus: 0,
    defenderDefBonus: 0,
    grantsPiercing: false,
  };
}

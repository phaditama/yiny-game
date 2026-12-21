import {
  isAffinityIndex,
  isTagIndex,
  isUnitCard,
  type CardCategory,
  type CardDefinition,
  type EffectDefinition,
  type EffectTrigger,
} from '../data/types';

export type ValidationSeverity = 'ERROR' | 'WARNING';

export interface ValidationIssue {
  code: string;
  severity: ValidationSeverity;
  message: string;
  field?: string;
}

export interface BlueprintValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export const UNIVERSE_ART_PATH_RE = /^\/universes\/[a-z0-9-]+\/art\/[a-z0-9-]+\.webp$/;
const RESERVED_AFFINITY_NAMES = new Set<string>(['Light', 'Dark']);
const BANNED_SUBTYPES = new Set<string>([
  'Quick-Play',
  'Ritual',
  'Continuous',
  'Equip Trap',
  'Continuous Trap',
  'Skill',
]);

export const TRIGGER_TO_EXPECTED_SUBTYPE: Record<
  EffectTrigger,
  { categories: CardCategory[]; subtype: string }
> = {
  ON_DEPLOY: {
    categories: ['Special Unit', 'Evolved Unit'],
    subtype: 'On Deploy',
  },
  ON_REVEAL: {
    categories: ['Special Unit', 'Evolved Unit'],
    subtype: 'On Reveal',
  },
  ON_FALLEN: {
    categories: ['Special Unit', 'Evolved Unit'],
    subtype: 'On Fallen',
  },
  ACTIVE_OPT: {
    categories: ['Special Unit', 'Evolved Unit'],
    subtype: 'Active (Once per turn)',
  },
  ONGOING: {
    categories: ['Special Unit', 'Evolved Unit'],
    subtype: 'Ongoing',
  },
  INSTANT: {
    categories: ['Spell Card'],
    subtype: 'Instant',
  },
  RELIC: {
    categories: ['Spell Card'],
    subtype: 'Relic / Gear',
  },
  AURA: {
    categories: ['Spell Card'],
    subtype: 'Aura',
  },
  DIVINE_INTERVENTION: {
    categories: ['Divine Intervention'],
    subtype: 'Field',
  },
  SNARE: {
    categories: ['Trap Card'],
    subtype: 'Snare',
  },
  COUNTER: {
    categories: ['Trap Card'],
    subtype: 'Counter',
  },
};

/**
 * Validates an `EffectDefinition` against the YINY Master Blueprint rules.
 */
export function validateEffectDefinition(
  effect: EffectDefinition,
): BlueprintValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!effect.id || !/^[A-Z0-9_]+$/.test(effect.id)) {
    errors.push({
      code: 'INVALID_EFFECT_ID',
      severity: 'ERROR',
      field: 'id',
      message: 'Effect ID must be UPPER_SNAKE_CASE (A-Z, 0-9, _).',
    });
  }

  if (!effect.name || effect.name.trim().length < 2) {
    errors.push({
      code: 'MISSING_EFFECT_NAME',
      severity: 'ERROR',
      field: 'name',
      message: 'Effect must have a descriptive name.',
    });
  }

  if (effect.mode === 'CUSTOM_CODE') {
    warnings.push({
      code: 'CUSTOM_CODE_UNIMPLEMENTED',
      severity: 'WARNING',
      field: 'mode',
      message:
        'Needs Engine Code: CUSTOM_CODE effects are spec-only drafts and will not execute in matches until coded.',
    });
    if (!effect.customSpecText || effect.customSpecText.trim().length < 10) {
      errors.push({
        code: 'MISSING_CUSTOM_SPEC',
        severity: 'ERROR',
        field: 'customSpecText',
        message: 'CUSTOM_CODE effects must include a clear rules specification.',
      });
    }
    return { valid: errors.length === 0, errors, warnings };
  }

  // BLOCK mode validation
  if (effect.steps.length < 1 || effect.steps.length > 2) {
    errors.push({
      code: 'INVALID_STEP_COUNT',
      severity: 'ERROR',
      field: 'steps',
      message: 'Block effects must have 1 or 2 atomic steps (keep YINY concise and bloat-free).',
    });
  }

  // Special Unit HOPT guardrail
  const isTriggeredUnitEffect =
    effect.trigger === 'ON_DEPLOY' ||
    effect.trigger === 'ON_REVEAL' ||
    effect.trigger === 'ON_FALLEN' ||
    effect.trigger === 'ACTIVE_OPT';
  if (isTriggeredUnitEffect && !effect.hardOncePerTurn) {
    warnings.push({
      code: 'MISSING_HOPT',
      severity: 'WARNING',
      field: 'hardOncePerTurn',
      message:
        'YINY guardrail: Special Unit activated/triggered effects should default to Hard Once Per Turn.',
    });
  }

  // Cost validation
  if (effect.cost?.kind === 'PAY_HP') {
    if (effect.cost.amount <= 0 || effect.cost.amount >= 4000) {
      errors.push({
        code: 'INVALID_HP_COST',
        severity: 'ERROR',
        field: 'cost',
        message: 'HP cost must be between 1 and 3999 (Starting HP is 4,000).',
      });
    }
  } else if (effect.cost?.kind === 'DISCARD_SELF') {
    if (effect.cost.count < 1 || effect.cost.count > 3) {
      errors.push({
        code: 'INVALID_DISCARD_COST',
        severity: 'ERROR',
        field: 'cost',
        message: 'Discard cost must be 1–3 cards.',
      });
    }
  }

  // Condition vs trigger compatibility
  if (
    (effect.condition?.kind === 'ATTACKER_ATK_AT_LEAST' ||
      effect.condition?.kind === 'ON_DEPLOY_OR_PROMOTE') &&
    effect.trigger !== 'SNARE'
  ) {
    errors.push({
      code: 'INVALID_CONDITION_TRIGGER',
      severity: 'ERROR',
      field: 'condition',
      message: `${effect.condition.kind} condition is only valid on Snare Traps.`,
    });
  }
  if (
    (effect.condition?.kind === 'ON_COMBAT_DESTROY_ALIVE' ||
      effect.condition?.kind === 'ON_COMBAT_DAMAGE') &&
    effect.trigger !== 'ONGOING'
  ) {
    errors.push({
      code: 'INVALID_CONDITION_TRIGGER',
      severity: 'ERROR',
      field: 'condition',
      message: `${effect.condition.kind} trigger is only valid on Ongoing Unit effects.`,
    });
  }
  if (effect.condition?.kind === 'ON_COMBAT_DAMAGE' && !effect.hardOncePerTurn) {
    warnings.push({
      code: 'MISSING_HOPT',
      severity: 'WARNING',
      field: 'hardOncePerTurn',
      message: 'Combat Damage unit triggers should enforce Hard Once Per Turn.',
    });
  }

  const continuousTriggers = new Set<EffectTrigger>([
    'ONGOING',
    'RELIC',
    'AURA',
    'DIVINE_INTERVENTION',
  ]);

  effect.steps.forEach((step, idx) => {
    const field = `steps[${idx}]`;

    if (step.action === 'MODIFY_STATS') {
      if (step.atkDelta === 0 && step.defDelta === 0) {
        errors.push({
          code: 'ZERO_STAT_DELTA',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Stat modifier cannot have both 0 ATK and 0 DEF delta.`,
        });
      }
      if (
        step.duration === 'CONTINUOUS' &&
        !continuousTriggers.has(effect.trigger)
      ) {
        errors.push({
          code: 'CONTINUOUS_ON_NON_CONTINUOUS_TRIGGER',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Continuous stat modifiers require Ongoing, Relic, Aura, or Divine Intervention timing.`,
        });
      }
      if (step.target === 'EQUIPPED_UNIT' && effect.trigger !== 'RELIC') {
        errors.push({
          code: 'EQUIPPED_TARGET_REQUIRES_RELIC',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: EQUIPPED_UNIT target is only valid on Relic / Gear Spells.`,
        });
      }
      if (effect.trigger === 'RELIC' && step.target !== 'EQUIPPED_UNIT') {
        warnings.push({
          code: 'RELIC_NON_EQUIPPED_TARGET',
          severity: 'WARNING',
          field,
          message: `Step ${idx + 1}: Relic / Gear Spells normally target EQUIPPED_UNIT.`,
        });
      }
      if (
        (step.target === 'OTHER_ALLY_UNIT' ||
          step.target === 'ALLY_UNIT' ||
          step.target === 'ENEMY_UNIT') &&
        step.duration === 'CONTINUOUS'
      ) {
        errors.push({
          code: 'TARGETED_STAT_MUST_BE_EOT',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Single-target unit stat buffs/debuffs should use UNTIL_END_OF_TURN duration.`,
        });
      }
    }

    if (step.action === 'GRANT_KEYWORD') {
      if (!continuousTriggers.has(effect.trigger)) {
        errors.push({
          code: 'KEYWORD_REQUIRES_CONTINUOUS',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Piercing keyword grant requires Ongoing, Relic, Aura, or Divine Intervention timing.`,
        });
      }
      if (step.target === 'EQUIPPED_UNIT' && effect.trigger !== 'RELIC') {
        errors.push({
          code: 'EQUIPPED_TARGET_REQUIRES_RELIC',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: EQUIPPED_UNIT keyword target requires Relic / Gear timing.`,
        });
      }
    }

    if (step.action === 'EVOLVE_SUMMON' && effect.trigger !== 'INSTANT') {
      errors.push({
        code: 'EVOLVE_REQUIRES_INSTANT',
        severity: 'ERROR',
        field,
        message: `Step ${idx + 1}: EVOLVE_SUMMON is only supported on Instant Spell Cards.`,
      });
    }

    if (
      (step.action === 'NEGATE_ACTIVATION' || step.action === 'COUNTER_NEGATE_PAY') &&
      effect.trigger !== 'COUNTER'
    ) {
      errors.push({
        code: 'NEGATE_REQUIRES_COUNTER',
        severity: 'ERROR',
        field,
        message: `Step ${idx + 1}: ${step.action} is only allowed on Counter Traps (Counter Hierarchy).`,
      });
    }

    if (
      (step.action === 'NEGATE_ATTACK' ||
        step.action === 'DESTROY_ATTACKER' ||
        step.action === 'REFLECT_ATTACK_DAMAGE') &&
      effect.trigger !== 'SNARE'
    ) {
      errors.push({
        code: 'ATTACK_TRAP_REQUIRES_SNARE',
        severity: 'ERROR',
        field,
        message: `Step ${idx + 1}: ${step.action} is only allowed on Snare Traps.`,
      });
    }

    if (step.action === 'MILL_RESERVE' && (step.count < 1 || step.count > 3)) {
      errors.push({
        code: 'INVALID_MILL_COUNT',
        severity: 'ERROR',
        field,
        message: `Step ${idx + 1}: MILL_RESERVE count must be between 1 and 3 (20-card Reserve format guardrail).`,
      });
    }

    if (step.action === 'EXILE_FROM_DISCARD' && (step.count < 1 || step.count > 2)) {
      errors.push({
        code: 'INVALID_EXILE_COUNT',
        severity: 'ERROR',
        field,
        message: `Step ${idx + 1}: EXILE_FROM_DISCARD count must be 1 or 2.`,
      });
    }

    if (step.action === 'MODAL_CHOICE') {
      if (!Array.isArray(step.options) || step.options.length !== 2) {
        errors.push({
          code: 'INVALID_MODAL_OPTIONS',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: MODAL_CHOICE must define exactly 2 options for 390px mobile UX.`,
        });
      } else {
        for (const opt of step.options) {
          if (!opt.label || opt.label.trim().length === 0 || opt.label.length > 32) {
            warnings.push({
              code: 'MODAL_LABEL_LENGTH',
              severity: 'WARNING',
              field,
              message: `Step ${idx + 1}: Modal choice labels should be concise (1–32 chars) for portrait mobile buttons.`,
            });
          }
        }
      }
    }

    if (step.action === 'AURA_LOCK' && !continuousTriggers.has(effect.trigger)) {
      errors.push({
        code: 'AURA_LOCK_REQUIRES_CONTINUOUS',
        severity: 'ERROR',
        field,
        message: `Step ${idx + 1}: AURA_LOCK requires Ongoing, Aura, or Field timing.`,
      });
    }

    if (step.action === 'MULTI_ATTACK' && (step.maxAttacks < 2 || step.maxAttacks > 3)) {
      errors.push({
        code: 'INVALID_MULTI_ATTACK',
        severity: 'ERROR',
        field,
        message: `Step ${idx + 1}: MULTI_ATTACK maxAttacks must be 2 or 3.`,
      });
    }

    if (step.action === 'DISCARD') {
      if (
        step.discardMode !== 'OWN_HAND' &&
        step.discardMode !== 'OPPONENT_BLIND' &&
        step.discardMode !== 'OPPONENT_REVEALED'
      ) {
        errors.push({
          code: 'MISSING_DISCARD_MODE',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Discard effects must explicitly declare OWN_HAND, OPPONENT_BLIND, or OPPONENT_REVEALED.`,
        });
      }
      if (step.count < 1 || step.count > 3) {
        errors.push({
          code: 'INVALID_DISCARD_COUNT',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Discard count must be 1–3 cards.`,
        });
      }
    }

    if (step.action === 'DEAL_EFFECT_DAMAGE') {
      const isScaledByAtk =
        step.scaling === 'ATTACKER_ATK' || step.scaling === 'TARGET_ATK';
      if (!isScaledByAtk && step.amount <= 0) {
        errors.push({
          code: 'INVALID_DAMAGE_AMOUNT',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Effect Damage must be greater than 0.`,
        });
      } else if (!isScaledByAtk && step.amount > 1000) {
        warnings.push({
          code: 'HIGH_BURN_DAMAGE',
          severity: 'WARNING',
          field,
          message: `Step ${idx + 1}: ${step.amount} Effect Damage is very high for a 4,000 HP format (typical range: 300–600).`,
        });
      }
    }

    if (step.action === 'HEAL_HP') {
      if (step.amount <= 0) {
        errors.push({
          code: 'INVALID_HEAL_AMOUNT',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Heal amount must be greater than 0.`,
        });
      } else if (step.amount > 1500) {
        warnings.push({
          code: 'HIGH_HEAL_AMOUNT',
          severity: 'WARNING',
          field,
          message: `Step ${idx + 1}: Healing ${step.amount} HP is above typical 4,000 HP pacing.`,
        });
      }
    }

    if (step.action === 'DRAW_CARDS') {
      if (step.count < 1 || step.count > 3) {
        errors.push({
          code: 'INVALID_DRAW_COUNT',
          severity: 'ERROR',
          field,
          message: `Step ${idx + 1}: Draw count must be 1–3 cards.`,
        });
      } else if (step.count >= 2 && effect.steps.length === 1) {
        warnings.push({
          code: 'UNCONDITIONAL_MULTI_DRAW',
          severity: 'WARNING',
          field,
          message: `Step ${idx + 1}: Drawing ${step.count} cards without a cost/discard is very strong in a 20-card Reserve format.`,
        });
      }
    }

    if (
      (step.action === 'SEARCH_RESERVE' ||
        step.action === 'RECOVER_FROM_FALLEN') &&
      step.count !== 1
    ) {
      warnings.push({
        code: 'MULTI_SEARCH_WARNING',
        severity: 'WARNING',
        field,
        message: `Step ${idx + 1}: Engine prompts select 1 card at a time; set count to 1.`,
      });
    }
  });

  // Ongoing continuous vs triggered check
  const allowedOngoingSteps = new Set<string>([
    'MODIFY_STATS',
    'GRANT_KEYWORD',
    'AURA_LOCK',
    'AUTO_RETURN_TO_HAND_END',
    'EXILE_COMBAT_DEFEATED',
    'CAN_ATTACK_DIRECTLY',
    'MULTI_ATTACK',
    'REDIRECT_ATTACK_TARGET',
    'PROTECT_FROM_DESTRUCTION',
    'FRAGILE_IF_TARGETED',
    'DISABLE_STRATEGY_TYPE',
    'SPECIAL_DEPLOY_TO_OPPONENT',
    'FREE_PROMOTE_CONDITION',
  ]);
  if (
    effect.trigger === 'ONGOING' &&
    effect.condition?.kind !== 'ON_COMBAT_DESTROY_ALIVE' &&
    effect.condition?.kind !== 'ON_COMBAT_DAMAGE'
  ) {
    const hasNonContinuous = effect.steps.some(
      (s) => !allowedOngoingSteps.has(s.action),
    );
    if (hasNonContinuous) {
      errors.push({
        code: 'ONGOING_INVALID_STEP',
        severity: 'ERROR',
        field: 'steps',
        message:
          'Ongoing effects without a combat trigger condition can only use continuous passive/aura steps.',
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates a `CardDefinition` against the YINY Master Blueprint (stat curves, zones,
 * element/race guardrails, effect bindings, and artwork path safety).
 */
export function validateCardDefinition(
  card: CardDefinition,
  allCards: readonly CardDefinition[],
  allEffects: Readonly<Record<string, EffectDefinition>>,
): BlueprintValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!card.id || !/^[A-Za-z0-9-]+$/.test(card.id)) {
    errors.push({
      code: 'INVALID_CARD_ID',
      severity: 'ERROR',
      field: 'id',
      message: 'Card ID must use letters, digits, and hyphens only (e.g., CT-01, SET1-01).',
    });
  }

  if (!card.name || card.name.trim().length < 2) {
    errors.push({
      code: 'MISSING_CARD_NAME',
      severity: 'ERROR',
      field: 'name',
      message: 'Card must have a name.',
    });
  }

  // Option B Artwork Path Check (never Base64!)
  if (card.imagePath !== undefined && card.imagePath !== '') {
    if (card.imagePath.startsWith('data:')) {
      errors.push({
        code: 'BASE64_ART_FORBIDDEN',
        severity: 'ERROR',
        field: 'imagePath',
        message:
          'Never embed Base64 images in card JSON; store .webp files in public/universes/<universeId|shared>/art/.',
      });
    } else if (
      card.imagePath.includes('..') ||
      !UNIVERSE_ART_PATH_RE.test(card.imagePath)
    ) {
      errors.push({
        code: 'INVALID_ART_PATH',
        severity: 'ERROR',
        field: 'imagePath',
        message:
          'imagePath must follow "/universes/<universeId|shared>/art/<slug>.webp" (lowercase letters, digits, hyphens).',
      });
    }
  }

  // Banned subtypes check
  if (card.subtype && BANNED_SUBTYPES.has(card.subtype)) {
    errors.push({
      code: 'BANNED_SUBTYPE',
      severity: 'ERROR',
      field: 'subtype',
      message: `Subtype "${card.subtype}" is banned in YINY (no Quick-Play, Ritual, Continuous/Equip Traps, or Skill Cards).`,
    });
  }

  // Zone separation (cast to string for runtime validation of malformed Studio/JSON edits)
  const rawCategory = card.category as string;
  const rawDeckZone = card.deckZone as string;
  if (rawCategory === 'Evolved Unit' && rawDeckZone !== 'Evolution Zone') {
    errors.push({
      code: 'WRONG_DECK_ZONE',
      severity: 'ERROR',
      field: 'deckZone',
      message: 'Evolved Units must belong to the Evolution Zone.',
    });
  }
  if (rawCategory !== 'Evolved Unit' && rawDeckZone !== 'Reserve Zone') {
    errors.push({
      code: 'WRONG_DECK_ZONE',
      severity: 'ERROR',
      field: 'deckZone',
      message: `${rawCategory} cards must belong to the Reserve Zone.`,
    });
  }

  // Unit-specific checks
  if (isUnitCard(card)) {
    const rawAffinity = card.affinityIndex as unknown;
    const legacyElement = (card as unknown as { element?: unknown }).element;
    if (
      (typeof rawAffinity === 'string' && RESERVED_AFFINITY_NAMES.has(rawAffinity)) ||
      (typeof legacyElement === 'string' && RESERVED_AFFINITY_NAMES.has(legacyElement))
    ) {
      errors.push({
        code: 'RESERVED_ELEMENT',
        severity: 'ERROR',
        field: 'affinityIndex',
        message:
          'Reserved affinities (Light/Dark) are not enabled yet; use AffinityIndex 0, 1, 2, or 3.',
      });
    } else if (!isAffinityIndex(rawAffinity)) {
      errors.push({
        code: 'INVALID_AFFINITY_INDEX',
        severity: 'ERROR',
        field: 'affinityIndex',
        message: 'Unit must have a valid affinityIndex (0, 1, 2, or 3).',
      });
    }

    if (!isTagIndex(card.tagIndex)) {
      errors.push({
        code: 'INVALID_TAG_INDEX',
        severity: 'ERROR',
        field: 'tagIndex',
        message: 'Unit must have a valid tagIndex (0, 1, 2, 3, or 4).',
      });
    }

    if (card.level < 1 || card.level > 10 || !Number.isInteger(card.level)) {
      errors.push({
        code: 'INVALID_LEVEL',
        severity: 'ERROR',
        field: 'level',
        message: 'Unit Level must be an integer between 1 and 10.',
      });
    }

    if (card.atk < 0 || card.def < 0) {
      errors.push({
        code: 'NEGATIVE_STATS',
        severity: 'ERROR',
        field: 'atk',
        message: 'Unit ATK and DEF cannot be negative.',
      });
    }

    // Master Blueprint Stat Curve Guidance (warnings for above-curve stats, errors for extreme outliers)
    if (card.atk > 3500 || card.def > 3500) {
      errors.push({
        code: 'STAT_CAP_EXCEEDED',
        severity: 'ERROR',
        field: 'atk',
        message: 'Stats above 3500 break the 4,000 HP format balance.',
      });
    } else if (card.level <= 4) {
      const atkCap = card.category === 'Normal Unit' ? 1900 : 1700;
      const defCap = card.category === 'Normal Unit' ? 2000 : 1700;
      if (card.atk > atkCap) {
        warnings.push({
          code: 'ABOVE_STAT_CURVE',
          severity: 'WARNING',
          field: 'atk',
          message: `Lv ${card.level} ${card.category} ATK (${card.atk}) exceeds recommended free-deploy cap (${atkCap}).`,
        });
      }
      if (card.def > defCap) {
        warnings.push({
          code: 'ABOVE_STAT_CURVE',
          severity: 'WARNING',
          field: 'def',
          message: `Lv ${card.level} ${card.category} DEF (${card.def}) exceeds recommended free-deploy cap (${defCap}).`,
        });
      }
    } else if (card.level <= 6) {
      const atkCap = card.category === 'Normal Unit' ? 2500 : 2400;
      if (card.atk > atkCap) {
        warnings.push({
          code: 'ABOVE_STAT_CURVE',
          severity: 'WARNING',
          field: 'atk',
          message: `Lv ${card.level} (1-Sacrifice) ATK (${card.atk}) exceeds typical tier ceiling (${atkCap}).`,
        });
      }
    } else if (card.level >= 7) {
      const atkCap = card.category === 'Evolved Unit' ? 3000 : 2900;
      if (card.atk > atkCap) {
        warnings.push({
          code: 'ABOVE_STAT_CURVE',
          severity: 'WARNING',
          field: 'atk',
          message: `Lv ${card.level} ace ATK (${card.atk}) exceeds typical tier ceiling (${atkCap}).`,
        });
      }
    }

    // Normal Unit vs Special / Evolved Unit effect guardrails
    if (card.category === 'Normal Unit') {
      if (card.effectId !== null) {
        errors.push({
          code: 'NORMAL_UNIT_HAS_EFFECT',
          severity: 'ERROR',
          field: 'effectId',
          message: 'Normal Units cannot have an effectId.',
        });
      }
      if (card.subtype !== null) {
        errors.push({
          code: 'NORMAL_UNIT_HAS_SUBTYPE',
          severity: 'ERROR',
          field: 'subtype',
          message: 'Normal Units cannot have a keyword subtype.',
        });
      }
    }

    // Evolved Unit materials check (matched by canonical card.id)
    if (card.category === 'Evolved Unit') {
      if (!card.materials || card.materials.length < 2) {
        errors.push({
          code: 'MISSING_EVOLUTION_MATERIALS',
          severity: 'ERROR',
          field: 'materials',
          message: 'Evolved Units must list at least 2 canonical material card IDs.',
        });
      } else {
        const knownIds = new Set(allCards.map((c) => c.id));
        for (const matId of card.materials) {
          if (!knownIds.has(matId)) {
            warnings.push({
              code: 'UNKNOWN_MATERIAL_ID',
              severity: 'WARNING',
              field: 'materials',
              message: `Evolution material ID "${matId}" does not match any card ID in the active pool.`,
            });
          }
        }
      }
    }
  } else {
    // Non-unit cards (Spell, Divine Intervention / Field, Trap)
    const nonUnit = card as unknown as {
      category: string;
      affinityIndex: unknown;
      tagIndex: unknown;
      level: unknown;
    };
    if (
      nonUnit.affinityIndex !== null ||
      nonUnit.tagIndex !== null ||
      nonUnit.level !== null
    ) {
      errors.push({
        code: 'NON_UNIT_HAS_UNIT_FIELDS',
        severity: 'ERROR',
        field: 'affinityIndex',
        message: `${nonUnit.category} cards must have null affinityIndex, tagIndex, level, atk, and def.`,
      });
    }
  }

  // Effect binding validation (for all non-Normal cards)
  if (card.category !== 'Normal Unit') {
    if (!card.effectId) {
      errors.push({
        code: 'MISSING_EFFECT_ID',
        severity: 'ERROR',
        field: 'effectId',
        message: `${card.category} must be assigned an Effect from effects.json.`,
      });
    } else {
      const effect = allEffects[card.effectId];
      if (!effect) {
        errors.push({
          code: 'UNKNOWN_EFFECT_ID',
          severity: 'ERROR',
          field: 'effectId',
          message: `Effect ID "${card.effectId}" was not found in effects.json.`,
        });
      } else {
        const expected = TRIGGER_TO_EXPECTED_SUBTYPE[effect.trigger];
        if (expected) {
          if (!expected.categories.includes(card.category)) {
            errors.push({
              code: 'TRIGGER_CATEGORY_MISMATCH',
              severity: 'ERROR',
              field: 'effectId',
              message: `Effect "${effect.id}" (${effect.trigger}) cannot be assigned to a ${card.category}.`,
            });
          } else if (card.subtype !== expected.subtype) {
            errors.push({
              code: 'TRIGGER_SUBTYPE_MISMATCH',
              severity: 'ERROR',
              field: 'subtype',
              message: `Card subtype "${card.subtype}" does not match effect trigger ${effect.trigger} (expected "${expected.subtype}").`,
            });
          }
        }

        const effResult = validateEffectDefinition(effect);
        errors.push(...effResult.errors);
        warnings.push(...effResult.warnings);
      }
    }
  }

  // Banned damage-type wording guard in card text
  const lowerText = card.text.toLowerCase();
  if (
    /\b(poison|magic damage|physical damage|true damage|burn damage)\b/.test(
      lowerText,
    )
  ) {
    errors.push({
      code: 'INVALID_DAMAGE_TYPE',
      severity: 'ERROR',
      field: 'text',
      message:
        'YINY only uses "Combat Damage" and "Effect Damage" (no poison/magic/physical/burn damage types).',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

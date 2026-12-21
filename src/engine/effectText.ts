import { DEFAULT_GLOSSARY, getCardById } from '../data';
import type {
  AffinityIndex,
  CardCategory,
  EffectCondition,
  EffectCost,
  EffectDefinition,
  EffectStep,
  EffectTrigger,
  TagIndex,
  UniverseGlossary,
} from '../data/types';

// === LOCKED UNIVERSAL RULES LABELS (INVARIANT ACROSS ALL UNIVERSES) ===

export const UNIVERSAL_ZONE_LABELS = {
  unitZone: 'Unit Zone',
  strategyZone: 'Strategy Zone',
  fieldZone: 'Field Zone',
  evolutionZone: 'Evolution Zone',
  discardZone: 'Discard Zone',
  reserveZone: 'Reserve Zone',
  voidZone: 'Void Zone',
} as const;

export const UNIVERSAL_CATEGORY_LABELS = {
  spell: 'Spell',
  field: 'Field',
  trap: 'Trap',
} as const;

export const UNIVERSAL_TRIGGER_LABELS = {
  ON_DEPLOY: 'On Deploy',
  ON_REVEAL: 'On Reveal',
  ON_FALLEN: 'On Exit',
  ACTIVE_OPT: 'Active (Once per turn)',
  ONGOING: 'Ongoing',
  AURA: 'Aura',
} as const;

function joinList(items: string[], conjunction: 'or' | 'and' = 'or'): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} ${conjunction} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, ${conjunction} ${items[items.length - 1]}`;
}

function getAffinityLabel(
  index: AffinityIndex,
  glossary: UniverseGlossary,
): string {
  return glossary.affinities[index]?.label ?? `Affinity ${index}`;
}

function getTagLabel(index: TagIndex, glossary: UniverseGlossary): string {
  return glossary.tags[index]?.label ?? `Tag ${index}`;
}

function formatAffinityTagFilter(
  affinityIndices: AffinityIndex[] | undefined,
  tagIndices: TagIndex[] | undefined,
  glossary: UniverseGlossary,
  conjunction: 'or' | 'and' = 'or',
): string {
  const parts: string[] = [];
  if (affinityIndices && affinityIndices.length > 0) {
    parts.push(
      joinList(
        affinityIndices.map((idx) => getAffinityLabel(idx, glossary)),
        conjunction,
      ),
    );
  }
  if (tagIndices && tagIndices.length > 0) {
    parts.push(
      joinList(
        tagIndices.map((idx) => getTagLabel(idx, glossary)),
        conjunction,
      ),
    );
  }
  return parts.join(' ');
}

function formatStatDeltaPhrase(atkDelta: number, defDelta: number): string {
  const parts: string[] = [];
  if (atkDelta !== 0) {
    parts.push(`${atkDelta > 0 ? `+${atkDelta}` : atkDelta} ATK`);
  }
  if (defDelta !== 0) {
    parts.push(`${defDelta > 0 ? `+${defDelta}` : defDelta} DEF`);
  }
  if (parts.length === 0) return '+0 ATK';
  return parts.join(' and ');
}

function formatStatVerbAndDelta(atkDelta: number, defDelta: number): string {
  if (atkDelta < 0 && defDelta === 0) {
    return `loses ${Math.abs(atkDelta)} ATK`;
  }
  if (defDelta < 0 && atkDelta === 0) {
    return `loses ${Math.abs(defDelta)} DEF`;
  }
  if (atkDelta < 0 && defDelta < 0) {
    return `loses ${Math.abs(atkDelta)} ATK and ${Math.abs(defDelta)} DEF`;
  }
  return `gains ${formatStatDeltaPhrase(atkDelta, defDelta)}`;
}

function formatStatVerbPlural(atkDelta: number, defDelta: number): string {
  if (atkDelta < 0 && defDelta === 0) {
    return `lose ${Math.abs(atkDelta)} ATK`;
  }
  if (defDelta < 0 && atkDelta === 0) {
    return `lose ${Math.abs(defDelta)} DEF`;
  }
  if (atkDelta < 0 && defDelta < 0) {
    return `lose ${Math.abs(atkDelta)} ATK and ${Math.abs(defDelta)} DEF`;
  }
  return `gain ${formatStatDeltaPhrase(atkDelta, defDelta)}`;
}

function triggerPrefix(trigger: EffectTrigger): string {
  switch (trigger) {
    case 'ON_DEPLOY':
      return `${UNIVERSAL_TRIGGER_LABELS.ON_DEPLOY}: `;
    case 'ON_REVEAL':
      return `${UNIVERSAL_TRIGGER_LABELS.ON_REVEAL}: `;
    case 'ON_FALLEN':
      return `${UNIVERSAL_TRIGGER_LABELS.ON_FALLEN}: `;
    case 'ACTIVE_OPT':
      return `${UNIVERSAL_TRIGGER_LABELS.ACTIVE_OPT}: `;
    case 'ONGOING':
      return `${UNIVERSAL_TRIGGER_LABELS.ONGOING}: `;
    case 'AURA':
      return `${UNIVERSAL_TRIGGER_LABELS.AURA}: `;
    default:
      return '';
  }
}

function formatCostPrefix(cost?: EffectCost): string {
  if (!cost || cost.kind === 'NONE') return '';
  if (cost.kind === 'PAY_HP') {
    return `Pay ${cost.amount} HP`;
  }
  if (cost.kind === 'DISCARD_SELF') {
    return `Discard ${cost.count} card${cost.count === 1 ? '' : 's'} from your hand`;
  }
  if (cost.kind === 'SACRIFICE_OWN_X') {
    return `Sacrifice ${cost.count} unit${cost.count === 1 ? '' : 's'} from your ${UNIVERSAL_ZONE_LABELS.unitZone}`;
  }
  if (cost.kind === 'SKIP_NEXT_DRAW') {
    return 'Skip your next Draw Phase';
  }
  return '';
}

function formatConditionPrefix(
  condition: EffectCondition | undefined,
  glossary: UniverseGlossary,
): string {
  if (!condition || condition.kind === 'NONE') return '';
  if (condition.kind === 'ON_COMBAT_DESTROY_ALIVE') {
    const destroyVerb = glossary.verbs?.destroy ?? 'destroy';
    const thirdPersonDestroy = destroyVerb.endsWith('s')
      ? destroyVerb
      : `${destroyVerb}s`;
    return `If this unit ${thirdPersonDestroy} an enemy unit in combat and survives, `;
  }
  if (condition.kind === 'ON_COMBAT_DAMAGE') {
    return 'When this unit deals Combat Damage to your opponent, ';
  }
  if (condition.kind === 'ON_DEPLOY_OR_PROMOTE') {
    const deployVerb = glossary.verbs?.deploy ?? 'Deploy';
    const promoteVerb = glossary.verbs?.promote ?? 'Promote';
    return `When a unit is ${deployVerb}ed or ${promoteVerb}d, `;
  }
  if (condition.kind === 'ATTACKER_ATK_AT_LEAST') {
    return `if the attacking unit has ${condition.amount} or higher ATK, `;
  }
  if (condition.kind === 'FREE_PROMOTE_CONDITION') {
    const conds: string[] = [];
    if (condition.emptyOwnField) conds.push(`your ${UNIVERSAL_ZONE_LABELS.unitZone} is empty`);
    if (condition.minEnemyUnits) {
      conds.push(`your opponent controls ${condition.minEnemyUnits}+ units`);
    }
    return conds.length > 0 ? `If ${conds.join(' and ')}, ` : '';
  }
  return '';
}

function describeStep(
  step: EffectStep,
  trigger: EffectTrigger,
  glossary: UniverseGlossary,
  condition?: EffectCondition,
): string {
  const playerTitle = glossary.playerTitle?.trim() || 'Commander';
  const destroyVerb = glossary.verbs?.destroy ?? 'destroy';
  const exileVerb = glossary.verbs?.exile ?? 'exile';
  const evolveVerb = glossary.verbs?.evolve ?? 'Evolve';
  const spellLabel = glossary.categories.spell || UNIVERSAL_CATEGORY_LABELS.spell;
  const trapLabel = glossary.categories.trap || UNIVERSAL_CATEGORY_LABELS.trap;
  const auraLabel = glossary.subtypes.aura || 'Aura';
  const relicLabel = glossary.subtypes.relic || 'Relic';

  switch (step.action) {
    case 'MODIFY_STATS': {
      const dur =
        step.duration === 'UNTIL_END_OF_TURN' ? ' until the end of this turn' : '';
      const stanceTxt =
        step.stanceFilter === 'DEFENSE'
          ? ' in Defense Stance'
          : step.stanceFilter === 'ATTACK'
            ? ' in Attack Stance'
            : '';

      if (step.target === 'EQUIPPED_UNIT') {
        const burnSuffix =
          step.endPhaseBurn && step.endPhaseBurn > 0
            ? `, and deal ${step.endPhaseBurn} Effect Damage to its controller during their End Phase`
            : '';
        return `Equip to 1 face-up unit. It ${formatStatVerbAndDelta(step.atkDelta, step.defDelta)}${dur}${burnSuffix}`;
      }
      if (step.target === 'SELF') {
        return `this unit ${formatStatVerbAndDelta(step.atkDelta, step.defDelta)}${stanceTxt}${dur}`;
      }
      if (step.target === 'ALL_UNITS') {
        const filter = formatAffinityTagFilter(
          step.affinityIndices,
          step.tagIndices,
          glossary,
          'and',
        );
        const subject = filter ? `All ${filter} units` : 'All units';
        return `${subject}${stanceTxt} ${formatStatVerbPlural(step.atkDelta, step.defDelta)}${dur}`;
      }
      if (step.target === 'OWN_UNITS') {
        const filter = formatAffinityTagFilter(
          step.affinityIndices,
          step.tagIndices,
          glossary,
          'and',
        );
        const subject = filter ? `All your ${filter} units` : 'All your units';
        return `${subject}${stanceTxt} ${formatStatVerbPlural(step.atkDelta, step.defDelta)}${dur}`;
      }
      if (step.target === 'ENEMY_UNITS') {
        const filter = formatAffinityTagFilter(
          step.affinityIndices,
          step.tagIndices,
          glossary,
          'and',
        );
        const subject = filter ? `All enemy ${filter} units` : 'All enemy units';
        return `${subject}${stanceTxt} ${formatStatVerbPlural(step.atkDelta, step.defDelta)}${dur}`;
      }
      if (step.target === 'OTHER_ALLY_UNIT') {
        const filter = formatAffinityTagFilter(
          step.affinityIndices,
          step.tagIndices,
          glossary,
          'or',
        );
        const desc = filter ? `1 other ${filter} unit you control` : '1 other unit you control';
        return `target ${desc}; it ${formatStatVerbAndDelta(step.atkDelta, step.defDelta)}${dur}`;
      }
      if (step.target === 'ALLY_UNIT') {
        const filter = formatAffinityTagFilter(
          step.affinityIndices,
          step.tagIndices,
          glossary,
          'or',
        );
        const desc = filter ? `1 face-up ${filter} unit you control` : '1 face-up unit you control';
        return `target ${desc}; it ${formatStatVerbAndDelta(step.atkDelta, step.defDelta)}${dur}`;
      }
      // ENEMY_UNIT
      const filter = formatAffinityTagFilter(
        step.affinityIndices,
        step.tagIndices,
        glossary,
        'or',
      );
      const faceUp = step.faceUpOnly !== false ? 'face-up ' : '';
      const desc = filter ? `1 ${faceUp}enemy ${filter} unit` : `1 ${faceUp}enemy unit`;
      return `target ${desc}; it ${formatStatVerbAndDelta(step.atkDelta, step.defDelta)}${dur}`;
    }

    case 'GRANT_KEYWORD': {
      if (step.target === 'EQUIPPED_UNIT') {
        return 'Equip to 1 face-up unit. It deals Piercing damage against Defense Stance units';
      }
      if (step.target === 'OWN_UNITS') {
        const filter = formatAffinityTagFilter(
          step.affinityIndices,
          undefined,
          glossary,
          'and',
        );
        const subject = filter ? `All your ${filter} units` : 'All your units';
        return `${subject} deal Piercing damage against Defense Stance units`;
      }
      return 'when this unit attacks a unit in Defense Stance, deal Piercing damage even without affinity advantage';
    }

    case 'DESTROY_UNIT': {
      const targetScope = step.targetScope ?? 'SINGLE';
      const toVoid = step.destination === 'VOID';
      const costPrefix =
        step.cost?.type === 'SACRIFICE_OWN_X'
          ? `sacrifice ${step.cost.count} unit${step.cost.count === 1 ? '' : 's'} from your ${UNIVERSAL_ZONE_LABELS.unitZone}, then `
          : '';
      const destPhrase = toVoid
        ? `${exileVerb} it to the ${UNIVERSAL_ZONE_LABELS.voidZone} (bypassing ${UNIVERSAL_TRIGGER_LABELS.ON_FALLEN})`
        : `${destroyVerb} it`;
      const destPlural = toVoid
        ? `${exileVerb} them to the ${UNIVERSAL_ZONE_LABELS.voidZone} (bypassing ${UNIVERSAL_TRIGGER_LABELS.ON_FALLEN})`
        : destroyVerb;
      const burnBothSuffix = step.dealTargetAtkToBoth
        ? ` and deal Effect Damage equal to its ATK to both ${playerTitle}s`
        : '';

      const vis =
        step.filter === 'CONCEALED'
          ? 'Concealed'
          : step.filter === 'FACE_UP'
            ? 'face-up'
            : step.filter === 'ANY'
              ? ''
              : step.faceUpOnly !== false
                ? 'face-up'
                : '';
      const filter = formatAffinityTagFilter(
        step.affinityIndices,
        step.tagIndices,
        glossary,
        'or',
      );
      const statConds: string[] = [];
      if (step.maxDef !== undefined) statConds.push(`${step.maxDef} or less DEF`);
      if (step.minAtk !== undefined) statConds.push(`${step.minAtk} or higher ATK`);
      if (step.maxAtk !== undefined) statConds.push(`${step.maxAtk} or less ATK`);
      const condSuffix =
        statConds.length > 0 ? ` with ${statConds.join(' and ')}` : '';

      if (targetScope === 'ALL' || targetScope === 'ALL_ENEMY') {
        const who = targetScope === 'ALL' ? 'all' : 'all enemy';
        const desc = [who, vis, filter].filter(Boolean).join(' ');
        if (toVoid) {
          return `${costPrefix}${exileVerb} ${desc} units${condSuffix} to the ${UNIVERSAL_ZONE_LABELS.voidZone}`;
        }
        return `${costPrefix}${destPlural} ${desc} units${condSuffix} in the ${UNIVERSAL_ZONE_LABELS.unitZone}`;
      }
      if (targetScope === 'LOWEST_ATK') {
        const who = step.target === 'ANY_UNIT' ? '' : 'enemy';
        const desc = ['the lowest-ATK', vis, who, filter].filter(Boolean).join(' ');
        return `${costPrefix}${destroyVerb} ${desc} unit${condSuffix}${toVoid ? ` (sending it to the ${UNIVERSAL_ZONE_LABELS.voidZone})` : ''}${burnBothSuffix}`;
      }

      const qualifiers: string[] = [];
      if (vis) qualifiers.push(vis);
      const scope = step.target === 'ANY_UNIT' ? '' : 'enemy';
      if (scope) qualifiers.push(scope);
      if (filter) qualifiers.push(filter);
      return `${costPrefix}target 1 ${qualifiers.join(' ')} unit${condSuffix} and ${destPhrase}${burnBothSuffix}`;
    }

    case 'DESTROY_BACKROW': {
      if (step.target === 'ENEMY_SET_STRATEGY') {
        return `${destroyVerb} 1 set card in the opponent's ${UNIVERSAL_ZONE_LABELS.strategyZone}`;
      }
      if (step.target === 'ENEMY_FACEUP_AURA_OR_RELIC') {
        return `${destroyVerb} 1 face-up ${auraLabel} or ${relicLabel} ${spellLabel} in the opponent's ${UNIVERSAL_ZONE_LABELS.strategyZone}`;
      }
      return `${destroyVerb} 1 face-up ${auraLabel} or ${relicLabel} ${spellLabel}`;
    }

    case 'RETURN_TO_HAND': {
      if (step.target === 'ENEMY_SET_STRATEGY') {
        return `return 1 set card in the opponent's ${UNIVERSAL_ZONE_LABELS.strategyZone} to their hand`;
      }
      if (step.target === 'SELF') {
        return 'return this unit to its owner\'s hand';
      }
      const faceUp = step.faceUpOnly !== false ? 'face-up ' : '';
      const who = step.target === 'ANY_UNIT' ? '' : 'enemy ';
      return `return 1 ${faceUp}${who}unit from the ${UNIVERSAL_ZONE_LABELS.unitZone} to its owner's hand`;
    }

    case 'AUTO_RETURN_TO_HAND_END':
      return 'during the End Phase, return this unit to its owner\'s hand';

    case 'RETURN_STRATEGY_TO_HAND': {
      if (step.target === 'ALL_STRATEGY') {
        return `return all cards in both ${UNIVERSAL_ZONE_LABELS.strategyZone}s to their owners' hands`;
      }
      if (step.target === 'ENEMY_STRATEGY') {
        return `return all cards in the opponent's ${UNIVERSAL_ZONE_LABELS.strategyZone} to their hand`;
      }
      return `return 1 card in the opponent's ${UNIVERSAL_ZONE_LABELS.strategyZone} to their hand`;
    }

    case 'EXILE_TO_VOID': {
      if (step.target === 'ENEMY_FALLEN_CARD') {
        return `${exileVerb} 1 card from the opponent's ${UNIVERSAL_ZONE_LABELS.discardZone} to the ${UNIVERSAL_ZONE_LABELS.voidZone}`;
      }
      const faceUp = step.faceUpOnly !== false ? 'face-up ' : '';
      return `${exileVerb} 1 ${faceUp}enemy unit to the ${UNIVERSAL_ZONE_LABELS.voidZone}`;
    }

    case 'EXILE_COMBAT_DEFEATED':
      return `any enemy unit this unit destroys in combat is sent directly to the ${UNIVERSAL_ZONE_LABELS.voidZone} instead of the ${UNIVERSAL_ZONE_LABELS.discardZone} (bypassing On Exit)`;

    case 'EXILE_FROM_DISCARD': {
      const who =
        step.target === 'OWN_DISCARD'
          ? 'your'
          : step.target === 'ENEMY_DISCARD'
            ? "the opponent's"
            : 'either';
      return `${exileVerb} ${step.count} card${step.count === 1 ? '' : 's'} from ${who} ${UNIVERSAL_ZONE_LABELS.discardZone} to the ${UNIVERSAL_ZONE_LABELS.voidZone}`;
    }

    case 'SWITCH_STANCE':
    case 'CHANGE_STANCE': {
      const targetStr =
        step.target === 'OWN_UNIT'
          ? '1 unit you control'
          : step.target === 'ANY_UNIT'
            ? `1 unit in a ${UNIVERSAL_ZONE_LABELS.unitZone}`
            : '1 enemy unit';
      const toStr =
        step.toStance === 'TOGGLE'
          ? 'the opposite stance'
          : step.toStance === 'DEFENSE'
            ? 'Defense Stance'
            : 'Attack Stance';
      return `target ${targetStr}; switch it to ${toStr}`;
    }

    case 'FORCE_CONCEAL': {
      const concealVerb = glossary.verbs?.conceal ?? 'Conceal';
      if (step.target === 'SELF') {
        return `flip this unit into ${concealVerb}ed Defense Stance`;
      }
      const targetStr =
        step.target === 'ANY_FACE_UP_UNIT'
          ? '1 face-up unit'
          : '1 face-up enemy unit';
      return `target ${targetStr}; flip it into ${concealVerb}ed Defense Stance`;
    }

    case 'AURA_LOCK': {
      const upkeep =
        step.endPhaseHpCost && step.endPhaseHpCost > 0
          ? ` (End Phase: pay ${step.endPhaseHpCost} HP or send this card to the ${UNIVERSAL_ZONE_LABELS.discardZone})`
          : '';
      if (step.mode === 'LOCK_STANCE') {
        return `units cannot manually change stance${upkeep}`;
      }
      if (step.mode === 'LOCK_ATTACK') {
        return step.atkThreshold !== undefined
          ? `units with ${step.atkThreshold} or higher ATK cannot declare attacks${upkeep}`
          : `units cannot declare attacks${upkeep}`;
      }
      if (step.mode === 'NO_CONCEAL') {
        const concealVerb = glossary.verbs?.conceal ?? 'Conceal';
        return `neither ${playerTitle} can ${concealVerb} units face-down${upkeep}`;
      }
      return `neither ${playerTitle} can Rank Up or ${exileVerb} cards from any ${UNIVERSAL_ZONE_LABELS.discardZone}${upkeep}`;
    }

    case 'DEAL_EFFECT_DAMAGE': {
      const who =
        step.target === 'SELF'
          ? 'yourself'
          : step.target === 'BOTH'
            ? `both ${playerTitle}s`
            : `the opposing ${playerTitle}`;
      const scaling = step.scaling ?? 'FLAT';
      if (scaling === 'PER_FACE_UP_SPECIAL') {
        return `deal ${step.amount} Effect Damage to ${who} for each face-up Special or Evolved Unit in any ${UNIVERSAL_ZONE_LABELS.unitZone}`;
      }
      if (scaling === 'ATTACKER_ATK') {
        return `deal Effect Damage equal to the attacking unit's ATK to ${who}`;
      }
      if (scaling === 'TARGET_ATK') {
        return `deal Effect Damage equal to the target unit's ATK to ${who}`;
      }
      return `deal ${step.amount} Effect Damage to ${who}`;
    }

    case 'REFLECT_ATTACK_DAMAGE':
      return `when an enemy unit declares an attack, negate the attack and deal Effect Damage equal to its ATK to the opposing ${playerTitle}`;

    case 'HEAL_HP': {
      const who =
        step.target === 'OPPONENT'
          ? `the opposing ${playerTitle} gains`
          : 'gain';
      return `${who} ${step.amount} HP`;
    }

    case 'DRAW_CARDS': {
      const plural = step.count === 1 ? 'card' : 'cards';
      if (step.target === 'OPPONENT') {
        return `your opponent draws ${step.count} ${plural}`;
      }
      return `draw ${step.count} ${plural}`;
    }

    case 'DISCARD': {
      const plural = step.count === 1 ? 'card' : 'cards';
      if (step.discardMode === 'OWN_HAND') {
        return `discard ${step.count} ${plural} from your hand`;
      }
      if (step.discardMode === 'OPPONENT_BLIND') {
        return `blindly pick ${step.count} ${plural} from your opponent's hand, reveal ${step.count === 1 ? 'it' : 'them'}, and discard ${step.count === 1 ? 'it' : 'them'} to their ${UNIVERSAL_ZONE_LABELS.discardZone}`;
      }
      return `reveal your opponent's hand and discard ${step.count} ${plural} to their ${UNIVERSAL_ZONE_LABELS.discardZone}`;
    }

    case 'SEARCH_RESERVE': {
      const parts: string[] = [];
      if (step.maxLevel !== undefined) parts.push(`Level ${step.maxLevel} or lower`);
      if (step.maxAtk !== undefined) parts.push(`${step.maxAtk} or less ATK`);
      const filter = formatAffinityTagFilter(
        step.affinityIndices,
        step.tagIndices,
        glossary,
        'or',
      );
      if (filter) parts.push(filter);
      parts.push(step.unitOnly !== false ? 'unit' : 'card');
      return `add ${step.count} ${parts.join(' ')} from your ${UNIVERSAL_ZONE_LABELS.reserveZone} to your hand`;
    }

    case 'DRAW_TO_COUNT': {
      const who =
        step.target === 'SELF'
          ? 'draw until you hold'
          : step.target === 'OPPONENT'
            ? 'your opponent draws until they hold'
            : `both ${playerTitle}s draw until they hold`;
      return `${who} ${step.targetHandSize} cards in hand`;
    }

    case 'COST_SKIP_NEXT_DRAW':
      return 'skip your next Draw Phase';

    case 'RANK_UP_FROM_DISCARD': {
      const rankUpVerb = glossary.verbs?.rankUp ?? 'Rank Up';
      const parts: string[] = [];
      if (step.maxLevel !== undefined) parts.push(`Level ${step.maxLevel} or lower`);
      const filter = formatAffinityTagFilter(
        step.affinityIndices,
        step.tagIndices,
        glossary,
        'or',
      );
      if (filter) parts.push(filter);
      const hpPrefix = step.hpCost ? `pay ${step.hpCost} HP, then ` : '';
      const fromZone =
        step.targetPlayer === 'OPPONENT'
          ? `the opponent's ${UNIVERSAL_ZONE_LABELS.discardZone}`
          : step.targetPlayer === 'ANY'
            ? `either ${UNIVERSAL_ZONE_LABELS.discardZone}`
            : `your ${UNIVERSAL_ZONE_LABELS.discardZone}`;
      return `${hpPrefix}${rankUpVerb} 1 ${parts.length > 0 ? `${parts.join(' ')} ` : ''}unit from ${fromZone} to an open ${UNIVERSAL_ZONE_LABELS.unitZone}`;
    }

    case 'RANK_UP_FROM_HAND': {
      const rankUpVerb = glossary.verbs?.rankUp ?? 'Rank Up';
      const filter = formatAffinityTagFilter(
        step.affinityIndices,
        step.tagIndices,
        glossary,
        'or',
      );
      const lvl = `Level ${step.maxLevel ?? 4} or lower`;
      return `${rankUpVerb} 1 ${[lvl, filter].filter(Boolean).join(' ')} unit from your hand to an open ${UNIVERSAL_ZONE_LABELS.unitZone}`;
    }

    case 'RANK_UP_FROM_RESERVE': {
      const rankUpVerb = glossary.verbs?.rankUp ?? 'Rank Up';
      const parts: string[] = [];
      if (step.maxLevel !== undefined) parts.push(`Level ${step.maxLevel} or lower`);
      if (step.maxAtk !== undefined) parts.push(`${step.maxAtk} or less ATK`);
      const filter = formatAffinityTagFilter(
        step.affinityIndices,
        step.tagIndices,
        glossary,
        'or',
      );
      if (filter) parts.push(filter);
      return `${rankUpVerb} 1 ${parts.length > 0 ? `${parts.join(' ')} ` : ''}unit from your ${UNIVERSAL_ZONE_LABELS.reserveZone} to an open ${UNIVERSAL_ZONE_LABELS.unitZone}`;
    }

    case 'MILL_RESERVE': {
      const who =
        step.target === 'SELF'
          ? 'your'
          : step.target === 'OPPONENT'
            ? "your opponent's"
            : "each Player's";
      return `send the top ${step.count} card${step.count === 1 ? '' : 's'} of ${who} ${UNIVERSAL_ZONE_LABELS.reserveZone} to the ${UNIVERSAL_ZONE_LABELS.discardZone}`;
    }

    case 'SHUFFLE_HAND_REDRAW': {
      const who =
        step.target === 'SELF'
          ? 'shuffle your hand into your'
          : step.target === 'OPPONENT'
            ? "shuffle your opponent's hand into their"
            : `both ${playerTitle}s shuffle their hands into their`;
      return `${who} ${UNIVERSAL_ZONE_LABELS.reserveZone} and draw the same number of cards`;
    }

    case 'SHUFFLE_DISCARD_TO_RESERVE': {
      const who = step.target === 'SELF' ? 'your' : "the opponent's";
      const drawSuffix =
        step.drawCount && step.drawCount > 0
          ? `, then draw ${step.drawCount} card${step.drawCount === 1 ? '' : 's'}`
          : '';
      return `shuffle ${step.count} ${step.unitOnly ? 'unit' : 'card'}${step.count === 1 ? '' : 's'} from ${who} ${UNIVERSAL_ZONE_LABELS.discardZone} into the ${UNIVERSAL_ZONE_LABELS.reserveZone}${drawSuffix}`;
    }

    case 'REVEAL_ALL': {
      const who = step.target === 'ALL' ? 'all' : 'all enemy';
      return `flip ${who} Concealed units face-up into Defense Stance`;
    }

    case 'MODIFY_STATS_PAY_HP':
      return `pay ${step.hpCost} HP; ${step.target === 'SELF' ? 'this unit' : '1 friendly unit'} ${formatStatVerbAndDelta(step.atkDelta, step.defDelta)} until end of turn`;

    case 'TRIBUTE_FOR_DAMAGE':
      return `sacrifice 1 unit from your ${UNIVERSAL_ZONE_LABELS.unitZone} to deal ${step.amount} Effect Damage to the opposing ${playerTitle}`;

    case 'CAN_ATTACK_DIRECTLY':
      return step.target === 'EQUIPPED_UNIT'
        ? `Equip to 1 face-up unit. It may attack the opposing ${playerTitle} directly`
        : `this unit may attack the opposing ${playerTitle} directly`;

    case 'MULTI_ATTACK':
      return `this unit may declare up to ${step.maxAttacks} attacks per Combat Phase${step.unitsOnlyAfterFirst ? ' (additional attacks must target units)' : ''}`;

    case 'REDIRECT_ATTACK_TARGET':
      return step.mode === 'ONGOING_TAUNT'
        ? 'enemy units must target this unit when declaring an attack'
        : 'when an enemy unit declares an attack, redirect the attack to another unit you control';

    case 'PROTECT_FROM_DESTRUCTION': {
      const who =
        step.scope === 'SELF'
          ? 'this unit'
          : step.scope === 'EQUIPPED_UNIT'
            ? 'the equipped unit'
            : 'your units';
      const cause =
        step.protectFrom === 'COMBAT'
          ? 'combat'
          : step.protectFrom === 'EFFECT'
            ? 'card effects'
            : 'combat or card effects';
      return `once per turn, ${who} cannot be destroyed by ${cause}`;
    }

    case 'FRAGILE_IF_TARGETED':
      return `if this face-up unit is targeted by a ${spellLabel}, ${trapLabel}, or unit effect, ${destroyVerb} it`;

    case 'TAKE_CONTROL':
      return `take control of 1 ${step.faceUpOnly ? 'face-up ' : ''}enemy unit into an open ${UNIVERSAL_ZONE_LABELS.unitZone}${step.duration === 'UNTIL_END_OF_TURN' ? ' until the End Phase' : ''}`;

    case 'RELIC_STEAL':
      return `Equip to 1 face-up enemy unit and take control of it in an open ${UNIVERSAL_ZONE_LABELS.unitZone}. If this ${relicLabel} leaves the ${UNIVERSAL_ZONE_LABELS.strategyZone}, return control`;

    case 'RELIC_ABSORB_UNIT':
      return `attach 1 enemy unit to an open ${UNIVERSAL_ZONE_LABELS.strategyZone} as an equipped ${relicLabel} granting its ATK and DEF to this unit`;

    case 'DISABLE_STRATEGY_TYPE': {
      const kind = step.strategyType === 'SPELL' ? spellLabel : trapLabel;
      const who = step.scope === 'BOTH' ? `neither ${playerTitle}` : `your opponent`;
      return `${who} can activate ${kind} Cards while this card is face-up`;
    }

    case 'PREVENT_COMBAT_DAMAGE':
      return `prevent all Combat Damage ${step.scope === 'THIS_ATTACK' ? 'from this attack' : 'you would take this turn'}`;

    case 'PREVENT_ATTACK':
      return `your opponent cannot declare attacks ${step.scope === 'OPPONENT_NEXT_TURN' ? 'during their next turn' : 'for the rest of this turn'}`;

    case 'COUNTER_NEGATE_PAY': {
      const cats = step.targetCategories.map((c) =>
        c === 'Spell Card'
          ? spellLabel
          : c === 'Trap Card'
            ? trapLabel
            : UNIVERSAL_CATEGORY_LABELS.field,
      );
      const catText = joinList([...new Set(cats)], 'or');
      const costStr =
        step.costType === 'DISCARD_OWN_1'
          ? 'Discard 1 card from your hand'
          : `Pay ${step.hpAmount ?? 500} HP`;
      return `${costStr} when your opponent activates a ${catText} Card; cancel its activation and send it to the ${UNIVERSAL_ZONE_LABELS.discardZone}`;
    }

    case 'MODAL_CHOICE': {
      const optA = describeStep(step.options[0].step, trigger, glossary, condition);
      const optB = describeStep(step.options[1].step, trigger, glossary, condition);
      return `choose 1: (1) ${step.options[0].label}: ${optA}; OR (2) ${step.options[1].label}: ${optB}`;
    }

    case 'SPECIAL_DEPLOY_TO_OPPONENT':
      return `sacrifice ${step.sacrificeEnemyCount} enemy units to deploy this unit from your hand onto your opponent's ${UNIVERSAL_ZONE_LABELS.unitZone}`;

    case 'FREE_PROMOTE_CONDITION': {
      const conds: string[] = [];
      if (step.emptyOwnField) conds.push(`your ${UNIVERSAL_ZONE_LABELS.unitZone} is empty`);
      if (step.minEnemyUnits) conds.push(`your opponent controls ${step.minEnemyUnits}+ units`);
      return `may be Deployed without sacrifices if ${conds.join(' and ') || 'conditions are met'}`;
    }

    case 'RECOVER_FROM_FALLEN': {
      const parts: string[] = [];
      if (step.maxLevel !== undefined) parts.push(`Level ${step.maxLevel} or lower`);
      const filter = formatAffinityTagFilter(
        step.affinityIndices,
        step.tagIndices,
        glossary,
        'or',
      );
      if (filter) parts.push(filter);
      parts.push(step.unitOnly !== false ? 'unit' : 'card');
      return `add ${step.count} ${parts.join(' ')} from your ${UNIVERSAL_ZONE_LABELS.discardZone} to your hand`;
    }

    case 'EVOLVE_SUMMON':
      return `${evolveVerb} 1 unit from your ${UNIVERSAL_ZONE_LABELS.evolutionZone} by sending its listed material units from your hand or ${UNIVERSAL_ZONE_LABELS.unitZone} to the ${UNIVERSAL_ZONE_LABELS.discardZone}`;

    case 'NEGATE_ACTIVATION': {
      const cats = step.targetCategories.map((c) =>
        c === 'Spell Card'
          ? spellLabel
          : c === 'Trap Card'
            ? trapLabel
            : UNIVERSAL_CATEGORY_LABELS.field,
      );
      const uniqueCats = [...new Set(cats)];
      const catText = joinList(uniqueCats, 'or');
      return `when your opponent activates a ${catText} Card; cancel its activation and send it to the ${UNIVERSAL_ZONE_LABELS.discardZone}`;
    }

    case 'NEGATE_ATTACK': {
      const suffix = step.switchAttackerToDefense
        ? ' and switch that unit to Defense Stance'
        : '';
      return `when an enemy unit declares an attack, negate the attack${suffix}`;
    }

    case 'DESTROY_ATTACKER': {
      if (
        trigger === 'SNARE' &&
        condition?.kind === 'ATTACKER_ATK_AT_LEAST'
      ) {
        return `when an enemy unit declares an attack, ${destroyVerb} the attacking unit if its ATK is ${condition.amount} or higher`;
      }
      return `when an enemy unit declares an attack, ${destroyVerb} the attacking unit`;
    }
  }
}

function capitalize(str: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Deterministic, read-only rules text generator from a block-based `EffectDefinition`.
 * Uses locked universal zone/category/trigger labels (`Unit Zone`, `Field Zone`, `Discard Zone`,
 * `Field`, `On Exit`) and resolves Affinity/Tag labels + optional verb overrides from `glossary`.
 */
export function generateEffectText(
  effect: EffectDefinition,
  cardContext?: {
    materials?: string[];
    category?: CardCategory;
    resolveCardName?: (cardId: string) => string;
  },
  glossary: UniverseGlossary = DEFAULT_GLOSSARY,
): string {
  const resolveName =
    cardContext?.resolveCardName ?? ((id: string) => getCardById(id)?.name ?? id);
  const matPrefix =
    cardContext?.materials && cardContext.materials.length > 0
      ? `Materials: ${cardContext.materials.map((m) => `"${resolveName(m)}"`).join(' + ')}. `
      : '';

  if (effect.mode === 'CUSTOM_CODE') {
    const spec = effect.customSpecText?.trim();
    return `${matPrefix}${spec || 'Custom effect (Needs Engine Code).'}`;
  }

  if (effect.steps.length === 0) {
    return `${matPrefix}${triggerPrefix(effect.trigger)}(No effect steps configured.)`;
  }

  const prefix = triggerPrefix(effect.trigger);
  const costTxt = formatCostPrefix(effect.cost);
  const useInlineSnareCond =
    effect.trigger === 'SNARE' &&
    effect.steps[0]?.action === 'DESTROY_ATTACKER' &&
    effect.condition?.kind === 'ATTACKER_ATK_AT_LEAST';
  const condTxt = useInlineSnareCond
    ? ''
    : formatConditionPrefix(effect.condition, glossary);

  const stepPhrases = effect.steps.map((step) =>
    describeStep(step, effect.trigger, glossary, effect.condition),
  );

  let body = '';
  if (stepPhrases.length === 1) {
    body = stepPhrases[0];
  } else {
    const connector =
      effect.steps[0].action === 'DRAW_CARDS' &&
      effect.steps[1].action === 'DISCARD'
        ? ', then '
        : ', and ';
    body = `${stepPhrases[0]}${connector}${stepPhrases[1]}`;
  }

  // Assemble cost + condition + body cleanly
  let sentence = '';
  if (costTxt && effect.trigger === 'COUNTER') {
    sentence = `${costTxt} ${body}`;
  } else if (costTxt) {
    sentence = `${costTxt}; ${condTxt}${body}`;
  } else if (condTxt) {
    sentence = `${condTxt}${body}`;
  } else {
    sentence = capitalize(body);
  }

  // Ensure crisp trailing period
  if (!sentence.endsWith('.')) {
    sentence = `${sentence}.`;
  }

  // Append explicit Hard Once Per Turn clause when applicable
  let hoptSuffix = '';
  if (effect.hardOncePerTurn) {
    if (effect.trigger === 'ACTIVE_OPT') {
      hoptSuffix = ' (Hard Once Per Turn.)';
    } else if (
      effect.trigger === 'ONGOING' &&
      effect.condition?.kind === 'ON_COMBAT_DESTROY_ALIVE'
    ) {
      hoptSuffix = ' (Hard Once Per Turn.)';
    } else if (
      effect.trigger === 'ON_DEPLOY' ||
      effect.trigger === 'ON_REVEAL' ||
      effect.trigger === 'ON_FALLEN'
    ) {
      hoptSuffix = ' (Hard Once Per Turn.)';
    } else {
      hoptSuffix = ' (Hard Once Per Turn.)';
    }
  }

  return `${matPrefix}${prefix}${sentence}${hoptSuffix}`.trim();
}

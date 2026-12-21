// === UNIVERSAL AFFINITY & FACTION TAG INDICES ===

/** Neutral 4-Affinity combat cycle: 0 > 1 > 2 > 3 > 0 (High Fantasy: 0 Water, 1 Fire, 2 Wind, 3 Earth). */
export type AffinityIndex = 0 | 1 | 2 | 3;

/** Neutral 5-slot Faction Tag index (High Fantasy: 0 Human, 1 Elf, 2 Orc, 3 Beastfolk, 4 Divine). */
export type TagIndex = 0 | 1 | 2 | 3 | 4;

export const ALL_AFFINITY_INDICES: readonly AffinityIndex[] = [0, 1, 2, 3];
export const ALL_TAG_INDICES: readonly TagIndex[] = [0, 1, 2, 3, 4];

/** High Fantasy display labels (kept as mapping bridge until Pass 3 wires UniverseProvider). */
export type ElementType = 'Water' | 'Fire' | 'Wind' | 'Earth';
export type RaceType = 'Human' | 'Elf' | 'Orc' | 'Beastfolk' | 'Divine';

export const HIGH_FANTASY_AFFINITY_NAMES: readonly [
  ElementType,
  ElementType,
  ElementType,
  ElementType,
] = ['Water', 'Fire', 'Wind', 'Earth'];

export const HIGH_FANTASY_TAG_NAMES: readonly [
  RaceType,
  RaceType,
  RaceType,
  RaceType,
  RaceType,
] = ['Human', 'Elf', 'Orc', 'Beastfolk', 'Divine'];

export function affinityIndexToElement(index: AffinityIndex): ElementType {
  return HIGH_FANTASY_AFFINITY_NAMES[index];
}

export function elementToAffinityIndex(el: ElementType): AffinityIndex {
  switch (el) {
    case 'Water':
      return 0;
    case 'Fire':
      return 1;
    case 'Wind':
      return 2;
    case 'Earth':
      return 3;
  }
}

export function tagIndexToRace(index: TagIndex): RaceType {
  return HIGH_FANTASY_TAG_NAMES[index];
}

export function raceToTagIndex(race: RaceType): TagIndex {
  switch (race) {
    case 'Human':
      return 0;
    case 'Elf':
      return 1;
    case 'Orc':
      return 2;
    case 'Beastfolk':
      return 3;
    case 'Divine':
      return 4;
  }
}

export function isAffinityIndex(val: unknown): val is AffinityIndex {
  return val === 0 || val === 1 || val === 2 || val === 3;
}

export function isTagIndex(val: unknown): val is TagIndex {
  return val === 0 || val === 1 || val === 2 || val === 3 || val === 4;
}

// === CARD OWNERSHIP & MULTIVERSE MANIFEST TYPES ===

export type CardScope = 'SHARED' | 'UNIVERSE';

export type SharedPoolPolicy = 'NONE' | 'ALL' | 'WHITELIST';

export type PostEventPolicy = 'HIDE' | 'ARCHIVE_PLAYABLE' | 'KEEP_IF_UNLOCKED';

export interface ScheduledAccessRule {
  mode: 'RECURRING_ANNUAL' | 'FIXED_RANGE';
  /** For RECURRING_ANNUAL: 'MM-DD'; for FIXED_RANGE: ISO date string (e.g. '2026-12-15'). */
  start: string;
  end: string;
  postEventPolicy: PostEventPolicy;
}

export interface StoryAccessRule {
  operator: 'AND' | 'OR';
  requiredFlags: string[];
}

export interface UniverseAccessConfig {
  manual?: boolean;
  scheduled?: ScheduledAccessRule;
  story?: StoryAccessRule;
}

export interface UniverseCardSkinOverride {
  name?: string;
  lore?: string;
  imagePath?: string;
}

export interface UniverseManifest {
  id: string;
  title: string;
  tagline: string;
  universeVersion: string;
  minEngineVersion: string;
  access: UniverseAccessConfig;
  priority: number;
  fallbackUniverseId: string;
  sharedPoolPolicy: SharedPoolPolicy;
  sharedCardIds?: string[];
  skinOverrides?: Record<string, UniverseCardSkinOverride>;
  assetsBasePath: string;
}

export interface GlossaryAffinityEntry {
  index: AffinityIndex;
  label: string;
  key: string;
  color: string;
  iconKey: string;
}

export interface GlossaryTagEntry {
  index: TagIndex;
  label: string;
  key: string;
}

export interface UniverseGlossaryVerbs {
  deploy?: string;
  conceal?: string;
  promote?: string;
  rankUp?: string;
  evolve?: string;
  destroy?: string;
  exile?: string;
}

/**
 * Slimmed strictly to Universe-tied vocabulary.
 * The 7 Zone names, HP/ATK/DEF, Turn Phases, and Break/Fortify are universal constants
 * and must NOT be stored in glossary.json.
 */
export interface UniverseGlossary {
  affinities: [
    GlossaryAffinityEntry,
    GlossaryAffinityEntry,
    GlossaryAffinityEntry,
    GlossaryAffinityEntry,
  ];
  tags: [
    GlossaryTagEntry,
    GlossaryTagEntry,
    GlossaryTagEntry,
    GlossaryTagEntry,
    GlossaryTagEntry,
  ];
  categories: {
    normalUnit: string;
    specialUnit: string;
    evolvedUnit: string;
    spell: string;
    field: string;
    trap: string;
  };
  subtypes: {
    instant: string;
    relic: string;
    aura: string;
    snare: string;
    counter: string;
  };
  playerTitle?: string;
  verbs?: UniverseGlossaryVerbs;
}

export type AmbientFxType =
  | 'NONE'
  | 'EMBERS'
  | 'SNOW_DRIFT'
  | 'CHALK_DUST'
  | 'STARFIELD';

export interface UniverseTheme {
  baseMatTint: string;
  borderAccent: string;
  midlineGlow: string;
  cardBackCrestTint: string;
  frameAccents: {
    normalUnit: string;
    specialUnit: string;
    evolvedUnit: string;
    spell: string;
    field: string;
    trap: string;
  };
  centerEmblemPath?: string;
  ambientFx: AmbientFxType;
  terrainTints: Record<AffinityIndex, string>;
}

export interface StoryFlagDefinition {
  id: string;
  label: string;
  description?: string;
}

export interface UniversePack {
  manifest: UniverseManifest;
  glossary: UniverseGlossary;
  theme: UniverseTheme;
  cards: readonly CardDefinition[];
  decks: readonly StarterDeckDefinition[];
}

// === CARD CATEGORY & SUBTYPE TYPES ===

export type DeckZone = 'Reserve Zone' | 'Evolution Zone';

export type CardCategory =
  | 'Normal Unit'
  | 'Special Unit'
  | 'Evolved Unit'
  | 'Spell Card'
  | 'Divine Intervention'
  | 'Trap Card';

export type UnitKeyword =
  | 'On Deploy'
  | 'Ongoing'
  | 'Active (Once per turn)'
  | 'On Fallen'
  | 'On Reveal';

export type SpellSubtype = 'Instant' | 'Relic / Gear' | 'Aura';

export type DivineInterventionSubtype = 'Field';

export type TrapSubtype = 'Snare' | 'Counter';

export type StarterEffectId =
  | 'SUNKEN_ORACLE_REVEAL'
  | 'STONECALL_SHAMAN_DEPLOY'
  | 'RIPTIDE_STALKER_FALLEN'
  | 'BASTION_IRONCLAD_ONGOING'
  | 'RITE_OF_CONVERGENCE'
  | 'TIDAL_SURGE'
  | 'RUNED_TOWER_SHIELD'
  | 'SUNKEN_BASTION'
  | 'QUAGMIRE_PIT'
  | 'AEGIS_REBUTTAL'
  | 'TIDEBREAKER_COLOSSUS_ONGOING'
  | 'EMBER_IMP_FALLEN'
  | 'TEMPEST_HERALD_DEPLOY'
  | 'PYRE_TACTICIAN_ACTIVE'
  | 'STORMCREST_WARLORD_ONGOING'
  | 'SCORCHING_VOLLEY'
  | 'GALE_FORGED_HALBERD'
  | 'SCORCHED_RIDGE'
  | 'BLAZING_AMBUSH'
  | 'INFERNO_GRYPHON_KNIGHT_ACTIVE';

/** Open string ID so Studio-authored effects work seamlessly alongside StarterEffectId. */
export type EffectId = StarterEffectId | (string & {});

// === DATA-DRIVEN BLOCK EFFECT SCHEMA ===

export type EffectMode = 'BLOCK' | 'CUSTOM_CODE';

export type EffectTrigger =
  | 'ON_DEPLOY'
  | 'ON_REVEAL'
  | 'ON_FALLEN'
  | 'ACTIVE_OPT'
  | 'ONGOING'
  | 'INSTANT'
  | 'RELIC'
  | 'AURA'
  | 'DIVINE_INTERVENTION'
  | 'SNARE'
  | 'COUNTER';

export type EffectAiRole =
  | 'REMOVAL'
  | 'BUFF'
  | 'BURN'
  | 'HEAL'
  | 'DRAW'
  | 'DISCARD'
  | 'NEGATE'
  | 'EVOLVE'
  | 'TERRAIN'
  | 'UTILITY';

export interface EffectAiMeta {
  role: EffectAiRole;
  priority: number;
}

export type EffectCost =
  | { kind: 'NONE' }
  | { kind: 'PAY_HP'; amount: number }
  | { kind: 'DISCARD_SELF'; count: number }
  | { kind: 'SACRIFICE_OWN_X'; count: number }
  | { kind: 'SKIP_NEXT_DRAW' };

export type EffectCondition =
  | { kind: 'NONE' }
  | { kind: 'ATTACKER_ATK_AT_LEAST'; amount: number }
  | { kind: 'ON_COMBAT_DESTROY_ALIVE' }
  | { kind: 'ON_DEPLOY_OR_PROMOTE' }
  | { kind: 'ON_COMBAT_DAMAGE' }
  | {
      kind: 'FREE_PROMOTE_CONDITION';
      emptyOwnField?: boolean;
      minEnemyUnits?: number;
    };

export type DiscardMode =
  | 'OWN_HAND'
  | 'OPPONENT_BLIND'
  | 'OPPONENT_REVEALED';

export type AuraLockMode =
  | 'LOCK_STANCE'
  | 'LOCK_ATTACK'
  | 'NO_CONCEAL'
  | 'LOCK_DISCARD';

export type EffectDamageScaling =
  | 'FLAT'
  | 'PER_FACE_UP_SPECIAL'
  | 'ATTACKER_ATK'
  | 'TARGET_ATK';

export type StatTargetScope =
  | 'SELF'
  | 'EQUIPPED_UNIT'
  | 'ALL_UNITS'
  | 'OWN_UNITS'
  | 'ENEMY_UNITS'
  | 'OTHER_ALLY_UNIT'
  | 'ALLY_UNIT'
  | 'ENEMY_UNIT';

export interface ModalChoiceOption {
  label: string;
  step: EffectStep;
}

export type EffectStep =
  | {
      action: 'MODIFY_STATS';
      target: StatTargetScope;
      atkDelta: number;
      defDelta: number;
      duration: 'CONTINUOUS' | 'UNTIL_END_OF_TURN';
      affinityIndices?: AffinityIndex[];
      tagIndices?: TagIndex[];
      stanceFilter?: 'ATTACK' | 'DEFENSE' | 'ANY';
      faceUpOnly?: boolean;
      /** Optional End Phase burn dealt to equipped unit's controller (ER-45). */
      endPhaseBurn?: number;
    }
  | {
      action: 'GRANT_KEYWORD';
      target: 'SELF' | 'EQUIPPED_UNIT' | 'OWN_UNITS';
      keyword: 'PIERCING';
      affinityIndices?: AffinityIndex[];
    }
  | {
      action: 'DESTROY_UNIT';
      target: 'ENEMY_UNIT' | 'ANY_UNIT';
      targetScope?: 'SINGLE' | 'LOWEST_ATK' | 'ALL' | 'ALL_ENEMY';
      destination?: 'DISCARD' | 'VOID';
      filter?: 'ANY' | 'CONCEALED' | 'FACE_UP';
      cost?: { type: 'SACRIFICE_OWN_X'; count: number };
      /** ER-60: also deal target's ATK as Effect Damage to both Players (simultaneous 0 HP -> Draw). */
      dealTargetAtkToBoth?: boolean;
      faceUpOnly?: boolean;
      maxDef?: number;
      minAtk?: number;
      maxAtk?: number;
      affinityIndices?: AffinityIndex[];
      tagIndices?: TagIndex[];
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'DESTROY_BACKROW';
      target:
        | 'ANY_FACEUP_AURA_OR_RELIC'
        | 'ENEMY_FACEUP_AURA_OR_RELIC'
        | 'ENEMY_SET_STRATEGY';
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'RETURN_TO_HAND';
      target: 'ENEMY_SET_STRATEGY' | 'ENEMY_UNIT' | 'ANY_UNIT' | 'SELF';
      faceUpOnly?: boolean;
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'AUTO_RETURN_TO_HAND_END';
    }
  | {
      action: 'RETURN_STRATEGY_TO_HAND';
      target: 'ALL_STRATEGY' | 'ENEMY_STRATEGY' | 'SINGLE_ENEMY_STRATEGY';
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'EXILE_TO_VOID';
      target: 'ENEMY_UNIT' | 'ENEMY_FALLEN_CARD';
      faceUpOnly?: boolean;
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'EXILE_COMBAT_DEFEATED';
    }
  | {
      action: 'EXILE_FROM_DISCARD';
      target: 'ENEMY_DISCARD' | 'OWN_DISCARD' | 'ANY_DISCARD';
      count: number;
    }
  | {
      action: 'SWITCH_STANCE';
      target: 'ENEMY_UNIT' | 'OWN_UNIT' | 'ANY_UNIT';
      stanceFilter?: 'ATTACK' | 'DEFENSE' | 'ANY';
      toStance: 'ATTACK' | 'DEFENSE' | 'TOGGLE';
      faceUpOnly?: boolean;
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'CHANGE_STANCE';
      target: 'ENEMY_UNIT' | 'OWN_UNIT' | 'ANY_UNIT';
      stanceFilter?: 'ATTACK' | 'DEFENSE' | 'ANY';
      toStance: 'ATTACK' | 'DEFENSE' | 'TOGGLE';
      faceUpOnly?: boolean;
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'FORCE_CONCEAL';
      target: 'ANY_FACE_UP_UNIT' | 'ENEMY_UNIT' | 'SELF';
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'AURA_LOCK';
      mode: AuraLockMode;
      atkThreshold?: number;
      endPhaseHpCost?: number;
    }
  | {
      action: 'DEAL_EFFECT_DAMAGE';
      target: 'OPPONENT' | 'SELF' | 'BOTH';
      amount: number;
      scaling?: EffectDamageScaling;
    }
  | {
      action: 'REFLECT_ATTACK_DAMAGE';
    }
  | {
      action: 'HEAL_HP';
      target: 'SELF' | 'OPPONENT';
      amount: number;
    }
  | {
      action: 'DRAW_CARDS';
      target: 'SELF' | 'OPPONENT';
      count: number;
    }
  | {
      action: 'DRAW_TO_COUNT';
      target: 'SELF' | 'OPPONENT' | 'BOTH';
      targetHandSize: number;
    }
  | {
      action: 'COST_SKIP_NEXT_DRAW';
    }
  | {
      action: 'DISCARD';
      count: number;
      discardMode: DiscardMode;
    }
  | {
      action: 'SEARCH_RESERVE';
      count: number;
      affinityIndices?: AffinityIndex[];
      tagIndices?: TagIndex[];
      maxLevel?: number;
      maxAtk?: number;
      unitOnly?: boolean;
    }
  | {
      action: 'RECOVER_FROM_FALLEN';
      count: number;
      affinityIndices?: AffinityIndex[];
      tagIndices?: TagIndex[];
      maxLevel?: number;
      unitOnly?: boolean;
    }
  | {
      action: 'RANK_UP_FROM_DISCARD';
      targetPlayer?: 'SELF' | 'OPPONENT' | 'ANY';
      maxLevel?: number;
      hpCost?: number;
      affinityIndices?: AffinityIndex[];
      tagIndices?: TagIndex[];
      stance?: 'ATTACK' | 'DEFENSE';
    }
  | {
      action: 'RANK_UP_FROM_HAND';
      maxLevel?: number;
      affinityIndices?: AffinityIndex[];
      tagIndices?: TagIndex[];
      stance?: 'ATTACK' | 'DEFENSE';
    }
  | {
      action: 'RANK_UP_FROM_RESERVE';
      affinityIndices?: AffinityIndex[];
      tagIndices?: TagIndex[];
      maxAtk?: number;
      maxLevel?: number;
      stance?: 'ATTACK' | 'DEFENSE';
    }
  | {
      action: 'MILL_RESERVE';
      target: 'SELF' | 'OPPONENT' | 'BOTH';
      count: number;
    }
  | {
      action: 'SHUFFLE_HAND_REDRAW';
      target: 'SELF' | 'OPPONENT' | 'BOTH';
    }
  | {
      action: 'SHUFFLE_DISCARD_TO_RESERVE';
      target: 'SELF' | 'OPPONENT';
      count: number;
      unitOnly?: boolean;
      drawCount?: number;
    }
  | {
      action: 'REVEAL_ALL';
      target: 'OPPONENT' | 'ALL';
    }
  | {
      action: 'MODIFY_STATS_PAY_HP';
      target: 'SELF' | 'ALLY_UNIT';
      hpCost: number;
      atkDelta: number;
      defDelta: number;
      duration: 'UNTIL_END_OF_TURN';
    }
  | {
      action: 'TRIBUTE_FOR_DAMAGE';
      amount: number;
    }
  | {
      action: 'CAN_ATTACK_DIRECTLY';
      target: 'SELF' | 'EQUIPPED_UNIT';
    }
  | {
      action: 'MULTI_ATTACK';
      maxAttacks: number;
      unitsOnlyAfterFirst?: boolean;
    }
  | {
      action: 'REDIRECT_ATTACK_TARGET';
      mode: 'ONGOING_TAUNT' | 'SNARE_REDIRECT';
    }
  | {
      action: 'PROTECT_FROM_DESTRUCTION';
      scope: 'SELF' | 'EQUIPPED_UNIT' | 'OWN_UNITS';
      protectFrom: 'COMBAT' | 'EFFECT' | 'ANY';
      oncePerTurn: true;
    }
  | {
      action: 'FRAGILE_IF_TARGETED';
    }
  | {
      action: 'TAKE_CONTROL';
      duration: 'UNTIL_END_OF_TURN' | 'PERMANENT';
      faceUpOnly?: boolean;
      skipIfNoTarget?: boolean;
    }
  | {
      action: 'RELIC_STEAL';
    }
  | {
      action: 'RELIC_ABSORB_UNIT';
    }
  | {
      action: 'DISABLE_STRATEGY_TYPE';
      strategyType: 'SPELL' | 'TRAP';
      scope: 'BOTH' | 'OPPONENT';
    }
  | {
      action: 'PREVENT_COMBAT_DAMAGE';
      scope: 'THIS_ATTACK' | 'THIS_TURN';
    }
  | {
      action: 'PREVENT_ATTACK';
      scope: 'OPPONENT_THIS_TURN' | 'OPPONENT_NEXT_TURN';
    }
  | {
      action: 'COUNTER_NEGATE_PAY';
      costType: 'DISCARD_OWN_1' | 'PAY_HP';
      hpAmount?: number;
      targetCategories: Array<
        'Spell Card' | 'Divine Intervention' | 'Trap Card'
      >;
    }
  | {
      action: 'MODAL_CHOICE';
      options: [ModalChoiceOption, ModalChoiceOption];
    }
  | {
      action: 'SPECIAL_DEPLOY_TO_OPPONENT';
      sacrificeEnemyCount: number;
    }
  | {
      action: 'FREE_PROMOTE_CONDITION';
      emptyOwnField?: boolean;
      minEnemyUnits?: number;
    }
  | {
      action: 'EVOLVE_SUMMON';
    }
  | {
      action: 'NEGATE_ACTIVATION';
      targetCategories: Array<
        'Spell Card' | 'Divine Intervention' | 'Trap Card'
      >;
    }
  | {
      action: 'NEGATE_ATTACK';
      switchAttackerToDefense?: boolean;
    }
  | {
      action: 'DESTROY_ATTACKER';
    };

export interface EffectDefinition {
  id: string;
  name: string;
  mode: EffectMode;
  trigger: EffectTrigger;
  hardOncePerTurn: boolean;
  /** Optional Universe binding when an effect specifically references a Universe-specific faction tag. */
  boundUniverseId?: string;
  cost?: EffectCost;
  condition?: EffectCondition;
  steps: EffectStep[];
  customSpecText?: string;
  aiMeta: EffectAiMeta;
}

// === CARD DEFINITIONS ===

interface CardBase {
  id: string;
  printIds: string[];
  scope: CardScope;
  /** Present when scope === 'UNIVERSE'; omitted for 'SHARED' cards. */
  universeId?: string;
  name: string;
  deckZone: DeckZone;
  category: CardCategory;
  text: string;
  designNotes: string;
  /** Optional Universe-flavored lore override applied via manifest skinOverrides. */
  lore?: string;
  /** Optional relative WebP artwork path, e.g. "/universes/high-fantasy/art/tidebreaker-colossus.webp". */
  imagePath?: string;
}

export interface NormalUnitCard extends CardBase {
  deckZone: 'Reserve Zone';
  category: 'Normal Unit';
  subtype: null;
  affinityIndex: AffinityIndex;
  tagIndex: TagIndex;
  level: number;
  atk: number;
  def: number;
  effectId: null;
}

export interface SpecialUnitCard extends CardBase {
  deckZone: 'Reserve Zone';
  category: 'Special Unit';
  subtype: UnitKeyword;
  affinityIndex: AffinityIndex;
  tagIndex: TagIndex;
  level: number;
  atk: number;
  def: number;
  effectId: EffectId;
}

export interface EvolvedUnitCard extends CardBase {
  deckZone: 'Evolution Zone';
  category: 'Evolved Unit';
  subtype: UnitKeyword;
  affinityIndex: AffinityIndex;
  tagIndex: TagIndex;
  level: number;
  atk: number;
  def: number;
  /** Canonical card IDs of required materials (e.g., ["CT-01", "CT-02"]). */
  materials: string[];
  effectId: EffectId;
}

export interface SpellCard extends CardBase {
  deckZone: 'Reserve Zone';
  category: 'Spell Card';
  subtype: SpellSubtype;
  affinityIndex: null;
  tagIndex: null;
  level: null;
  atk: null;
  def: null;
  effectId: EffectId;
}

export interface DivineInterventionCard extends CardBase {
  deckZone: 'Reserve Zone';
  category: 'Divine Intervention';
  subtype: DivineInterventionSubtype;
  affinityIndex: null;
  tagIndex: null;
  level: null;
  atk: null;
  def: null;
  effectId: EffectId;
}

export interface TrapCard extends CardBase {
  deckZone: 'Reserve Zone';
  category: 'Trap Card';
  subtype: TrapSubtype;
  affinityIndex: null;
  tagIndex: null;
  level: null;
  atk: null;
  def: null;
  effectId: EffectId;
}

export type UnitCard = NormalUnitCard | SpecialUnitCard | EvolvedUnitCard;

export type CardDefinition =
  | NormalUnitCard
  | SpecialUnitCard
  | EvolvedUnitCard
  | SpellCard
  | DivineInterventionCard
  | TrapCard;

export interface StarterDeckEntry {
  cardId: string;
  printId: string;
  quantity: number;
}

export interface StarterDeckDefinition {
  id: string;
  universeId: string;
  name: string;
  affinityIndices: AffinityIndex[];
  playstyle: string;
  reserveZone: StarterDeckEntry[];
  evolutionZone: StarterDeckEntry[];
}

export function isUnitCard(card: CardDefinition): card is UnitCard {
  return (
    card.category === 'Normal Unit' ||
    card.category === 'Special Unit' ||
    card.category === 'Evolved Unit'
  );
}

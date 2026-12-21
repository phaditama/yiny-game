import {
  isUnitCard,
  type AffinityIndex,
  type CardCategory,
  type CardDefinition,
  type ElementType,
  type UniverseTheme,
} from '../data';

export interface ElementTheme {
  border: string;
  bg: string;
  badge: string;
  medallion: string;
  text: string;
  glow: string;
  symbol: string;
  short: string;
}

export const ELEMENT_THEMES: Record<ElementType, ElementTheme> = {
  Water: {
    border: 'border-blue-400/85',
    bg: 'from-blue-950 via-sky-950/90 to-slate-950',
    badge: 'bg-blue-500/20 text-blue-200 border-blue-400/60',
    medallion: 'bg-gradient-to-br from-blue-400 to-blue-700 text-slate-950 border-blue-200/80',
    text: 'text-blue-300',
    glow: 'shadow-[0_0_12px_rgba(59,130,246,0.32)]',
    symbol: '💧',
    short: 'WTR',
  },
  Fire: {
    border: 'border-red-500/85',
    bg: 'from-red-950 via-orange-950/90 to-slate-950',
    badge: 'bg-red-500/20 text-amber-200 border-red-400/60',
    medallion: 'bg-gradient-to-br from-amber-400 to-red-700 text-slate-950 border-amber-200/80',
    text: 'text-red-300',
    glow: 'shadow-[0_0_12px_rgba(220,38,38,0.32)]',
    symbol: '🔥',
    short: 'FIR',
  },
  Wind: {
    border: 'border-slate-300/85',
    bg: 'from-slate-800 via-slate-900/95 to-slate-950',
    badge: 'bg-slate-400/20 text-slate-100 border-slate-300/60',
    medallion: 'bg-gradient-to-br from-slate-200 to-slate-500 text-slate-950 border-white/80',
    text: 'text-slate-200',
    glow: 'shadow-[0_0_12px_rgba(203,213,225,0.28)]',
    symbol: '🌪',
    short: 'WND',
  },
  Earth: {
    border: 'border-[#c28e2c]/90',
    bg: 'from-amber-950 via-stone-900 to-slate-950',
    badge: 'bg-amber-600/20 text-amber-200 border-[#c28e2c]/65',
    medallion: 'bg-gradient-to-br from-[#e2b659] to-[#8a5d14] text-slate-950 border-amber-200/80',
    text: 'text-amber-300',
    glow: 'shadow-[0_0_12px_rgba(194,142,44,0.3)]',
    symbol: '⛰',
    short: 'ERT',
  },
};

export interface CategoryTheme {
  border: string;
  innerTrim: string;
  bg: string;
  badge: string;
  label: string;
  accent: string;
  glow: string;
}

/**
 * Distinct, instant-read High-Fantasy frame palettes:
 * - Normal Unit: Warm parchment / bronze-tan
 * - Special Unit: Rich terracotta / burnished amber
 * - Evolved Unit: Deep royal violet / indigo with silver-gold inner trim
 * - Spell Card: Deep emerald / teal
 * - Divine Intervention: Teal-gold luminous trim
 * - Trap Card: Royal magenta / crimson-plum
 */
export const CATEGORY_THEMES: Record<CardCategory, CategoryTheme> = {
  'Normal Unit': {
    border: 'border-[#c8a165]/80',
    innerTrim: 'ring-1 ring-inset ring-amber-200/20',
    bg: 'from-[#4d3c28] via-[#2b2218] to-[#130f0b]',
    badge: 'bg-amber-900/70 text-amber-100 border-amber-300/50',
    label: 'Normal',
    accent: 'text-amber-100',
    glow: 'shadow-[0_4px_12px_rgba(180,130,60,0.22)]',
  },
  'Special Unit': {
    border: 'border-amber-400/85',
    innerTrim: 'ring-1 ring-inset ring-orange-300/25',
    bg: 'from-[#6b2f17] via-[#3c1b0e] to-[#160b07]',
    badge: 'bg-orange-500/25 text-amber-200 border-amber-400/60',
    label: 'Special',
    accent: 'text-amber-200',
    glow: 'shadow-[0_4px_14px_rgba(234,88,12,0.28)]',
  },
  'Evolved Unit': {
    border: 'border-violet-300/90',
    innerTrim: 'ring-1 ring-inset ring-amber-200/45',
    bg: 'from-[#3a1f6e] via-[#211346] to-[#0e081f]',
    badge: 'bg-violet-500/30 text-violet-100 border-amber-200/60',
    label: 'Evolved',
    accent: 'text-violet-200',
    glow: 'shadow-[0_4px_16px_rgba(167,139,250,0.4)]',
  },
  'Spell Card': {
    border: 'border-teal-400/85',
    innerTrim: 'ring-1 ring-inset ring-emerald-200/25',
    bg: 'from-[#0d4d44] via-[#082e2a] to-[#051716]',
    badge: 'bg-teal-500/25 text-teal-100 border-teal-300/55',
    label: 'Spell',
    accent: 'text-teal-200',
    glow: 'shadow-[0_4px_12px_rgba(20,184,166,0.26)]',
  },
  'Divine Intervention': {
    border: 'border-yellow-300/90',
    innerTrim: 'ring-1 ring-inset ring-teal-300/40',
    bg: 'from-[#184c4e] via-[#413214] to-[#121614]',
    badge: 'bg-yellow-500/25 text-yellow-100 border-yellow-300/65',
    label: 'Field',
    accent: 'text-yellow-200',
    glow: 'shadow-[0_4px_16px_rgba(250,204,21,0.32)]',
  },
  'Trap Card': {
    border: 'border-pink-500/85',
    innerTrim: 'ring-1 ring-inset ring-pink-300/30',
    bg: 'from-[#6b143b] via-[#3e0b24] to-[#17050e]',
    badge: 'bg-pink-500/25 text-pink-100 border-pink-400/60',
    label: 'Trap',
    accent: 'text-pink-200',
    glow: 'shadow-[0_4px_14px_rgba(236,72,153,0.3)]',
  },
};

export function getCardVisualTheme(card: CardDefinition): {
  border: string;
  innerTrim: string;
  bg: string;
  glow: string;
  accent: string;
} {
  const cat = CATEGORY_THEMES[card.category];
  return {
    border: cat.border,
    innerTrim: cat.innerTrim,
    bg: cat.bg,
    glow: cat.glow,
    accent: cat.accent,
  };
}

/**
 * Resolves the active Universe's `theme.json` frame accent color for a card category.
 */
export function getUniverseFrameAccent(
  category: CardCategory,
  theme: UniverseTheme,
): string {
  switch (category) {
    case 'Normal Unit':
      return theme.frameAccents.normalUnit;
    case 'Special Unit':
      return theme.frameAccents.specialUnit;
    case 'Evolved Unit':
      return theme.frameAccents.evolvedUnit;
    case 'Spell Card':
      return theme.frameAccents.spell;
    case 'Divine Intervention':
      return theme.frameAccents.field;
    case 'Trap Card':
      return theme.frameAccents.trap;
  }
}

export type Option2FrameTier =
  | 'NORMAL'
  | 'SPECIAL'
  | 'EVOLVED'
  | 'SPELL'
  | 'TRAP'
  | 'FIELD';

export interface Option2CardFrameTokens {
  tier: Option2FrameTier;
  /** Outer border color: Affinity 0..3 for Units; Emerald/Rose-Pink/Teal-Gold for Spells/Traps/Fields */
  outerBorder: string;
  /** Secondary trim color (amber highlight for Fire, silver-gold for Evolved, gold for Field) */
  innerAccent: string;
  /** Metallic crown accent for Evolved Units & Field cards */
  crownAccent: string | null;
  /** Full card shell background gradient */
  background: string;
  /** Outer shadow including subtle tier / affinity glow */
  boxShadow: string;
}

/**
 * Option 2 Card Framing Standard:
 * - Units: Outer border driven by `affinityIndex` (0..3), differentiated by Normal / Special / Evolved ornamentation
 * - Spells: Emerald Green (`#10b981`)
 * - Traps: Rose-Pink / Magenta (`#ec4899`)
 * - Field: Teal-Gold Luminous Compass Frame (`#14b8a6` + `#e5c07b` inner rim)
 */
export function resolveOption2CardFrame(
  card: CardDefinition,
  theme: UniverseTheme,
  getAffinityColor: (index: AffinityIndex) => string,
): Option2CardFrameTokens {
  const baseMat = theme.baseMatTint;

  if (isUnitCard(card)) {
    const affinityColor = getAffinityColor(card.affinityIndex);
    const fireWarmAccent = card.affinityIndex === 1 ? '#f59e0b' : affinityColor;

    if (card.category === 'Evolved Unit') {
      return {
        tier: 'EVOLVED',
        outerBorder: affinityColor,
        innerAccent: '#e5c07b',
        crownAccent: '#e2e8f0',
        background: `linear-gradient(165deg, ${affinityColor}52 0%, rgba(229,192,123,0.16) 28%, ${baseMat} 54%, #060913 100%)`,
        boxShadow: `0 0 0 1px rgba(226,232,240,0.45), 0 0 12px ${affinityColor}48, 0 4px 12px rgba(0,0,0,0.85)`,
      };
    }

    if (card.category === 'Special Unit') {
      return {
        tier: 'SPECIAL',
        outerBorder: affinityColor,
        innerAccent: fireWarmAccent,
        crownAccent: null,
        background: `linear-gradient(180deg, ${affinityColor}4c 0%, ${fireWarmAccent}1a 32%, ${baseMat} 52%, #060913 100%)`,
        boxShadow: `inset 0 0 0 1px ${fireWarmAccent}66, 0 0 10px ${affinityColor}3a, 0 4px 10px rgba(0,0,0,0.84)`,
      };
    }

    // Normal Unit: clean flat single border, matte neutral body
    return {
      tier: 'NORMAL',
      outerBorder: affinityColor,
      innerAccent: `${affinityColor}90`,
      crownAccent: null,
      background: `linear-gradient(180deg, ${affinityColor}2e 0%, #101522 42%, #070a12 100%)`,
      boxShadow: `0 4px 10px rgba(0,0,0,0.8)`,
    };
  }

  if (card.category === 'Divine Intervention') {
    const fieldColor = theme.frameAccents.field || '#14b8a6';
    return {
      tier: 'FIELD',
      outerBorder: fieldColor,
      innerAccent: '#e5c07b',
      crownAccent: '#e5c07b',
      background: `linear-gradient(165deg, ${fieldColor}52 0%, rgba(229,192,123,0.18) 38%, ${baseMat} 60%, #050a0d 100%)`,
      boxShadow: `inset 0 0 0 1px rgba(229,192,123,0.55), 0 0 12px ${fieldColor}42, 0 4px 12px rgba(0,0,0,0.84)`,
    };
  }

  if (card.category === 'Trap Card') {
    const trapColor = theme.frameAccents.trap || '#ec4899';
    return {
      tier: 'TRAP',
      outerBorder: trapColor,
      innerAccent: '#f9a8d4',
      crownAccent: null,
      background: `linear-gradient(180deg, ${trapColor}4e 0%, #240917 44%, #09040b 100%)`,
      boxShadow: `inset 0 0 0 1px ${trapColor}55, 0 0 10px ${trapColor}38, 0 4px 10px rgba(0,0,0,0.84)`,
    };
  }

  // Spell Card: Emerald Green
  const spellColor = theme.frameAccents.spell || '#10b981';
  return {
    tier: 'SPELL',
    outerBorder: spellColor,
    innerAccent: '#6ee7b7',
    crownAccent: null,
    background: `linear-gradient(180deg, ${spellColor}4a 0%, #09211b 44%, #050c0a 100%)`,
    boxShadow: `inset 0 0 0 1px ${spellColor}4c, 0 0 10px ${spellColor}34, 0 4px 10px rgba(0,0,0,0.82)`,
  };
}

import type {
  CardCategory,
  CardDefinition,
  ElementType,
  UniverseTheme,
} from '../data/types';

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
    border: 'border-cyan-400/80',
    bg: 'from-sky-950 via-cyan-950/90 to-slate-950',
    badge: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/55',
    medallion: 'bg-gradient-to-br from-cyan-400 to-sky-700 text-slate-950 border-cyan-200/80',
    text: 'text-cyan-300',
    glow: 'shadow-[0_0_12px_rgba(34,211,238,0.28)]',
    symbol: '💧',
    short: 'WTR',
  },
  Fire: {
    border: 'border-orange-500/80',
    bg: 'from-red-950 via-orange-950/90 to-slate-950',
    badge: 'bg-orange-500/20 text-orange-200 border-orange-400/55',
    medallion: 'bg-gradient-to-br from-orange-400 to-red-700 text-slate-950 border-orange-200/80',
    text: 'text-orange-300',
    glow: 'shadow-[0_0_12px_rgba(249,115,22,0.28)]',
    symbol: '🔥',
    short: 'FIR',
  },
  Wind: {
    border: 'border-emerald-400/80',
    bg: 'from-emerald-950 via-teal-950/90 to-slate-950',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/55',
    medallion: 'bg-gradient-to-br from-emerald-300 to-teal-700 text-slate-950 border-emerald-200/80',
    text: 'text-emerald-300',
    glow: 'shadow-[0_0_12px_rgba(52,211,153,0.28)]',
    symbol: '🌪',
    short: 'WND',
  },
  Earth: {
    border: 'border-amber-500/80',
    bg: 'from-amber-950 via-stone-900 to-slate-950',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/55',
    medallion: 'bg-gradient-to-br from-amber-300 to-amber-700 text-slate-950 border-amber-200/80',
    text: 'text-amber-300',
    glow: 'shadow-[0_0_12px_rgba(245,158,11,0.28)]',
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
    border: 'border-fuchsia-400/85',
    innerTrim: 'ring-1 ring-inset ring-rose-300/25',
    bg: 'from-[#641645] via-[#3a0d2a] to-[#170612]',
    badge: 'bg-fuchsia-500/25 text-fuchsia-100 border-fuchsia-300/55',
    label: 'Trap',
    accent: 'text-fuchsia-200',
    glow: 'shadow-[0_4px_14px_rgba(217,70,239,0.28)]',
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

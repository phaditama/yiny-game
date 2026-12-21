import type { CSSProperties } from 'react';
import type {
  AffinityIndex,
  CardCategory,
  ElementType,
  SpellSubtype,
  TrapSubtype,
} from '../../data/types';

export function ElementIcon({
  element,
  className = 'h-3 w-3',
  style,
}: {
  element: ElementType;
  className?: string;
  style?: CSSProperties;
}) {
  switch (element) {
    case 'Water':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} style={style} aria-hidden="true">
          <path d="M12 2.5C8.6 7.1 5.5 10.9 5.5 14.7a6.5 6.5 0 0 0 13 0C18.5 10.9 15.4 7.1 12 2.5Zm-2.1 14.3a3.1 3.1 0 0 1-1.9-2.8c0-.4.3-.7.7-.7s.7.3.7.7c0 .9.5 1.7 1.3 2 .4.2.5.6.3 1-.2.3-.7.4-1.1.2Z" />
        </svg>
      );
    case 'Fire':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} style={style} aria-hidden="true">
          <path d="M13.2 2.2c.4 2.7-1.1 4.6-2.4 6.1-1.1 1.3-2 2.4-2 4.1 0 1.3.7 2.4 1.8 2.9-.5-1.1-.3-2.4.6-3.3.8-.8 1.5-1.5 1.8-2.6 1.9 1.6 3.5 3.8 3.5 6.4A5.8 5.8 0 0 1 10.7 21.5 5.8 5.8 0 0 1 5 15.7c0-3.2 2-5.7 4-8.1 1.5-1.8 3-3.5 4.2-5.4Z" />
        </svg>
      );
    case 'Wind':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" className={className} style={style} aria-hidden="true">
          <path d="M3 9h11.5a2.8 2.8 0 1 0-2.6-3.8" />
          <path d="M3 13.5h15a3 3 0 1 1-2.8 4" />
          <path d="M5 17.5h5.5" />
        </svg>
      );
    case 'Earth':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} style={style} aria-hidden="true">
          <path d="M12 3.5 20.5 19H3.5L12 3.5Zm0 4.4L7.4 16.5h9.2L12 7.9Z" />
        </svg>
      );
  }
}

export function LevelCrest({
  level,
  compact = false,
}: {
  level: number;
  compact?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-sm border border-amber-300/60 bg-slate-950/90 font-mono font-black text-amber-200 shadow-sm ${
        compact ? 'px-1 py-0 text-[7.5px]' : 'px-1.5 py-0.5 text-[9px]'
      }`}
      title={`Level ${level}`}
    >
      <svg
        viewBox="0 0 16 16"
        fill="currentColor"
        className={compact ? 'h-2 w-2 text-amber-300' : 'h-2.5 w-2.5 text-amber-300'}
        aria-hidden="true"
      >
        <path d="M8 1 14 8 8 15 2 8 8 1Z" />
      </svg>
      <span>{level}</span>
    </span>
  );
}

export function SwordIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.7 3.3a1 1 0 0 0-.9-.3l-5.7 1.1a1 1 0 0 0-.5.3L6.4 11.6l-1.9-.6a1 1 0 0 0-1.1.3l-.9.9a1 1 0 0 0 0 1.4l2.7 2.7-2.6 2.6a1 1 0 0 0 0 1.4l.9.9a1 1 0 0 0 1.4 0l2.6-2.6 2.7 2.7a1 1 0 0 0 1.4 0l.9-.9a1 1 0 0 0 .3-1.1l-.6-1.9 7.2-7.2a1 1 0 0 0 .3-.5l1.1-5.7a1 1 0 0 0-.1-.9Z" />
    </svg>
  );
}

export function ShieldIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2.5 4.5 5.6v5.7c0 4.9 3.2 9.2 7.5 10.7 4.3-1.5 7.5-5.8 7.5-10.7V5.6L12 2.5Z" />
    </svg>
  );
}

export function RelicBadgeIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2 5 5v5.5c0 4.4 2.9 8.4 7 9.9 4.1-1.5 7-5.5 7-9.9V5l-7-3Zm0 4.2 3.2 3.2-3.2 3.2-3.2-3.2L12 6.2Z" />
    </svg>
  );
}

export function SubtypeIcon({
  category,
  subtype,
  className = 'h-3 w-3',
}: {
  category: CardCategory;
  subtype: SpellSubtype | TrapSubtype | 'Field' | string | null;
  className?: string;
}) {
  if (category === 'Divine Intervention') {
    // Terrain / Compass Crest
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="m12 4 2.3 5.7L20 12l-5.7 2.3L12 20l-2.3-5.7L4 12l5.7-2.3L12 4Z" fill="currentColor" />
      </svg>
    );
  }
  if (category === 'Spell Card') {
    if (subtype === 'Relic / Gear') {
      return <RelicBadgeIcon className={className} />;
    }
    if (subtype === 'Aura') {
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" />
          <circle cx="12" cy="12" r="3" fill="currentColor" />
        </svg>
      );
    }
    // Instant Spark
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d="M13.5 2 5 13h6l-1.5 9L19 11h-6l.5-9Z" />
      </svg>
    );
  }
  if (category === 'Trap Card') {
    if (subtype === 'Counter') {
      // Counter Parry Chevron
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M6 16 12 10l6 6" />
          <path d="M6 10 12 4l6 6" />
        </svg>
      );
    }
    // Snare Rune
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
        <path d="M12 3 20 12l-8 9-8-9 8-9Z" />
        <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      </svg>
    );
  }
  return null;
}

export function CompassSigil({
  className = 'h-6 w-6',
  style,
}: {
  className?: string;
  style?: import('react').CSSProperties;
}) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} style={style} aria-hidden="true">
      <circle cx="16" cy="16" r="11" strokeOpacity="0.6" />
      <circle cx="16" cy="16" r="6.5" strokeDasharray="2 2" strokeOpacity="0.55" />
      <path d="M16 3 18.6 13.4 29 16 18.6 18.6 16 29 13.4 18.6 3 16 13.4 13.4 16 3Z" fill="currentColor" fillOpacity="0.85" />
    </svg>
  );
}

export function FactionCrest({
  affinityIndex,
  className = 'h-5 w-5',
}: {
  affinityIndex?: AffinityIndex | null;
  className?: string;
}) {
  const accentColor =
    affinityIndex !== undefined && affinityIndex !== null
      ? `var(--yiny-affinity-${affinityIndex})`
      : 'var(--yiny-mat-accent)';
  return (
    <div
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br from-slate-900/95 to-slate-950 shadow-sm"
      style={{
        borderColor: `color-mix(in srgb, ${accentColor} 55%, transparent)`,
        color: accentColor,
        boxShadow: `0 0 10px color-mix(in srgb, ${accentColor} 28%, transparent)`,
      }}
    >
      <CompassSigil className={className} />
    </div>
  );
}

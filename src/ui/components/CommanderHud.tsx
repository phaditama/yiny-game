import { useEffect, useRef, useState } from 'react';
import type { AffinityIndex } from '../../data/types';
import { STARTING_HP, type PlayerId } from '../../engine';
import { FactionCrest } from './CardIcons';

export interface DamagePopupItem {
  id: number;
  amount: number;
  kind: 'COMBAT' | 'EFFECT' | 'COST';
}

interface CommanderHudProps {
  playerId: PlayerId;
  name: string;
  playerTitle?: string;
  primaryAffinity?: AffinityIndex | null;
  hp: number;
  handCount: number;
  isActive: boolean;
  position: 'top' | 'bottom';
  layout?: 'bar' | 'rail';
  compact?: boolean;
  damagePopups: DamagePopupItem[];
  isHitShaking?: boolean;
  showSwapToActive?: boolean;
  onSwapToActive?: () => void;
}

export function CommanderHud({
  playerId,
  name,
  playerTitle,
  primaryAffinity = null,
  hp,
  handCount,
  isActive,
  position,
  layout = 'bar',
  compact = false,
  damagePopups,
  isHitShaking = false,
  showSwapToActive = false,
  onSwapToActive,
}: CommanderHudProps) {
  const [displayHp, setDisplayHp] = useState(hp);
  const [trailHp, setTrailHp] = useState(hp);
  const prevHpRef = useRef(hp);

  // Smoothly roll displayed HP over ~400ms & delay red damage trail shrinkage
  useEffect(() => {
    const startHp = prevHpRef.current;
    prevHpRef.current = hp;
    if (startHp === hp) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setDisplayHp(hp);
      setTrailHp(hp);
      return;
    }

    // If HP increased (e.g. rematch reset), snap trail immediately
    if (hp > startHp) {
      setTrailHp(hp);
      setDisplayHp(hp);
      return;
    }

    // Roll HP number down smoothly over 400ms
    const duration = 400;
    const t0 = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayHp(Math.round(startHp + (hp - startHp) * eased));
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    // Delayed red damage-trail bar holds briefly (~260ms) then shrinks smoothly
    const trailTimer = window.setTimeout(() => {
      setTrailHp(hp);
    }, 260);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(trailTimer);
    };
  }, [hp]);

  const pct = Math.max(0, Math.min(100, (hp / STARTING_HP) * 100));
  const trailPct = Math.max(pct, Math.min(100, (trailHp / STARTING_HP) * 100));

  const barGradient =
    pct > 50
      ? 'from-emerald-500 via-teal-400 to-cyan-300'
      : pct > 25
        ? 'from-amber-500 via-yellow-400 to-amber-200'
        : 'from-rose-600 via-red-500 to-orange-400';

  const hpTextColor =
    pct > 50
      ? 'text-emerald-200'
      : pct > 25
        ? 'text-amber-200'
        : 'text-rose-300';

  if (layout === 'rail') {
    return (
      <div
        data-zone-key={`commander-hp-${playerId}`}
        className={`relative rounded-xl border px-2 ${compact ? 'py-1.5' : 'py-2'} ${
          isActive
            ? 'border-amber-400/55 bg-gradient-to-b from-[#13192c] to-[#080c17] shadow-[0_0_14px_rgba(251,191,36,0.16)]'
            : 'border-slate-800/90 bg-gradient-to-b from-[#0d1220] to-[#070a13]'
        } ${isHitShaking ? 'hit-micro-shake' : ''}`}
      >
        {/* Row 1: Crest + Name + Active Badge */}
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1" title={name}>
            <FactionCrest
              affinityIndex={primaryAffinity}
              className={compact ? 'h-3 w-3 shrink-0' : 'h-4 w-4 shrink-0'}
            />
            <span
              className={`truncate font-extrabold tracking-wide text-slate-100 ${
                compact ? 'text-[9px]' : 'text-[11px]'
              }`}
            >
              {compact ? name.replace(/\s*\([^)]*\)\s*$/, '') : name}
            </span>
          </div>
          {isActive ? (
            <span className="shrink-0 rounded-sm border border-amber-400/60 bg-amber-500/20 px-1 py-0 text-[6.5px] font-black uppercase tracking-wider text-amber-200">
              Turn
            </span>
          ) : showSwapToActive && onSwapToActive ? (
            <button
              type="button"
              onClick={onSwapToActive}
              className="shrink-0 rounded border border-amber-400/60 bg-amber-950/85 px-1 py-0.5 text-[7px] font-extrabold text-amber-200 hover:bg-amber-900"
            >
              Swap ▸
            </button>
          ) : null}
        </div>

        {/* Row 2: Chunky 4,000 HP Bar */}
        <div
          className={`relative w-full overflow-hidden rounded-full border border-amber-300/25 bg-[#05070e] shadow-inner ${
            compact ? 'mt-1 h-2' : 'mt-1.5 h-2.5'
          }`}
        >
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-700 via-rose-500 to-red-400 transition-[width] duration-500 ease-out"
            style={{ width: `${trailPct}%` }}
          />
          <div
            className={`relative h-full bg-gradient-to-r transition-[width] duration-200 ease-out ${barGradient}`}
            style={{ width: `${pct}%` }}
          >
            <div className="absolute inset-x-0 top-0 h-[40%] bg-white/25" />
          </div>
          <div className="pointer-events-none absolute inset-0 flex justify-evenly">
            <span className="h-full w-px bg-black/35" />
            <span className="h-full w-px bg-black/35" />
            <span className="h-full w-px bg-black/35" />
          </div>
        </div>

        {/* Row 3: Rolling HP + Hand Chip */}
        <div className={`flex items-center justify-between gap-1 ${compact ? 'mt-1' : 'mt-1.5'}`}>
          <div className="flex shrink-0 items-baseline gap-0.5 whitespace-nowrap font-mono">
            <span
              className={`font-black leading-none tracking-tight ${hpTextColor} ${
                compact ? 'text-[11.5px]' : 'text-[14px]'
              }`}
            >
              {displayHp.toLocaleString()}
            </span>
            <span className="text-[7px] font-bold uppercase text-slate-400">
              HP
            </span>
          </div>

          <div
            data-hand-anchor={position === 'top' ? 'top' : undefined}
            className="flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded border border-amber-400/25 bg-slate-900/90 px-1 py-0.5 font-mono leading-none"
          >
            <span className="text-[6px] font-bold uppercase tracking-wider text-slate-400">
              Hand
            </span>
            <span className="text-[9px] font-black text-amber-200">
              {position === 'bottom' ? `${handCount}/6` : handCount}
            </span>
          </div>
        </div>

        {playerTitle && !compact && (
          <div className="mt-1 truncate text-[7.5px] font-bold uppercase tracking-wider text-slate-500">
            {playerTitle}
          </div>
        )}

        {/* Floating Damage Popups */}
        {damagePopups.length > 0 && (
          <div
            className={`pointer-events-none absolute right-1 z-40 flex flex-col items-end gap-0.5 ${
              position === 'top' ? 'top-full mt-1' : 'bottom-full mb-1'
            }`}
          >
            {damagePopups.map((popup) => (
              <span
                key={popup.id}
                className={`damage-popup-anim rounded-full border px-2 py-0.5 font-mono text-xs font-black tracking-tight shadow-[0_0_16px_rgba(0,0,0,0.9)] ${
                  popup.kind === 'COMBAT'
                    ? 'border-rose-300 bg-rose-700/95 text-white'
                    : popup.kind === 'COST'
                      ? 'border-fuchsia-300 bg-fuchsia-800/95 text-fuchsia-50'
                      : 'border-amber-300 bg-orange-700/95 text-amber-50'
                }`}
              >
                −{popup.amount.toLocaleString()}
                <span className="ml-1 font-sans text-[7.5px] font-extrabold uppercase opacity-90">
                  {popup.kind === 'COMBAT'
                    ? 'DMG'
                    : popup.kind === 'COST'
                      ? 'COST'
                      : 'EFF'}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-zone-key={`commander-hp-${playerId}`}
      className={`relative flex items-center gap-2 px-2.5 py-1.5 ${
        position === 'top'
          ? 'border-b border-amber-500/25 bg-gradient-to-b from-[#0d1220] to-[#080c16]'
          : 'border-t border-amber-500/25 bg-gradient-to-t from-[#0b101c] to-[#070a13]'
      } ${isHitShaking ? 'hit-micro-shake' : ''}`}
    >
      {/* Player Emblem Crest */}
      <FactionCrest affinityIndex={primaryAffinity} className="h-4 w-4" />

      {/* Name + Chunky High-Contrast HP Bar with Delayed Crimson Trail */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[11px] font-extrabold tracking-wide text-slate-100">
              {name}
            </span>
            {playerTitle && (
              <span className="hidden shrink-0 rounded-sm border border-slate-700/80 bg-slate-900/90 px-1 py-0 text-[7px] font-bold uppercase tracking-wider text-slate-400 sm:inline-block">
                {playerTitle}
              </span>
            )}
            {isActive && (
              <span className="shrink-0 rounded-sm border border-amber-400/60 bg-amber-500/20 px-1 py-0 text-[7.5px] font-black uppercase tracking-wider text-amber-200">
                Active
              </span>
            )}
            {showSwapToActive && onSwapToActive && (
              <button
                type="button"
                onClick={onSwapToActive}
                className="shrink-0 rounded border border-amber-400/60 bg-amber-950/85 px-1.5 py-0.5 text-[8px] font-extrabold text-amber-200 hover:bg-amber-900"
              >
                Swap ▸
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-baseline gap-1 font-mono">
            <span className={`text-sm font-black leading-none tracking-tight ${hpTextColor}`}>
              {displayHp.toLocaleString()}
            </span>
            <span className="text-[8.5px] font-bold uppercase text-slate-400">
              HP
            </span>
          </div>
        </div>

        {/* Chunky 4,000 HP Bar */}
        <div className="relative mt-1 h-2.5 w-full overflow-hidden rounded-full border border-amber-300/25 bg-[#05070e] shadow-inner">
          {/* Delayed Crimson Damage Trail */}
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-700 via-rose-500 to-red-400 transition-[width] duration-500 ease-out"
            style={{ width: `${trailPct}%` }}
          />
          {/* Live HP Fill */}
          <div
            className={`relative h-full bg-gradient-to-r transition-[width] duration-200 ease-out ${barGradient}`}
            style={{ width: `${pct}%` }}
          >
            <div className="absolute inset-x-0 top-0 h-[40%] bg-white/25" />
          </div>
          {/* Quarter-HP subtle carved tick marks */}
          <div className="pointer-events-none absolute inset-0 flex justify-evenly">
            <span className="h-full w-px bg-black/35" />
            <span className="h-full w-px bg-black/35" />
            <span className="h-full w-px bg-black/35" />
          </div>
        </div>
      </div>

      {/* Hand Counter Chip */}
      <div
        data-hand-anchor={position === 'top' ? 'top' : undefined}
        className="flex shrink-0 flex-col items-center justify-center rounded-md border border-amber-400/25 bg-slate-900/90 px-2 py-0.5 font-mono leading-tight shadow-inner"
      >
        <span className="text-[7px] font-bold uppercase tracking-wider text-slate-400">
          Hand
        </span>
        <span className="text-[11px] font-black text-amber-200">
          {position === 'bottom' ? `${handCount}/6` : handCount}
        </span>
      </div>

      {/* Floating Damage Popups (-500 / -1,200) */}
      {damagePopups.length > 0 && (
        <div
          className={`pointer-events-none absolute right-14 z-40 flex flex-col items-end gap-0.5 ${
            position === 'top' ? 'top-8' : '-top-5'
          }`}
        >
          {damagePopups.map((popup) => (
            <span
              key={popup.id}
              className={`damage-popup-anim rounded-full border px-2 py-0.5 font-mono text-sm font-black tracking-tight shadow-[0_0_16px_rgba(0,0,0,0.9)] ${
                popup.kind === 'COMBAT'
                  ? 'border-rose-300 bg-rose-700/95 text-white'
                  : popup.kind === 'COST'
                    ? 'border-fuchsia-300 bg-fuchsia-800/95 text-fuchsia-50'
                    : 'border-amber-300 bg-orange-700/95 text-amber-50'
              }`}
            >
              −{popup.amount.toLocaleString()}
              <span className="ml-1 font-sans text-[8px] font-extrabold uppercase opacity-90">
                {popup.kind === 'COMBAT'
                  ? 'DMG'
                  : popup.kind === 'COST'
                    ? 'COST'
                    : 'EFF'}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

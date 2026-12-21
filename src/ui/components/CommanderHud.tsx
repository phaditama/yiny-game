import { useEffect, useRef, useState } from 'react';
import type { AffinityIndex } from '../../data/types';
import { STARTING_HP, type PlayerId } from '../../engine';
import { useUniverse } from '../context/UniverseContext';
import { FactionCrest } from './CardIcons';

export interface DamagePopupItem {
  id: number;
  amount: number;
  kind: 'COMBAT' | 'EFFECT' | 'COST';
}

export type CommanderExpression = 'neutral' | 'hit' | 'smirk' | 'low';

interface CommanderHudProps {
  playerId: PlayerId;
  name: string;
  deckName?: string;
  playerTitle?: string;
  primaryAffinity?: AffinityIndex | null;
  portraitUrl?: string;
  expression?: CommanderExpression;
  hp: number;
  isActive: boolean;
  position: 'top' | 'bottom';
  damagePopups: DamagePopupItem[];
  isHitShaking?: boolean;
  showSwapToActive?: boolean;
  onSwapToActive?: () => void;
}

function splitCommanderName(
  rawName: string,
  explicitDeckName?: string,
): { displayName: string; resolvedDeckName: string | null } {
  if (explicitDeckName) {
    return { displayName: rawName, resolvedDeckName: explicitDeckName };
  }
  const match = rawName.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (match) {
    return { displayName: match[1].trim(), resolvedDeckName: match[2].trim() };
  }
  return { displayName: rawName, resolvedDeckName: null };
}

/**
 * Blueprint v4 Full-Bleed Player HUD Portrait Panel (exact 256×290 px).
 * Renders full-bleed portrait art (or stylized silhouette placeholder ready for art drop-in),
 * hit-shake / crimson flash / floating damage popups, and a dark bottom gradient scrim
 * displaying ONLY Name, Deck name, bold 34px tabular HP, and a slim 9px HP bar.
 */
export function CommanderHud({
  playerId,
  name,
  deckName,
  playerTitle,
  primaryAffinity = null,
  portraitUrl,
  expression,
  hp,
  isActive,
  position,
  damagePopups,
  isHitShaking = false,
  showSwapToActive = false,
  onSwapToActive,
}: CommanderHudProps) {
  const { activeUniverse } = useUniverse();
  const [displayHp, setDisplayHp] = useState(hp);
  const [trailHp, setTrailHp] = useState(hp);
  const prevHpRef = useRef(hp);

  // Smoothly roll displayed HP over ~400ms & delay crimson damage trail shrinkage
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

    if (hp > startHp) {
      setTrailHp(hp);
      setDisplayHp(hp);
      return;
    }

    const duration = 400;
    const t0 = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayHp(Math.round(startHp + (hp - startHp) * eased));
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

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

  const resolvedExpression: CommanderExpression =
    expression ?? (isHitShaking ? 'hit' : pct <= 30 ? 'low' : 'neutral');

  const accentHex =
    primaryAffinity !== null
      ? activeUniverse.getAffinityColor(primaryAffinity)
      : activeUniverse.theme.borderAccent;

  const barGradient =
    pct > 50
      ? 'from-emerald-500 via-teal-400 to-cyan-300'
      : pct > 25
        ? 'from-amber-500 via-yellow-400 to-amber-200'
        : 'from-rose-600 via-red-500 to-orange-400';

  const hpTextColor =
    pct > 50
      ? 'text-white'
      : pct > 25
        ? 'text-amber-200'
        : 'text-rose-300';

  const { displayName, resolvedDeckName } = splitCommanderName(name, deckName);
  const subtitle = resolvedDeckName ?? playerTitle ?? null;

  return (
    <section
      data-zone-key={`commander-hp-${playerId}`}
      data-commander-hud={position}
      data-commander-expression={resolvedExpression}
      aria-label={`${displayName} Player HUD`}
      className={`relative flex h-[290px] w-full shrink-0 flex-col justify-between overflow-hidden bg-[#060913] ${
        position === 'top'
          ? 'border-b border-amber-500/25'
          : 'border-t border-amber-500/25'
      } ${isHitShaking ? 'hit-micro-shake' : ''}`}
    >
      {/* Full-Bleed Portrait Backdrop */}
      {portraitUrl ? (
        <img
          src={portraitUrl}
          alt={displayName}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-top"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse at ${
              position === 'top' ? '50% 34%' : '50% 30%'
            }, ${accentHex}3b 0%, #0d1426 56%, #050811 100%)`,
          }}
        >
          {/* Subtle etched geometric halo */}
          <svg
            viewBox="0 0 256 290"
            className="h-full w-full opacity-90"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient
                id={`hud-sil-${playerId}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#1e293b" stopOpacity="0.95" />
                <stop offset="65%" stopColor="#0f172a" stopOpacity="0.98" />
                <stop offset="100%" stopColor="#04070f" stopOpacity="1" />
              </linearGradient>
              <radialGradient id={`hud-rim-${playerId}`} cx="50%" cy="32%" r="48%">
                <stop offset="0%" stopColor={accentHex} stopOpacity="0.34" />
                <stop offset="100%" stopColor={accentHex} stopOpacity="0" />
              </radialGradient>
            </defs>

            <rect width="256" height="290" fill={`url(#hud-rim-${playerId})`} />
            <circle
              cx="128"
              cy="96"
              r="72"
              fill="none"
              stroke={accentHex}
              strokeOpacity={isActive ? '0.42' : '0.18'}
              strokeWidth="1.2"
              strokeDasharray="6 4"
            />
            <circle
              cx="128"
              cy="96"
              r="54"
              fill="none"
              stroke="#e2e8f0"
              strokeOpacity="0.1"
              strokeWidth="1"
            />

            {/* Stylized Cloaked Duelist Silhouette Placeholder */}
            <path
              d="M 128 46 C 148 46 161 61 161 83 C 161 102 149 119 128 119 C 107 119 95 102 95 83 C 95 61 108 46 128 46 Z"
              fill={`url(#hud-sil-${playerId})`}
              stroke={accentHex}
              strokeOpacity={isActive ? '0.5' : '0.24'}
              strokeWidth="1.4"
            />
            <path
              d="M 38 290 C 44 214 68 158 102 138 L 128 154 L 154 138 C 188 158 212 214 218 290 Z"
              fill={`url(#hud-sil-${playerId})`}
              stroke={accentHex}
              strokeOpacity={isActive ? '0.45' : '0.2'}
              strokeWidth="1.4"
            />
            {/* Shoulder mantle line */}
            <path
              d="M 64 218 Q 128 182 192 218"
              fill="none"
              stroke={accentHex}
              strokeOpacity="0.32"
              strokeWidth="1.2"
            />
          </svg>
        </div>
      )}

      {/* Active Turn Rim Glow */}
      {isActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border-2 border-amber-400/55 shadow-[inset_0_0_24px_rgba(251,191,36,0.22)]"
        />
      )}

      {/* Low-HP Warning Vignette */}
      {resolvedExpression === 'low' && !isHitShaking && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_45%,rgba(190,18,60,0.34)_100%)]"
        />
      )}

      {/* Hit Crimson Impact Flash */}
      {isHitShaking && (
        <div
          aria-hidden="true"
          className="impact-flash-anim pointer-events-none absolute inset-0 z-30 bg-[radial-gradient(circle,rgba(255,255,255,0.45)_0%,rgba(225,29,72,0.72)_60%,rgba(136,19,55,0.85)_100%)]"
        />
      )}

      {/* Top Subtle Status Corner (Turn badge / Hotseat Swap only) */}
      <div className="relative z-10 flex items-center justify-between px-2.5 pt-2">
        <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/75 px-2 py-0.5 backdrop-blur-sm">
          <FactionCrest
            affinityIndex={primaryAffinity}
            className="h-3.5 w-3.5 shrink-0"
          />
          <span className="text-[8.5px] font-black uppercase tracking-[0.14em] text-slate-300">
            {position === 'top' ? 'Opponent' : 'Player'}
          </span>
        </div>

        {isActive ? (
          <span className="rounded-full border border-amber-300/75 bg-amber-500/25 px-2 py-0.5 text-[8px] font-black uppercase tracking-[0.16em] text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.4)] backdrop-blur-sm">
            Active
          </span>
        ) : showSwapToActive && onSwapToActive ? (
          <button
            type="button"
            onClick={onSwapToActive}
            className="rounded-full border border-amber-400/70 bg-amber-950/90 px-2 py-0.5 text-[8.5px] font-extrabold text-amber-200 shadow hover:bg-amber-900"
          >
            Swap ▸
          </button>
        ) : null}
      </div>

      {/* Bottom Dark Gradient Scrim: ONLY Name, Deck Name, Bold 34px HP, and Slim 9px Bar */}
      <div className="relative z-10 bg-gradient-to-t from-[#03050c] via-[#04070f]/92 to-transparent px-3 pb-3 pt-12">
        <div className="truncate text-[13px] font-black leading-tight tracking-wide text-slate-50 drop-shadow">
          {displayName}
        </div>
        {subtitle && (
          <div className="mt-0.5 truncate text-[10px] font-semibold tracking-wide text-slate-300/85">
            {subtitle}
          </div>
        )}

        {/* Bold 34px Tabular HP Readout */}
        <div className="mt-1.5 flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5 font-mono">
            <span
              className={`text-[34px] font-black leading-none tracking-tight tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] ${hpTextColor}`}
            >
              {displayHp.toLocaleString()}
            </span>
            <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">
              HP
            </span>
          </div>
        </div>

        {/* Slim 9px HP Bar with Delayed Crimson Trail */}
        <div className="relative mt-2 h-[9px] w-full overflow-hidden rounded-full border border-amber-300/25 bg-[#05070e] shadow-inner">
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
            <span className="h-full w-px bg-black/40" />
            <span className="h-full w-px bg-black/40" />
            <span className="h-full w-px bg-black/40" />
          </div>
        </div>
      </div>

      {/* Floating Damage Popups */}
      {damagePopups.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-[42%] z-40 flex flex-col items-center gap-1">
          {damagePopups.map((popup) => (
            <span
              key={popup.id}
              className={`damage-popup-anim rounded-full border-2 px-3 py-0.5 font-mono text-sm font-black tracking-tight shadow-[0_0_20px_rgba(0,0,0,0.95)] ${
                popup.kind === 'COMBAT'
                  ? 'border-rose-300 bg-rose-700/95 text-white'
                  : popup.kind === 'COST'
                    ? 'border-fuchsia-300 bg-fuchsia-800/95 text-fuchsia-50'
                    : 'border-amber-300 bg-orange-700/95 text-amber-50'
              }`}
            >
              −{popup.amount.toLocaleString()}
              <span className="ml-1 font-sans text-[8.5px] font-extrabold uppercase opacity-90">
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
    </section>
  );
}

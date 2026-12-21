import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ElementType } from '../../data/types';

export type VfxItem =
  | { id: number; kind: 'SLASH'; targetKey: string; element?: ElementType | null }
  | { id: number; kind: 'BLOCKED_SPARK'; targetKey: string }
  | { id: number; kind: 'DESTROY_EXPLOSION'; targetKey: string; element?: ElementType | null }
  | { id: number; kind: 'FALLEN_FADE'; fromKey: string; toKey: string }
  | { id: number; kind: 'BREAK_RING'; targetKey: string }
  | { id: number; kind: 'PIERCE_STREAK'; fromKey: string; toKey: string }
  | { id: number; kind: 'FORTIFY_SHIELD'; targetKey: string }
  | { id: number; kind: 'OPEN_FLANK_CRACK'; targetKey: string }
  | { id: number; kind: 'PROMOTE_CONVERGE'; targetKey: string }
  | { id: number; kind: 'EVOLVE_VORTEX'; targetKey: string }
  | { id: number; kind: 'SNARE_RING'; targetKey: string }
  | { id: number; kind: 'COUNTER_SHATTER'; targetKey: string }
  | { id: number; kind: 'RELIC_SNAP'; fromKey: string; toKey: string }
  | { id: number; kind: 'LETHAL_FLASH' };

export interface BoardDamagePillItem {
  id: number;
  targetKey: string;
  text: string;
}

interface VfxOverlayProps {
  containerRef: RefObject<HTMLDivElement | null>;
  items: VfxItem[];
  damagePills?: BoardDamagePillItem[];
}

interface Point {
  x: number;
  y: number;
}

function elementStroke(el?: ElementType | null): { core: string; glow: string } {
  switch (el) {
    case 'Water':
      return { core: '#67e8f9', glow: '#06b6d4' };
    case 'Fire':
      return { core: '#fdba74', glow: '#f97316' };
    case 'Wind':
      return { core: '#6ee7b7', glow: '#10b981' };
    case 'Earth':
      return { core: '#fde047', glow: '#d97706' };
    default:
      return { core: '#fef08a', glow: '#f59e0b' };
  }
}

function measureZoneCenter(
  container: HTMLDivElement,
  zoneKey: string,
): Point | null {
  const el = container.querySelector(`[data-zone-key="${zoneKey}"]`);
  if (!el) return null;
  const cRect = container.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return {
    x: r.left + r.width / 2 - cRect.left,
    y: r.top + r.height / 2 - cRect.top,
  };
}

export function VfxOverlay({
  containerRef,
  items,
  damagePills = [],
}: VfxOverlayProps) {
  const [coords, setCoords] = useState<
    Record<number, { p1?: Point; p2?: Point }>
  >({});
  const [pillCoords, setPillCoords] = useState<Record<number, Point>>({});

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || (items.length === 0 && damagePills.length === 0)) {
      setCoords({});
      setPillCoords({});
      return;
    }

    const compute = () => {
      const next: Record<number, { p1?: Point; p2?: Point }> = {};
      for (const item of items) {
        if (item.kind === 'LETHAL_FLASH') {
          next[item.id] = {};
        } else if (
          item.kind === 'FALLEN_FADE' ||
          item.kind === 'PIERCE_STREAK' ||
          item.kind === 'RELIC_SNAP'
        ) {
          const p1 = measureZoneCenter(container, item.fromKey);
          const p2 = measureZoneCenter(container, item.toKey);
          if (p1 && p2) next[item.id] = { p1, p2 };
        } else {
          const p1 = measureZoneCenter(container, item.targetKey);
          if (p1) next[item.id] = { p1 };
        }
      }
      setCoords(next);

      const nextPills: Record<number, Point> = {};
      for (const pill of damagePills) {
        const p = measureZoneCenter(container, pill.targetKey);
        if (p) nextPills[pill.id] = p;
      }
      setPillCoords(nextPills);
    };

    compute();
    const rafId = requestAnimationFrame(compute);
    window.addEventListener('resize', compute);
    window.addEventListener('orientationchange', compute);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => compute());
      observer.observe(container);
    }
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', compute);
      window.removeEventListener('orientationchange', compute);
      observer?.disconnect();
    };
  }, [containerRef, items, damagePills]);

  if (items.length === 0 && damagePills.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-[35] overflow-hidden"
      aria-hidden="true"
    >
      {/* Full-table Lethal Finisher Flash */}
      {items.some((i) => i.kind === 'LETHAL_FLASH') && (
        <div className="vfx-lethal-flash pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(254,240,138,0.85)_0%,rgba(244,63,94,0.55)_45%,rgba(0,0,0,0)_85%)]" />
      )}

      {/* Vector Lines & Streaks SVG Layer */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <filter id="vfx-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {items.map((item) => {
          const c = coords[item.id];
          if (!c) return null;

          if (item.kind === 'PIERCE_STREAK' && c.p1 && c.p2) {
            return (
              <g key={item.id} filter="url(#vfx-glow)" className="vfx-pierce-streak">
                <line
                  x1={c.p1.x}
                  y1={c.p1.y}
                  x2={c.p2.x}
                  y2={c.p2.y}
                  stroke="#fb923c"
                  strokeWidth="7"
                  strokeOpacity="0.45"
                  strokeLinecap="round"
                />
                <line
                  x1={c.p1.x}
                  y1={c.p1.y}
                  x2={c.p2.x}
                  y2={c.p2.y}
                  stroke="#fef08a"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </g>
            );
          }

          if (item.kind === 'RELIC_SNAP' && c.p1 && c.p2) {
            const mx = (c.p1.x + c.p2.x) / 2;
            const my = (c.p1.y + c.p2.y) / 2;
            return (
              <g key={item.id} filter="url(#vfx-glow)" className="vfx-relic-snap">
                <line
                  x1={c.p1.x}
                  y1={c.p1.y}
                  x2={mx - 4}
                  y2={my - 3}
                  stroke="#fde047"
                  strokeWidth="3"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
                <line
                  x1={mx + 4}
                  y1={my + 3}
                  x2={c.p2.x}
                  y2={c.p2.y}
                  stroke="#fde047"
                  strokeWidth="3"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
                <circle cx={mx} cy={my} r="7" fill="none" stroke="#fef08a" strokeWidth="2" />
              </g>
            );
          }

          if (item.kind === 'FALLEN_FADE' && c.p1 && c.p2) {
            return (
              <g key={item.id} className="vfx-fallen-fade">
                <line
                  x1={c.p1.x}
                  y1={c.p1.y}
                  x2={c.p2.x}
                  y2={c.p2.y}
                  stroke="#d6b46c"
                  strokeWidth="2.5"
                  strokeDasharray="4 6"
                  strokeOpacity="0.7"
                  strokeLinecap="round"
                />
                <circle cx={c.p1.x} cy={c.p1.y} r="14" fill="rgba(214,180,108,0.28)" />
              </g>
            );
          }

          return null;
        })}
      </svg>

      {/* Positioned Zone-Centered FX Elements */}
      {items.map((item) => {
        const c = coords[item.id];
        if (!c?.p1) return null;
        const style = { left: `${c.p1.x}px`, top: `${c.p1.y}px` };

        if (item.kind === 'SLASH') {
          const colors = elementStroke(item.element);
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg
                viewBox="0 0 100 100"
                className="vfx-slash-streak h-[88px] w-[88px] overflow-visible"
              >
                <path
                  d="M 12 86 Q 50 44 88 14"
                  fill="none"
                  stroke={colors.glow}
                  strokeWidth="12"
                  strokeOpacity="0.55"
                  strokeLinecap="round"
                />
                <path
                  d="M 10 88 Q 50 46 90 12"
                  fill="none"
                  stroke={colors.core}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <path
                  d="M 22 90 Q 54 54 84 22"
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          );
        }

        if (item.kind === 'BLOCKED_SPARK') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg
                viewBox="0 0 100 100"
                className="vfx-blocked-spark h-[82px] w-[82px] overflow-visible"
              >
                <path
                  d="M 22 30 Q 50 10 78 30"
                  fill="none"
                  stroke="#67e8f9"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                <path
                  d="M 50 18 L 50 4 M 32 22 L 22 10 M 68 22 L 78 10 M 24 38 L 12 34 M 76 38 L 88 34"
                  stroke="#e0f2fe"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          );
        }

        if (item.kind === 'DESTROY_EXPLOSION') {
          const colors = elementStroke(item.element);
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              {/* Expanding smoke ring */}
              <div className="vfx-smoke-ring absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-slate-300/60 bg-orange-500/15" />
              {/* Radial sparks & card shards */}
              <svg
                viewBox="0 0 120 120"
                className="vfx-explosion-burst h-[108px] w-[108px] overflow-visible"
              >
                {/* 8 radial sparks */}
                <g stroke={colors.core} strokeWidth="3.5" strokeLinecap="round">
                  <line x1="60" y1="36" x2="60" y2="10" />
                  <line x1="60" y1="84" x2="60" y2="110" />
                  <line x1="36" y1="60" x2="10" y2="60" />
                  <line x1="84" y1="60" x2="110" y2="60" />
                  <line x1="43" y1="43" x2="22" y2="22" />
                  <line x1="77" y1="43" x2="98" y2="22" />
                  <line x1="43" y1="77" x2="22" y2="98" />
                  <line x1="77" y1="77" x2="98" y2="98" />
                </g>
                {/* Fading card shards */}
                <polygon points="48,30 58,24 54,38" fill="#fde68a" opacity="0.9" />
                <polygon points="84,42 96,48 82,54" fill="#fb923c" opacity="0.85" />
                <polygon points="34,76 24,84 40,86" fill="#e2e8f0" opacity="0.85" />
                <polygon points="74,84 88,92 72,96" fill="#fca5a5" opacity="0.85" />
                <circle cx="60" cy="60" r="16" fill="#fff7ed" opacity="0.85" />
              </svg>
            </div>
          );
        }

        if (item.kind === 'BREAK_RING') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg
                viewBox="0 0 100 100"
                className="vfx-ring-expand h-[92px] w-[92px] overflow-visible"
              >
                <circle
                  cx="50"
                  cy="50"
                  r="34"
                  fill="none"
                  stroke="#f97316"
                  strokeWidth="4.5"
                  strokeDasharray="16 8"
                />
                <path
                  d="M 26 26 L 38 38 M 74 26 L 62 38 M 26 74 L 38 62 M 74 74 L 62 62"
                  stroke="#fef08a"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          );
        }

        if (item.kind === 'FORTIFY_SHIELD') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <div className="vfx-fortify-ring h-[82px] w-[82px] rounded-full border-[3px] border-cyan-300 bg-cyan-400/20 shadow-[0_0_22px_rgba(34,211,238,0.8)]" />
            </div>
          );
        }

        if (item.kind === 'OPEN_FLANK_CRACK') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg
                viewBox="0 0 100 100"
                className="vfx-crack-flash h-[86px] w-[86px] overflow-visible"
              >
                <polyline
                  points="32,12 48,38 38,54 58,72 48,92"
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="4.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <polyline
                  points="68,18 54,44 66,62 52,82"
                  fill="none"
                  stroke="#fef08a"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          );
        }

        if (item.kind === 'PROMOTE_CONVERGE') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <div className="vfx-promote-flash h-[92px] w-[92px] rounded-full border-2 border-amber-300 bg-[radial-gradient(circle,rgba(254,240,138,0.85)_0%,rgba(245,158,11,0.35)_52%,transparent_80%)]" />
            </div>
          );
        }

        if (item.kind === 'EVOLVE_VORTEX') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg
                viewBox="0 0 110 110"
                className="vfx-evolve-vortex h-[106px] w-[106px] overflow-visible"
              >
                <circle
                  cx="55"
                  cy="55"
                  r="42"
                  fill="rgba(139,92,246,0.2)"
                  stroke="#c4b5fd"
                  strokeWidth="3.5"
                  strokeDasharray="18 10"
                />
                <circle
                  cx="55"
                  cy="55"
                  r="26"
                  fill="none"
                  stroke="#fde047"
                  strokeWidth="3"
                  strokeDasharray="12 8"
                />
                <circle cx="55" cy="55" r="10" fill="#fef08a" opacity="0.9" />
              </svg>
            </div>
          );
        }

        if (item.kind === 'SNARE_RING') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <div className="vfx-ring-expand h-[86px] w-[86px] rounded-full border-[3.5px] border-fuchsia-400 bg-fuchsia-500/20 shadow-[0_0_24px_rgba(232,121,249,0.85)]" />
            </div>
          );
        }

        if (item.kind === 'COUNTER_SHATTER') {
          return (
            <div
              key={item.id}
              style={style}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <svg
                viewBox="0 0 100 100"
                className="vfx-crack-flash h-[84px] w-[84px] overflow-visible"
              >
                <path
                  d="M 18 18 L 82 82 M 82 18 L 18 82"
                  stroke="#f43f5e"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M 18 18 L 82 82 M 82 18 L 18 82"
                  stroke="#e2e8f0"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <polyline
                  points="50,12 46,38 60,50 42,68 54,90"
                  fill="none"
                  stroke="#fda4af"
                  strokeWidth="2.2"
                />
              </svg>
            </div>
          );
        }

        return null;
      })}

      {/* Independent Board Damage Pills (full 950ms animation decoupled from 280ms SLASH) */}
      {damagePills.map((pill) => {
        const pt = pillCoords[pill.id];
        if (!pt) return null;
        return (
          <div
            key={pill.id}
            style={{ left: `${pt.x}px`, top: `${pt.y}px` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          >
            <span className="damage-popup-anim pointer-events-none absolute left-1/2 -top-3 -translate-x-1/2 whitespace-nowrap rounded-full border border-rose-300 bg-rose-700/95 px-2 py-0.5 font-mono text-xs font-black text-white shadow-[0_4px_14px_rgba(0,0,0,0.85)]">
              {pill.text}
            </span>
          </div>
        );
      })}
    </div>
  );
}

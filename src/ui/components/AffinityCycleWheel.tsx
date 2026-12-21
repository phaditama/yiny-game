import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { affinityIndexToElement, type AffinityIndex } from '../../data';
import { useUniverse } from '../context/UniverseContext';
import { ElementIcon } from './CardIcons';

interface AffinityCycleWheelProps {
  compact?: boolean;
  /** Preferred side for tooltip; dynamically flips & clamps to stay on-screen and off the mat */
  tooltipAlign?: 'left' | 'right';
}

const CYCLE_NODES: Array<{
  index: AffinityIndex;
  cx: number;
  cy: number;
}> = [
  { index: 0, cx: 50, cy: 14 }, // Top (0 beats 1)
  { index: 1, cx: 86, cy: 50 }, // Right (1 beats 2)
  { index: 2, cx: 50, cy: 86 }, // Bottom (2 beats 3)
  { index: 3, cx: 14, cy: 50 }, // Left (3 beats 0)
];

/**
 * Universal 0 > 1 > 2 > 3 > 0 Affinity Cycle Wheel.
 * Etches ZERO hardcoded fantasy words into the mat — only 4 Affinity colors,
 * distinct geometric icons, and clockwise arrows. Hovering or tapping opens a
 * viewport-clamped tooltip dynamically pulling names from `activeUniverse.glossary`.
 */
export function AffinityCycleWheel({
  compact = false,
  tooltipAlign = 'right',
}: AffinityCycleWheelProps) {
  const { activeUniverse } = useUniverse();
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const open = pinned || hovered;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [tooltipStyle, setTooltipStyle] = useState<CSSProperties | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPinned(false);
        setHovered(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Clamp tooltip in viewport coordinates so it never clips off-screen or blocks PhaseBar / Reserve / Evo
  useLayoutEffect(() => {
    if (!open) {
      setTooltipStyle(null);
      return;
    }

    const computePos = () => {
      const root = rootRef.current;
      if (!root) return;
      const r = root.getBoundingClientRect();
      const vw = window.innerWidth || 844;
      const vh = window.innerHeight || 390;
      const tipW = compact ? 182 : 212;
      const tipH = tooltipRef.current?.getBoundingClientRect().height ?? (compact ? 156 : 184);
      const margin = 6;
      const gap = 6;

      const preferLeftOfWheel = tooltipAlign === 'right';
      const fitsLeft = r.left - gap - tipW >= margin;
      const fitsRight = r.right + gap + tipW <= vw - margin;

      let left: number;
      if (preferLeftOfWheel) {
        left = fitsLeft
          ? r.left - gap - tipW
          : fitsRight
            ? r.right + gap
            : margin;
      } else {
        left = fitsRight
          ? r.right + gap
          : fitsLeft
            ? r.left - gap - tipW
            : margin;
      }
      left = Math.max(margin, Math.min(vw - tipW - margin, left));

      const idealTop = r.top + r.height / 2 - tipH / 2;
      const top = Math.max(margin, Math.min(vh - tipH - margin, idealTop));

      setTooltipStyle({
        position: 'fixed',
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        width: `${tipW}px`,
      });
    };

    computePos();
    const rafId = requestAnimationFrame(computePos);
    window.addEventListener('resize', computePos);
    window.addEventListener('orientationchange', computePos);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', computePos);
      window.removeEventListener('orientationchange', computePos);
    };
  }, [open, compact, tooltipAlign]);

  const affinities = activeUniverse.glossary.affinities;
  const sizeCls = compact ? 'h-[44px] w-[44px]' : 'h-[58px] w-[58px]';
  const nodeSizeCls = compact ? 'h-[14px] w-[14px]' : 'h-[19px] w-[19px]';
  const iconSizeCls = compact ? 'h-2 w-2' : 'h-2.5 w-2.5';

  return (
    <div
      ref={rootRef}
      className="relative flex shrink-0 items-center justify-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        data-affinity-cycle-wheel="true"
        onClick={(e) => {
          e.stopPropagation();
          setPinned((prev) => {
            const next = !prev;
            if (!next) setHovered(false);
            return next;
          });
        }}
        aria-label="Affinity Cycle reference"
        aria-expanded={open}
        title="Affinity Cycle (Hover or tap for Break / Fortify rules)"
        className={`relative flex ${sizeCls} cursor-pointer items-center justify-center rounded-full border border-amber-400/35 bg-[#080d1a]/92 shadow-[0_0_16px_rgba(0,0,0,0.85)] transition hover:border-amber-300/75 active:scale-95`}
      >
        {/* Clockwise directional ring SVG (0 -> 1 -> 2 -> 3 -> 0) */}
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <marker
              id="cycle-arrow-head"
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="4.2"
              markerHeight="4.2"
              orient="auto-start-reverse"
            >
              <path d="M 1 1 L 9 5 L 1 9 z" fill="#f59e0b" />
            </marker>
          </defs>
          <path
            d="M 62 17 A 34 34 0 0 1 83 38"
            fill="none"
            stroke="rgba(245,158,11,0.75)"
            strokeWidth="2.6"
            strokeLinecap="round"
            markerEnd="url(#cycle-arrow-head)"
          />
          <path
            d="M 83 62 A 34 34 0 0 1 62 83"
            fill="none"
            stroke="rgba(245,158,11,0.75)"
            strokeWidth="2.6"
            strokeLinecap="round"
            markerEnd="url(#cycle-arrow-head)"
          />
          <path
            d="M 38 83 A 34 34 0 0 1 17 62"
            fill="none"
            stroke="rgba(245,158,11,0.75)"
            strokeWidth="2.6"
            strokeLinecap="round"
            markerEnd="url(#cycle-arrow-head)"
          />
          <path
            d="M 17 38 A 34 34 0 0 1 38 17"
            fill="none"
            stroke="rgba(245,158,11,0.75)"
            strokeWidth="2.6"
            strokeLinecap="round"
            markerEnd="url(#cycle-arrow-head)"
          />
          <circle
            cx="50"
            cy="50"
            r="6"
            fill="rgba(245,158,11,0.16)"
            stroke="rgba(245,158,11,0.4)"
            strokeWidth="1.4"
          />
        </svg>

        {/* 4 Geometric Affinity Nodes */}
        {CYCLE_NODES.map((node) => {
          const color = activeUniverse.getAffinityColor(node.index);
          const el = affinityIndexToElement(node.index);
          return (
            <span
              key={node.index}
              style={{
                left: `${node.cx}%`,
                top: `${node.cy}%`,
                borderColor: color,
                backgroundColor: '#060a14',
                color,
                boxShadow: `0 0 6px ${color}66`,
              }}
              className={`pointer-events-none absolute flex ${nodeSizeCls} -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border`}
            >
              <ElementIcon element={el} className={iconSizeCls} />
            </span>
          );
        })}
      </button>

      {/* Viewport-Clamped Dynamic Glossary Tooltip (portaled to body so ancestor transforms never skew fixed coords) */}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            data-affinity-cycle-tooltip="true"
            style={
              tooltipStyle ?? {
                position: 'fixed',
                left: '6px',
                top: '6px',
                width: compact ? '182px' : '212px',
              }
            }
            className={`pointer-events-none z-50 rounded-xl border border-amber-400/60 bg-[#080d1a]/96 text-left shadow-[0_12px_32px_rgba(0,0,0,0.92)] backdrop-blur-md ${
              compact ? 'p-2' : 'p-2.5'
            }`}
          >
            <div className="text-[8.5px] font-black uppercase tracking-[0.14em] text-amber-300">
              Affinity Cycle (0 › 1 › 2 › 3 › 0)
            </div>
            <div
              className={`mt-1.5 flex flex-wrap items-center gap-1 font-extrabold ${
                compact ? 'text-[8.5px]' : 'text-[9.5px]'
              }`}
            >
              {([0, 1, 2, 3] as const).map((idx) => {
                const color = activeUniverse.getAffinityColor(idx);
                const label = affinities[idx]?.label ?? `Affinity ${idx}`;
                const el = affinityIndexToElement(idx);
                return (
                  <span key={idx} className="inline-flex items-center gap-0.5">
                    <span
                      className="inline-flex items-center gap-0.5 rounded border px-1 py-0.5"
                      style={{
                        borderColor: `${color}88`,
                        backgroundColor: `${color}1e`,
                        color,
                      }}
                    >
                      <ElementIcon element={el} className="h-2.5 w-2.5" />
                      <span>{label}</span>
                    </span>
                    <span className="text-amber-400/80">›</span>
                  </span>
                );
              })}
              <span
                className="text-[8.5px] font-black"
                style={{ color: activeUniverse.getAffinityColor(0) }}
              >
                {affinities[0]?.label}
              </span>
            </div>

            <div
              className={`mt-1.5 space-y-1 border-t border-slate-800 pt-1.5 leading-snug text-slate-200 ${
                compact ? 'text-[8px]' : 'text-[9px]'
              }`}
            >
              <div>
                <span className="font-black text-orange-300">Break:</span>{' '}
                Advantaged attacker gains{' '}
                <span className="font-mono font-bold text-white">+300 ATK</span> +{' '}
                <span className="font-bold text-amber-200">Piercing</span>.
              </div>
              <div>
                <span className="font-black text-cyan-300">Fortify:</span>{' '}
                Advantaged Defense Stance gains{' '}
                <span className="font-mono font-bold text-white">+500 DEF</span>.
              </div>
              <div>
                <span className="font-black text-amber-300">Open Flank:</span>{' '}
                Advantaged Attack Stance gets no Fortify.
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

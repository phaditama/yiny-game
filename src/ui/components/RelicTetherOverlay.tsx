import { useEffect, useState, type RefObject } from 'react';
import type { ActiveRelicTether } from '../types';
import { toLocalPoint } from '../utils/stageCoords';

interface RelicTetherOverlayProps {
  boardRef: RefObject<HTMLDivElement | null>;
  tethers: ActiveRelicTether[];
  layoutTick?: number;
}

interface LineCoords {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function RelicTetherOverlay({
  boardRef,
  tethers,
  layoutTick = 0,
}: RelicTetherOverlayProps) {
  const [lines, setLines] = useState<LineCoords[]>([]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board || tethers.length === 0) {
      setLines([]);
      return;
    }

    const compute = () => {
      const boardRect = board.getBoundingClientRect();
      const next: LineCoords[] = [];
      for (const t of tethers) {
        const unitEl = board.querySelector(
          `[data-zone-key="deploy-${t.unitPlayerId}-${t.unitSlot}"]`,
        );
        const relicEl = board.querySelector(
          `[data-zone-key="strat-${t.relicOwner}-${t.relicSlot}"]`,
        );
        if (!unitEl || !relicEl) continue;
        // Convert viewport rects into board-local logical pixels (scale-safe under 1280×720 stage scaling)
        const uRect = unitEl.getBoundingClientRect();
        const rRect = relicEl.getBoundingClientRect();
        const p1 = toLocalPoint(uRect, board, boardRect);
        const p2 = toLocalPoint(rRect, board, boardRect);
        next.push({
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
        });
      }
      setLines(next);
    };

    compute();
    const rafId = requestAnimationFrame(compute);
    window.addEventListener('resize', compute);
    window.addEventListener('orientationchange', compute);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => compute());
      observer.observe(board);
    }
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', compute);
      window.removeEventListener('orientationchange', compute);
      observer?.disconnect();
    };
  }, [boardRef, tethers, layoutTick]);

  if (lines.length === 0) return null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <filter id="relic-glow">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {lines.map((l, idx) => (
        <g key={idx} filter="url(#relic-glow)">
          <line
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            stroke="#fde047"
            strokeWidth="3"
            strokeDasharray="6 3"
            strokeLinecap="round"
          />
          <circle cx={l.x1} cy={l.y1} r="5" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.5" />
          <circle cx={l.x2} cy={l.y2} r="5" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.5" />
        </g>
      ))}
    </svg>
  );
}

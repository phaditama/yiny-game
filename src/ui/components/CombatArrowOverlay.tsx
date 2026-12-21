import { useEffect, useState, type RefObject } from 'react';

export interface CombatArrowTarget {
  fromKey: string;
  toKey: string;
  isDirect: boolean;
}

interface CombatArrowOverlayProps {
  containerRef: RefObject<HTMLDivElement | null>;
  arrow: CombatArrowTarget | null;
}

interface CurveCoords {
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
}

export function CombatArrowOverlay({
  containerRef,
  arrow,
}: CombatArrowOverlayProps) {
  const [curve, setCurve] = useState<CurveCoords | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !arrow) {
      setCurve(null);
      return;
    }

    const compute = () => {
      const cRect = container.getBoundingClientRect();
      const fromEl = container.querySelector(
        `[data-zone-key="${arrow.fromKey}"]`,
      );
      const toEl = container.querySelector(`[data-zone-key="${arrow.toKey}"]`);
      if (!fromEl || !toEl) {
        setCurve(null);
        return;
      }
      const fRect = fromEl.getBoundingClientRect();
      const tRect = toEl.getBoundingClientRect();
      const x1 = fRect.left + fRect.width / 2 - cRect.left;
      const y1 = fRect.top + fRect.height / 2 - cRect.top;
      const x2 = tRect.left + tRect.width / 2 - cRect.left;
      const y2 = tRect.top + tRect.height / 2 - cRect.top;

      // Subtle lateral curve so even vertical straight-line attacks have a dynamic arc
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const dx = x2 - x1;
      const bend = Math.abs(dx) < 18 ? 34 : -Math.sign(dx) * 28;
      setCurve({
        x1,
        y1,
        cx: midX + bend,
        cy: midY,
        x2,
        y2,
      });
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
  }, [containerRef, arrow]);

  if (!curve || !arrow) return null;

  const pathD = `M ${curve.x1} ${curve.y1} Q ${curve.cx} ${curve.cy} ${curve.x2} ${curve.y2}`;

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <filter id="combat-arrow-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient id="combat-arrow-grad" x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="55%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#f43f5e" />
        </linearGradient>
        <marker
          id="combat-arrowhead"
          markerWidth="10"
          markerHeight="10"
          refX="6"
          refY="5"
          orient="auto"
        >
          <path d="M 0 1 L 9 5 L 0 9 L 2.2 5 Z" fill="#fda4af" stroke="#e11d48" strokeWidth="0.8" />
        </marker>
      </defs>

      <g filter="url(#combat-arrow-glow)">
        {/* Outer soft aura path */}
        <path
          d={pathD}
          fill="none"
          stroke={arrow.isDirect ? '#f43f5e' : '#f97316'}
          strokeOpacity="0.45"
          strokeWidth="8"
          strokeLinecap="round"
        />
        {/* Animated flowing core arrow */}
        <path
          d={pathD}
          fill="none"
          stroke="url(#combat-arrow-grad)"
          strokeWidth="3.5"
          strokeDasharray="10 6"
          strokeLinecap="round"
          markerEnd="url(#combat-arrowhead)"
          className="attack-arrow-flow"
        />
        {/* Attacker origin node */}
        <circle
          cx={curve.x1}
          cy={curve.y1}
          r="5"
          fill="#fef08a"
          stroke="#ea580c"
          strokeWidth="2"
        />
      </g>
    </svg>
  );
}

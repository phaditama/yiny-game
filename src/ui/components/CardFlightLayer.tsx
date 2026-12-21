import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import { affinityIndexToElement, isUnitCard } from '../../data';
import { useUniverse } from '../context/UniverseContext';
import { resolveOption2CardFrame } from '../styles';
import { CardArtImage } from './CardArtImage';
import { CompassSigil, ElementIcon, LevelCrest, SubtypeIcon } from './CardIcons';

export type CardFlightStyle =
  | 'ARC'
  | 'DEAL'
  | 'DRAW_FLIP'
  | 'CONCEAL'
  | 'SET'
  | 'CONVERGE'
  | 'EVOLVE_SWOOP'
  | 'LIFT_ACTIVATE'
  | 'ASH_DISCARD'
  | 'VOID_EXILE'
  | 'BOUNCE_EVO'
  | 'BLIND_REVEAL'
  | 'RELIC_BEAM'
  | 'RELIC_ABSORB'
  | 'RECYCLE_RESERVE';

export type CardFlightFaceMode = 'BACK_ONLY' | 'FACE_ONLY' | 'FLIP_TO_FACE';

export type FlightAnchorRef =
  | { kind: 'ZONE'; zoneKey: string }
  | { kind: 'HAND_INSTANCE'; instanceId: string; fallbackSide: 'bottom' | 'top' }
  | { kind: 'HAND_EDGE'; side: 'bottom' | 'top'; slotOffset?: number }
  | { kind: 'VOID_BADGE'; playerId: 0 | 1 }
  | { kind: 'CENTER' };

export interface CardFlightSpec {
  style: CardFlightStyle;
  from: FlightAnchorRef;
  to: FlightAnchorRef;
  /** Strictly enforced: BACK_ONLY never renders face art or card names mid-flight. */
  faceMode: CardFlightFaceMode;
  /** Only read when faceMode !== 'BACK_ONLY'. */
  cardId?: string;
  durationMs: number;
  delayMs?: number;
  startRotationDeg?: number;
  endRotationDeg?: number;
  arcLiftPx?: number;
}

export interface ActiveCardFlight extends CardFlightSpec {
  id: number;
}

interface CardFlightLayerProps {
  containerRef: RefObject<HTMLDivElement | null>;
  flights: ActiveCardFlight[];
}

interface Point {
  x: number;
  y: number;
}

function measureAnchor(
  container: HTMLDivElement,
  anchor: FlightAnchorRef,
): Point | null {
  const cRect = container.getBoundingClientRect();
  if (cRect.width === 0 || cRect.height === 0) return null;

  const centerOf = (el: Element): Point => {
    const r = el.getBoundingClientRect();
    return {
      x: r.left + r.width / 2 - cRect.left,
      y: r.top + r.height / 2 - cRect.top,
    };
  };

  switch (anchor.kind) {
    case 'CENTER':
      return { x: cRect.width / 2, y: cRect.height * 0.44 };

    case 'ZONE': {
      const el = container.querySelector(`[data-zone-key="${anchor.zoneKey}"]`);
      return el ? centerOf(el) : null;
    }

    case 'VOID_BADGE': {
      const badge = container.querySelector(
        `[data-void-badge-key="void-${anchor.playerId}"]`,
      );
      if (badge) return centerOf(badge);
      const fallen = container.querySelector(
        `[data-zone-key="fallen-${anchor.playerId}"]`,
      );
      if (fallen) {
        const pt = centerOf(fallen);
        return { x: pt.x, y: pt.y - 24 };
      }
      return null;
    }

    case 'HAND_INSTANCE': {
      const instEl = container.querySelector(
        `[data-hand-instance-id="${anchor.instanceId}"]`,
      );
      if (instEl) return centerOf(instEl);
      const fallbackEl = container.querySelector(
        `[data-hand-anchor="${anchor.fallbackSide}"]`,
      );
      if (fallbackEl) return centerOf(fallbackEl);
      return anchor.fallbackSide === 'bottom'
        ? { x: cRect.width / 2, y: cRect.height - 64 }
        : { x: cRect.width - 36, y: 66 };
    }

    case 'HAND_EDGE': {
      const handEl = container.querySelector(`[data-hand-anchor="${anchor.side}"]`);
      const offsetX = (anchor.slotOffset ?? 0) * 28;
      if (handEl) {
        const pt = centerOf(handEl);
        return { x: Math.max(36, Math.min(cRect.width - 36, pt.x + offsetX)), y: pt.y };
      }
      return anchor.side === 'bottom'
        ? { x: cRect.width / 2 + offsetX, y: cRect.height - 64 }
        : { x: cRect.width - 36, y: 66 };
    }
  }
}

function FlightCardBack({
  baseMatTint,
  crestTint,
  horizontalIcon = false,
}: {
  baseMatTint: string;
  crestTint: string;
  horizontalIcon?: boolean;
}) {
  return (
    <div
      style={{
        borderColor: `${crestTint}d4`,
        background: `linear-gradient(155deg, ${baseMatTint}, #0a0d17 62%, #04060c)`,
        boxShadow: `0 10px 24px rgba(0,0,0,0.85), 0 0 12px ${crestTint}38`,
      }}
      className="relative flex h-full w-full items-center justify-center rounded-[5px] border"
    >
      <div
        className="pointer-events-none absolute inset-[3px] rounded-[3px] border opacity-35"
        style={{ borderColor: crestTint }}
      />
      <CompassSigil
        className={`h-6 w-6 opacity-90 ${horizontalIcon ? 'rotate-90' : ''}`}
        style={{
          color: crestTint,
          filter: `drop-shadow(0 0 6px ${crestTint}66)`,
        }}
      />
    </div>
  );
}

function FlightCardFace({
  cardId,
  trailTone,
}: {
  cardId: string;
  trailTone?: 'violet' | 'indigo' | 'ash' | 'gold' | null;
}) {
  const { activeUniverse } = useUniverse();
  const card = activeUniverse.getCardById(cardId);
  if (!card) {
    return (
      <FlightCardBack
        baseMatTint={activeUniverse.theme.baseMatTint}
        crestTint={activeUniverse.theme.cardBackCrestTint}
      />
    );
  }

  const { theme: uniTheme } = activeUniverse;
  const frame = resolveOption2CardFrame(
    card,
    uniTheme,
    activeUniverse.getAffinityColor,
  );
  const elLabel = isUnitCard(card)
    ? affinityIndexToElement(card.affinityIndex)
    : null;
  const affinityColor = isUnitCard(card)
    ? activeUniverse.getAffinityColor(card.affinityIndex)
    : frame.outerBorder;

  const extraShadow =
    trailTone === 'violet'
      ? ', 0 0 22px rgba(168,85,247,0.85)'
      : trailTone === 'indigo'
        ? ', 0 0 22px rgba(99,102,241,0.85)'
        : trailTone === 'gold'
          ? ', 0 0 20px rgba(251,191,36,0.75)'
          : trailTone === 'ash'
            ? ', 0 0 14px rgba(148,163,184,0.45)'
            : '';

  return (
    <div
      style={{
        borderColor: frame.outerBorder,
        background: frame.background,
        boxShadow: `${frame.boxShadow}${extraShadow}`,
      }}
      className="relative flex h-full w-full flex-col justify-between overflow-hidden rounded-[5px] border-[1.5px] p-[3px] text-left"
    >
      {(frame.tier === 'EVOLVED' ||
        frame.tier === 'SPECIAL' ||
        frame.tier === 'FIELD') && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3px] border"
          style={{ borderColor: `${frame.innerAccent}88` }}
        />
      )}
      <div className="relative z-10 flex items-center justify-between gap-0.5">
        {isUnitCard(card) ? (
          <LevelCrest level={card.level} compact />
        ) : (
          <span
            className="truncate rounded bg-slate-950/85 px-1 text-[5.5px] font-black uppercase tracking-wider"
            style={{ color: frame.outerBorder }}
          >
            {activeUniverse.formatCategory(card.category)}
          </span>
        )}
        {elLabel ? (
          <span
            className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full border"
            style={{
              borderColor: affinityColor,
              backgroundColor: `${affinityColor}2e`,
              color: affinityColor,
            }}
          >
            <ElementIcon element={elLabel} className="h-2 w-2" />
          </span>
        ) : (
          <span style={{ color: frame.innerAccent }}>
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-2.5 w-2.5"
            />
          </span>
        )}
      </div>

      <div
        className="relative my-[2px] flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[3px] border"
        style={{
          borderColor: `${frame.innerAccent}85`,
          background: `radial-gradient(circle at center, ${affinityColor}34 0%, #050812 90%)`,
        }}
      >
        {elLabel ? (
          <ElementIcon
            element={elLabel}
            className="h-5 w-5 opacity-75"
            style={{ color: affinityColor }}
          />
        ) : (
          <span style={{ color: frame.outerBorder }}>
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-4.5 w-4.5 opacity-80"
            />
          </span>
        )}
        <CardArtImage imagePath={card.imagePath} alt={card.name} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/92 via-slate-950/50 to-transparent px-0.5 pb-[1px] pt-1.5">
          <div className="truncate text-[6px] font-extrabold leading-none text-slate-100">
            {card.name}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CardFlightLayer({ containerRef, flights }: CardFlightLayerProps) {
  const { activeUniverse } = useUniverse();
  const [coords, setCoords] = useState<
    Record<number, { from: Point; to: Point; center: Point }>
  >({});
  const [flightCardSize, setFlightCardSize] = useState<{ w: number; h: number }>({
    w: 62,
    h: 78,
  });

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || flights.length === 0) {
      setCoords({});
      return;
    }

    const compute = () => {
      const cRect = container.getBoundingClientRect();
      const matEl = container.querySelector('.playmat-surface');
      const mRect = matEl?.getBoundingClientRect();
      const center: Point = mRect
        ? {
            x: mRect.left + mRect.width / 2 - cRect.left,
            y: mRect.top + mRect.height / 2 - cRect.top,
          }
        : { x: cRect.width / 2, y: cRect.height * 0.44 };

      const sampleSlot = container.querySelector('[data-zone-key^="deploy-"]');
      if (sampleSlot) {
        const sr = sampleSlot.getBoundingClientRect();
        if (sr.width >= 36 && sr.height >= 44) {
          const w = Math.max(46, Math.min(136, Math.round(sr.width * 0.92)));
          const h = Math.max(58, Math.min(170, Math.round(sr.height * 0.92)));
          setFlightCardSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
        }
      }

      const next: Record<number, { from: Point; to: Point; center: Point }> = {};
      for (const f of flights) {
        const from = measureAnchor(container, f.from);
        const to = measureAnchor(container, f.to);
        if (from && to) {
          next[f.id] = { from, to, center };
        }
      }
      setCoords(next);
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
  }, [containerRef, flights]);

  if (flights.length === 0) return null;

  const { baseMatTint, cardBackCrestTint } = activeUniverse.theme;
  const beamFlights = flights.filter((f) => f.style === 'RELIC_BEAM');
  const cardFlights = flights.filter((f) => f.style !== 'RELIC_BEAM');

  return (
    <div
      data-card-flight-layer="true"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[36] overflow-hidden"
    >
      {/* Glowing Attach Tether Beam Layer (Relic -> Host Unit) */}
      {beamFlights.length > 0 && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <filter id="flight-beam-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {beamFlights.map((f) => {
            const c = coords[f.id];
            if (!c) return null;
            return (
              <g key={f.id} filter="url(#flight-beam-glow)">
                <line
                  x1={c.from.x}
                  y1={c.from.y}
                  x2={c.to.x}
                  y2={c.to.y}
                  stroke="#fde047"
                  strokeWidth="5"
                  strokeOpacity="0.45"
                  strokeLinecap="round"
                  className="vfx-relic-beam"
                  style={{ '--flight-dur': `${f.durationMs}ms` } as CSSProperties}
                />
                <line
                  x1={c.from.x}
                  y1={c.from.y}
                  x2={c.to.x}
                  y2={c.to.y}
                  stroke="#fef9c3"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  className="vfx-relic-beam"
                  style={{ '--flight-dur': `${f.durationMs}ms` } as CSSProperties}
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Flat Screen-Space Flying Card Layer */}
      {cardFlights.map((f) => {
        const c = coords[f.id];
        if (!c) return null;

        const delayMs = f.delayMs ?? 0;
        const dx = c.to.x - c.from.x;
        const dy = c.to.y - c.from.y;
        const defaultLift =
          f.style === 'EVOLVE_SWOOP' || f.style === 'BOUNCE_EVO'
            ? -36
            : f.style === 'ASH_DISCARD' || f.style === 'RECYCLE_RESERVE'
              ? -24
              : f.style === 'DEAL'
                ? -16
                : -26;
        const arcLift = f.arcLiftPx ?? defaultLift;
        const midX =
          f.style === 'BLIND_REVEAL'
            ? c.center.x
            : (c.from.x + c.to.x) / 2 + (Math.abs(dx) < 18 ? 20 : 0);
        const midY =
          f.style === 'BLIND_REVEAL'
            ? c.center.y
            : (c.from.y + c.to.y) / 2 + arcLift;

        const r0 = f.startRotationDeg ?? 0;
        const r1 =
          f.endRotationDeg ??
          (f.style === 'CONCEAL' ? -90 : f.style === 'RELIC_ABSORB' ? 12 : 0);
        const rm = (r0 + r1) / 2 + (dx >= 0 ? 4 : -4);

        const s0 =
          f.style === 'DEAL'
            ? 0.78
            : f.style === 'CONVERGE'
              ? 0.96
              : f.style === 'RELIC_ABSORB'
                ? 0.94
                : 0.92;
        const sm =
          f.style === 'EVOLVE_SWOOP'
            ? 1.18
            : f.style === 'BOUNCE_EVO'
              ? 1.12
              : f.style === 'ASH_DISCARD'
                ? 0.96
                : 1.06;
        const s1 =
          f.style === 'CONVERGE'
            ? 0.45
            : f.style === 'ASH_DISCARD' || f.style === 'RECYCLE_RESERVE'
              ? 0.78
              : f.style === 'CONCEAL'
                ? 0.76
                : f.style === 'RELIC_ABSORB'
                  ? 0.82
                  : 1;
        const o1 =
          f.style === 'CONVERGE'
            ? 0.15
            : f.style === 'ASH_DISCARD'
              ? 0.25
              : f.style === 'RECYCLE_RESERVE'
                ? 0.45
                : 1;

        const animClass =
          f.style === 'LIFT_ACTIVATE'
            ? 'card-flight-lift'
            : f.style === 'VOID_EXILE'
              ? 'card-flight-void'
              : f.style === 'BLIND_REVEAL'
                ? 'card-flight-blind'
                : 'card-flight-arc';

        const trailTone =
          f.style === 'EVOLVE_SWOOP' || f.style === 'BOUNCE_EVO'
            ? 'violet'
            : f.style === 'VOID_EXILE'
              ? 'indigo'
              : f.style === 'ASH_DISCARD'
                ? 'ash'
                : f.style === 'LIFT_ACTIVATE'
                  ? 'gold'
                  : null;

        const cssVars = {
          '--fx': `${c.from.x.toFixed(1)}px`,
          '--fy': `${c.from.y.toFixed(1)}px`,
          '--mx': `${midX.toFixed(1)}px`,
          '--my': `${midY.toFixed(1)}px`,
          '--tx': `${c.to.x.toFixed(1)}px`,
          '--ty': `${c.to.y.toFixed(1)}px`,
          '--r0': `${r0}deg`,
          '--rm': `${rm.toFixed(1)}deg`,
          '--r1': `${r1}deg`,
          '--s0': String(s0),
          '--sm': String(sm),
          '--s1': String(s1),
          '--o0': '0.96',
          '--o1': String(o1),
          '--flight-dur': `${f.durationMs}ms`,
          '--flight-delay': `${delayMs}ms`,
        } as CSSProperties;

        // Strictly honor hidden-info rule: BACK_ONLY never renders card face
        const showBackOnly = f.faceMode === 'BACK_ONLY' || !f.cardId;
        const showFlipToFace = f.faceMode === 'FLIP_TO_FACE' && Boolean(f.cardId);

        const flipDur =
          f.style === 'BLIND_REVEAL'
            ? Math.round(f.durationMs * 0.34)
            : Math.round(f.durationMs * 0.78);
        const flipDelay =
          f.style === 'BLIND_REVEAL'
            ? delayMs + Math.round(f.durationMs * 0.22)
            : delayMs + Math.round(f.durationMs * 0.08);

        return (
          <div
            key={f.id}
            data-flight-style={f.style}
            data-flight-face={showBackOnly ? 'back' : f.faceMode.toLowerCase()}
            style={{
              ...cssVars,
              width: `${flightCardSize.w}px`,
              height: `${flightCardSize.h}px`,
            }}
            className={`pointer-events-none absolute left-0 top-0 will-change-transform ${animClass}`}
          >
            {showBackOnly ? (
              <FlightCardBack
                baseMatTint={baseMatTint}
                crestTint={cardBackCrestTint}
                horizontalIcon={f.style === 'CONCEAL' && Math.abs(dy) < 1}
              />
            ) : showFlipToFace ? (
              <div className="relative h-full w-full">
                <div
                  className="flight-flip-back absolute inset-0"
                  style={
                    {
                      '--flip-dur': `${flipDur}ms`,
                      '--flip-delay': `${flipDelay}ms`,
                    } as CSSProperties
                  }
                >
                  <FlightCardBack
                    baseMatTint={baseMatTint}
                    crestTint={cardBackCrestTint}
                  />
                </div>
                <div
                  className="flight-flip-front absolute inset-0"
                  style={
                    {
                      '--flip-dur': `${flipDur}ms`,
                      '--flip-delay': `${flipDelay}ms`,
                    } as CSSProperties
                  }
                >
                  <FlightCardFace cardId={f.cardId!} trailTone={trailTone} />
                </div>
              </div>
            ) : (
              <FlightCardFace cardId={f.cardId!} trailTone={trailTone} />
            )}

            {/* Subtle Violet / Indigo Aura Ring for Evolve Swoop, Evo Bounce, and Void Exile */}
            {(f.style === 'EVOLVE_SWOOP' ||
              f.style === 'BOUNCE_EVO' ||
              f.style === 'VOID_EXILE') && (
              <div
                className={`pointer-events-none absolute -inset-1.5 rounded-lg border ${
                  f.style === 'VOID_EXILE'
                    ? 'border-indigo-400/80 shadow-[0_0_18px_rgba(99,102,241,0.85)]'
                    : 'border-violet-300/80 shadow-[0_0_18px_rgba(168,85,247,0.85)]'
                }`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

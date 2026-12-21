import { useEffect, useRef, useState } from 'react';
import { affinityIndexToElement, isUnitCard } from '../../data';
import { useUniverse } from '../context/UniverseContext';
import { resolveOption2CardFrame } from '../styles';
import { CardArtImage } from './CardArtImage';
import { CompassSigil, ElementIcon, SubtypeIcon } from './CardIcons';

interface CardStackSlotProps {
  kind: 'reserve' | 'evolution' | 'fallen';
  count: number;
  topCardId?: string | null;
  heightClass: string;
  label: string;
  title?: string;
  zoneKey?: string;
  voidCount?: number;
  voidBadgeSide?: 'left' | 'right';
  voidBadgeKey?: string;
  shuffleTick?: number;
  onOpenZone?: () => void;
  onOpenVoid?: () => void;
}

/**
 * Computes stepped physical card-stack shadow proportional to deck/pile depth.
 */
function buildStackShadow(
  count: number,
  edgeColor: string,
  accentColor: string,
): string | undefined {
  if (count <= 0) return undefined;
  const layers =
    count >= 14 ? 5 : count >= 9 ? 4 : count >= 5 ? 3 : count >= 2 ? 2 : 1;
  const parts: string[] = [];
  for (let i = 1; i <= layers; i++) {
    const y = i * 1.4;
    parts.push(`0 ${y.toFixed(1)}px 0 ${i % 2 === 0 ? accentColor : edgeColor}`);
  }
  parts.push(`0 ${(layers * 1.6 + 4).toFixed(1)}px 10px rgba(0,0,0,0.78)`);
  return parts.join(', ');
}

export function CardStackSlot({
  kind,
  count,
  topCardId = null,
  heightClass,
  label,
  title,
  zoneKey,
  voidCount = 0,
  voidBadgeSide = 'left',
  voidBadgeKey,
  shuffleTick = 0,
  onOpenZone,
  onOpenVoid,
}: CardStackSlotProps) {
  const { activeUniverse } = useUniverse();
  const { theme: uniTheme } = activeUniverse;
  const isInteractive = Boolean(onOpenZone);

  const prevCountRef = useRef<number>(count);
  const prevVoidRef = useRef<number>(voidCount);
  const prevShuffleRef = useRef<number>(shuffleTick);
  const [pulsing, setPulsing] = useState<boolean>(false);
  const [shuffling, setShuffling] = useState<boolean>(false);
  const [voidPulsing, setVoidPulsing] = useState<boolean>(false);

  // Subtle slot pulse + count bump whenever a card enters or leaves the stack
  useEffect(() => {
    if (prevCountRef.current === count) return;
    prevCountRef.current = count;
    setPulsing(true);
    const t = window.setTimeout(() => setPulsing(false), 250);
    return () => window.clearTimeout(t);
  }, [count]);

  // Void badge indigo pulse when exiled card count increases
  useEffect(() => {
    if (prevVoidRef.current === voidCount) return;
    const grew = voidCount > prevVoidRef.current;
    prevVoidRef.current = voidCount;
    if (!grew) return;
    setVoidPulsing(true);
    const t = window.setTimeout(() => setVoidPulsing(false), 380);
    return () => window.clearTimeout(t);
  }, [voidCount]);

  // Crisp 2-beat Reserve stack shuffle wobble (~240ms)
  useEffect(() => {
    if (shuffleTick === prevShuffleRef.current || shuffleTick <= 0) return;
    prevShuffleRef.current = shuffleTick;
    setShuffling(true);
    const t = window.setTimeout(() => setShuffling(false), 260);
    return () => window.clearTimeout(t);
  }, [shuffleTick]);
  const topCard =
    kind === 'fallen' && count > 0 && topCardId
      ? activeUniverse.getCardById(topCardId) ?? null
      : null;

  const topFrame = topCard
    ? resolveOption2CardFrame(topCard, uniTheme, activeUniverse.getAffinityColor)
    : null;
  const topFrameAccent = topFrame?.outerBorder ?? uniTheme.cardBackCrestTint;
  const topInnerAccent = topFrame?.innerAccent ?? topFrameAccent;
  const topAffinityColor =
    topCard && isUnitCard(topCard)
      ? activeUniverse.getAffinityColor(topCard.affinityIndex)
      : topFrameAccent;
  const topEl =
    topCard && isUnitCard(topCard)
      ? affinityIndexToElement(topCard.affinityIndex)
      : null;

  const stackShadow =
    kind === 'evolution'
      ? buildStackShadow(count, '#2e1065', '#4c1d95')
      : kind === 'reserve'
        ? buildStackShadow(count, '#0f172a', '#334155')
        : buildStackShadow(count, '#1e293b', '#475569');

  const countPillBorder =
    kind === 'evolution'
      ? 'border-violet-300/75 bg-violet-950/95 text-violet-100'
      : kind === 'reserve'
        ? 'border-cyan-300/65 bg-slate-950/95 text-cyan-100'
        : 'border-amber-300/60 bg-slate-950/95 text-slate-100';

  const cardBackTint =
    kind === 'evolution'
      ? uniTheme.frameAccents.evolvedUnit
      : uniTheme.cardBackCrestTint;

  const content =
    count === 0 ? (
      /* Empty etched geometric recess */
      <div className="stone-slot flex h-full w-full flex-col items-center justify-center rounded-md text-center">
        <span className="text-[7px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
          {label}
        </span>
        <span className="mt-0.5 font-mono text-[10px] font-bold text-slate-600">
          0
        </span>
      </div>
    ) : topCard && topFrame ? (
      /* Top Discard Zone Card styled with Option 2 framing */
      <div
        style={{
          boxShadow: stackShadow,
          borderColor: topFrame.outerBorder,
          background: topFrame.background,
        }}
        className="relative flex h-[92%] w-[92%] flex-col justify-between overflow-hidden rounded-[5px] border-[1.5px] p-[3px] text-left"
      >
        {(topFrame.tier === 'EVOLVED' ||
          topFrame.tier === 'SPECIAL' ||
          topFrame.tier === 'FIELD') && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3px] border"
            style={{ borderColor: `${topInnerAccent}88` }}
          />
        )}
        <span className="relative z-10 rounded-[2px] bg-slate-950/85 px-1 py-[0.5px] text-[5.5px] font-black uppercase tracking-wider text-amber-200/90">
          {label}
        </span>
        <div
          className="relative my-[2px] flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[2.5px] border"
          style={{
            borderColor: `${topInnerAccent}88`,
            background: `radial-gradient(circle at center, ${topAffinityColor}34 0%, #050812 90%)`,
          }}
        >
          {topEl ? (
            <ElementIcon
              element={topEl}
              className="h-4 w-4 opacity-70"
              style={{ color: topAffinityColor }}
            />
          ) : (
            <span style={{ color: topFrameAccent }}>
              <SubtypeIcon
                category={topCard.category}
                subtype={topCard.subtype}
                className="h-4 w-4 opacity-75"
              />
            </span>
          )}
          <CardArtImage imagePath={topCard.imagePath} alt={topCard.name} />
        </div>
        <div className="yiny-compact-hide relative z-10 truncate rounded-[2px] bg-slate-950/90 px-1 py-[0.5px] text-[6px] font-extrabold leading-tight text-slate-100">
          {topCard.name}
        </div>
      </div>
    ) : (
      /* Reserve or Evolution Card-Back Stack lying flat on mat */
      <div
        style={{
          boxShadow: stackShadow,
          borderColor: `${cardBackTint}b8`,
          background: `linear-gradient(155deg, ${uniTheme.baseMatTint}, #080b15 65%, #04060c)`,
        }}
        className="relative flex h-[92%] w-[92%] flex-col items-center justify-between rounded-[5px] border p-1"
      >
        <div
          className="pointer-events-none absolute inset-[2.5px] rounded-[3px] border opacity-30"
          style={{ borderColor: cardBackTint }}
        />
        <span className="text-[6px] font-black uppercase tracking-wider text-slate-300/85">
          {label}
        </span>
        <CompassSigil
          className="h-5 w-5 opacity-85"
          style={{
            color: cardBackTint,
            filter: `drop-shadow(0 0 5px ${cardBackTint}55)`,
          }}
        />
        <span className="h-1.5" />
      </div>
    );

  return (
    <div
      data-zone-key={zoneKey}
      className={`relative flex ${heightClass} w-full items-center justify-center`}
    >
      <div
        className={`flex h-full w-full items-center justify-center ${
          shuffling ? 'stack-shuffle-wobble' : pulsing ? 'stack-slot-pulse' : ''
        }`}
      >
        {isInteractive ? (
          <button
            type="button"
            onClick={onOpenZone}
            title={title}
            className="flex h-full w-full cursor-pointer items-center justify-center rounded-md transition hover:brightness-115 active:brightness-125"
          >
            {content}
          </button>
        ) : (
          <div
            title={title}
            className="flex h-full w-full items-center justify-center rounded-md"
          >
            {content}
          </div>
        )}
      </div>

      {/* Crisp Flat Count Pill */}
      {count > 0 && (
        <span
          className={`pointer-events-none absolute -bottom-1.5 left-1/2 z-20 -translate-x-1/2 rounded-full border px-1.5 py-0 font-mono text-[8.5px] font-black leading-tight shadow-[0_2px_8px_rgba(0,0,0,0.9)] ${countPillBorder} ${
            pulsing ? 'stack-count-bump' : ''
          }`}
        >
          {count}
        </span>
      )}

      {/* Collapsed Void Zone Tap-to-Open Badge (shown when >= 1 card is exiled) */}
      {voidCount > 0 && onOpenVoid && (
        <button
          type="button"
          data-void-badge-key={voidBadgeKey}
          onClick={(e) => {
            e.stopPropagation();
            onOpenVoid();
          }}
          title="Open Void Zone (Exiled)"
          className={`absolute -top-1.5 z-30 rounded-full border border-purple-300 bg-purple-950/95 px-1.5 py-0.5 font-mono text-[8px] font-black text-purple-100 shadow-[0_0_10px_rgba(168,85,247,0.65)] transition hover:bg-purple-900 ${
            voidBadgeSide === 'left' ? '-left-1' : '-right-1'
          } ${voidPulsing ? 'void-badge-pulse' : ''}`}
        >
          ∅{voidCount}
        </button>
      )}
    </div>
  );
}

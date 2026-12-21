import { affinityIndexToElement, isUnitCard } from '../../data';
import { useUniverse } from '../context/UniverseContext';
import type { EffectSpotlightData } from '../presentation/playbackQueue';
import { resolveOption2CardFrame } from '../styles';
import { CardArtImage } from './CardArtImage';
import { ElementIcon, SubtypeIcon } from './CardIcons';

interface EffectSpotlightBannerProps {
  spotlight: EffectSpotlightData;
  onSkip: () => void;
}

const TONE_BADGE_CLASS: Record<EffectSpotlightData['triggerTone'], string> = {
  reveal: 'border-amber-300/80 bg-amber-500/25 text-amber-100',
  deploy: 'border-cyan-300/80 bg-cyan-500/25 text-cyan-100',
  active: 'border-emerald-300/80 bg-emerald-500/25 text-emerald-100',
  exit: 'border-rose-300/80 bg-rose-500/25 text-rose-100',
  spell: 'border-teal-300/80 bg-teal-500/25 text-teal-100',
  field: 'border-teal-200/85 bg-teal-400/25 text-teal-50',
  trap: 'border-pink-400/85 bg-pink-500/25 text-pink-100',
  muted: 'border-slate-500/70 bg-slate-800/90 text-slate-200',
};

export function EffectSpotlightBanner({
  spotlight,
  onSkip,
}: EffectSpotlightBannerProps) {
  const { activeUniverse } = useUniverse();
  const card = activeUniverse.getCardById(spotlight.cardId);
  const frame = card
    ? resolveOption2CardFrame(
        card,
        activeUniverse.theme,
        activeUniverse.getAffinityColor,
      )
    : null;
  const frameAccent = frame?.outerBorder ?? '#f59e0b';
  const elLabel =
    card && isUnitCard(card) ? affinityIndexToElement(card.affinityIndex) : null;
  const affinityColor =
    card && isUnitCard(card)
      ? activeUniverse.getAffinityColor(card.affinityIndex)
      : frameAccent;

  return (
    <button
      key={spotlight.id}
      type="button"
      data-effect-spotlight="true"
      onClick={onSkip}
      title="Tap to skip to next step"
      style={{
        borderColor: `${frameAccent}dd`,
        boxShadow: `0 12px 30px rgba(0,0,0,0.9), 0 0 22px ${frameAccent}45`,
      }}
      className="effect-banner-slide pointer-events-auto absolute inset-x-3 top-2 z-40 mx-auto flex max-w-md cursor-pointer items-center gap-2.5 rounded-xl border-2 bg-gradient-to-r from-[#1a1308]/95 via-[#0f1526]/95 to-[#17102a]/95 px-2.5 py-2 text-left backdrop-blur-md transition active:scale-[0.99] [@media(max-height:480px)]:inset-x-2 [@media(max-height:480px)]:top-1.5 [@media(max-height:480px)]:gap-2 [@media(max-height:480px)]:px-2 [@media(max-height:480px)]:py-1.5"
    >
      {/* Compact Card Mini-Art */}
      <div
        className="relative flex h-12 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-slate-950 shadow-inner [@media(max-height:480px)]:h-9 [@media(max-height:480px)]:w-7"
        style={{
          borderColor: `${frameAccent}aa`,
          background: `radial-gradient(circle at center, ${affinityColor}38 0%, #050812 92%)`,
        }}
      >
        {elLabel ? (
          <ElementIcon
            element={elLabel}
            className="h-5 w-5 opacity-75"
            style={{ color: affinityColor }}
          />
        ) : card ? (
          <span style={{ color: frameAccent }}>
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-5 w-5 opacity-80"
            />
          </span>
        ) : null}
        {card && <CardArtImage imagePath={card.imagePath} alt={card.name} />}
      </div>

      {/* Name + Trigger Pill + 1-2 Line Rules Summary */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[7.5px] font-black uppercase tracking-wider ${TONE_BADGE_CLASS[spotlight.triggerTone]}`}
            >
              {spotlight.triggerBadge}
            </span>
            <span className="truncate text-[11px] font-extrabold text-white">
              {spotlight.cardName}
            </span>
          </div>
          <span className="shrink-0 text-[7.5px] font-bold uppercase tracking-wider text-slate-400">
            {spotlight.statusTag ? `${spotlight.statusTag} • ` : ''}Tap ▸
          </span>
        </div>
        <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-amber-50/95">
          {spotlight.summary}
        </p>
      </div>
    </button>
  );
}

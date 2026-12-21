import { affinityIndexToElement, isUnitCard } from '../../data';
import type { EffectiveUnitStats, ElementalOutcome, Stance } from '../../engine';
import { playSfx } from '../audio/sfx';
import { useUniverse } from '../context/UniverseContext';
import { resolveOption2CardFrame } from '../styles';
import { CardArtImage } from './CardArtImage';
import {
  CompassSigil,
  ElementIcon,
  LevelCrest,
  RelicBadgeIcon,
  ShieldIcon,
  SubtypeIcon,
  SwordIcon,
} from './CardIcons';

export type CardFlipMode = 'COMBAT_REVEAL' | 'MANUAL_REVEAL' | 'FORCE_CONCEAL';

export interface CardTileProps {
  cardId: string;
  variant: 'field' | 'hand';
  /** Distinguishes Unit / Strategy / Field slots when `variant="field"` */
  zoneKind?: 'unit' | 'strategy' | 'field';
  faceUp?: boolean;
  stance?: Stance;
  stats?: EffectiveUnitStats | null;
  hasRelic?: boolean;
  isTetherHighlighted?: boolean;
  isSelected?: boolean;
  isLifted?: boolean;
  isTargetable?: boolean;
  isSelectedTarget?: boolean;
  hasAttacked?: boolean;
  isSameTurnLockedTrap?: boolean;
  canActIndicator?: boolean;
  matchupBadge?: ElementalOutcome | null;
  clashLinkNumber?: number | null;
  flipMode?: CardFlipMode | null;
  isLanding?: boolean;
  isFlightHidden?: boolean;
  isHitShaking?: boolean;
  lungeDirection?: 'up' | 'down' | null;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

function shortKeywordLabel(subtype: string | null): string | null {
  if (!subtype) return null;
  if (subtype === 'Active (Once per turn)') return 'Active';
  if (subtype === 'On Fallen') return 'On Exit';
  return subtype;
}

export function CardTile({
  cardId,
  variant,
  zoneKind,
  faceUp = true,
  stance = 'ATTACK',
  stats,
  hasRelic = false,
  isTetherHighlighted = false,
  isSelected = false,
  isLifted = false,
  isTargetable = false,
  isSelectedTarget = false,
  hasAttacked = false,
  isSameTurnLockedTrap = false,
  canActIndicator = false,
  matchupBadge = null,
  clashLinkNumber = null,
  flipMode = null,
  isLanding = false,
  isFlightHidden = false,
  isHitShaking = false,
  lungeDirection = null,
  onClick,
  onMouseEnter,
  onMouseLeave,
}: CardTileProps) {
  const { activeUniverse } = useUniverse();
  const card = activeUniverse.requireCardById(cardId);
  const { theme: uniTheme } = activeUniverse;

  const resolvedZoneKind: 'unit' | 'strategy' | 'field' =
    zoneKind ??
    (card.category === 'Divine Intervention'
      ? 'field'
      : isUnitCard(card)
        ? 'unit'
        : 'strategy');

  const frame = resolveOption2CardFrame(
    card,
    uniTheme,
    activeUniverse.getAffinityColor,
  );
  const baseMatTint = uniTheme.baseMatTint;
  const cardBackTint = uniTheme.cardBackCrestTint;

  const ringClass = isSelectedTarget
    ? 'ring-2 ring-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.75)]'
    : isTargetable
      ? 'zone-legal-pulse'
      : isTetherHighlighted
        ? 'ring-2 ring-yellow-300 shadow-[0_0_16px_rgba(253,224,71,0.75)]'
        : isSelected || isLifted
          ? 'ring-2 ring-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.65)]'
          : '';

  const motionClass = `${isHitShaking ? 'hit-micro-shake' : ''} ${
    lungeDirection === 'up'
      ? 'vfx-lunge-up'
      : lungeDirection === 'down'
        ? 'vfx-lunge-down'
        : ''
  } ${isLanding ? 'card-land-settle' : ''} ${isFlightHidden ? 'opacity-0 pointer-events-none' : ''}`;

  const flipAnimClass =
    flipMode === 'COMBAT_REVEAL'
      ? 'card-flip-reveal-def'
      : flipMode === 'MANUAL_REVEAL'
        ? 'card-flip-reveal-atk'
        : flipMode === 'FORCE_CONCEAL'
          ? 'card-force-conceal'
          : '';

  const renderTierOrnament = (compactField: boolean) => {
    if (frame.tier === 'SPECIAL') {
      return (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3.5px] border"
            style={{ borderColor: `${frame.innerAccent}88` }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-[2px] top-[2px] z-[6] h-1.5 w-1.5 border-l-2 border-t-2"
            style={{ borderColor: frame.innerAccent }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-[2px] top-[2px] z-[6] h-1.5 w-1.5 border-r-2 border-t-2"
            style={{ borderColor: frame.innerAccent }}
          />
        </>
      );
    }
    if (frame.tier === 'EVOLVED') {
      return (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3.5px] border"
            style={{
              borderColor: '#e5c07b',
              boxShadow: 'inset 0 0 0 1px rgba(226,232,240,0.45)',
            }}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute right-0.5 top-0.5 z-20 flex items-center justify-center rounded-sm border border-amber-200/80 bg-slate-950/90 font-black leading-none text-amber-200 shadow ${
              compactField ? 'h-2.5 w-2.5 text-[6px]' : 'h-3.5 w-3.5 text-[8px]'
            }`}
          >
            ♛
          </span>
        </>
      );
    }
    if (frame.tier === 'FIELD') {
      return (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3.5px] border"
          style={{ borderColor: 'rgba(229,192,123,0.72)' }}
        />
      );
    }
    return null;
  };

  const renderClashBadge = () =>
    clashLinkNumber ? (
      <span className="clash-ring-pulse pointer-events-none absolute -left-1.5 -top-1.5 z-30 flex h-5 items-center gap-0.5 rounded-full border-2 border-amber-300 bg-gradient-to-br from-pink-700 to-purple-950 px-1 font-mono text-[8px] font-black uppercase tracking-tight text-amber-100 shadow-[0_0_12px_rgba(236,72,153,0.85)]">
        C{clashLinkNumber}
      </span>
    ) : null;

  const renderMatchupBadge = () => {
    if (!matchupBadge || matchupBadge === 'NEUTRAL') return null;
    const cfg =
      matchupBadge === 'BREAK'
        ? {
            label: 'BREAK +300 • PIERCE',
            shortLabel: 'BREAK',
            cls: 'border-amber-300 bg-gradient-to-r from-rose-700 via-orange-600 to-amber-600 text-white shadow-[0_0_14px_rgba(249,115,22,0.8)]',
          }
        : matchupBadge === 'FORTIFY'
          ? {
              label: 'FORTIFY +500 DEF',
              shortLabel: 'FORTIFY',
              cls: 'border-cyan-200 bg-gradient-to-r from-cyan-800 to-slate-800 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.75)]',
            }
          : {
              label: 'OPEN FLANK',
              shortLabel: 'FLANK',
              cls: 'border-amber-300 bg-gradient-to-r from-amber-700 to-yellow-700 text-amber-50 shadow-[0_0_12px_rgba(245,158,11,0.7)]',
            };
    return (
      <span
        className={`pointer-events-none absolute -top-2.5 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[6px] font-black uppercase tracking-wider ${cfg.cls}`}
      >
        <span className="yiny-compact-hide">{cfg.label}</span>
        <span className="hidden [@media(max-height:480px)]:inline">{cfg.shortLabel}</span>
      </span>
    );
  };

  const renderImpactFlash = () =>
    isHitShaking ? (
      <span className="impact-flash-anim pointer-events-none absolute inset-0 z-30 rounded-md bg-[radial-gradient(circle,rgba(255,255,255,0.95)_0%,rgba(244,63,94,0.65)_55%,transparent_100%)]" />
    ) : null;

  const handleButtonClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (onClick) {
      e.stopPropagation();
      playSfx('cardSelect');
      onClick();
    }
  };

  const keywordPill =
    card.category === 'Special Unit' || card.category === 'Evolved Unit'
      ? shortKeywordLabel(activeUniverse.formatSubtype(card.category, card.subtype))
      : null;

  // =========================================================================
  // FIELD MODE — Miniature Option 2 framed YINY cards inside flat 5×2 slots
  // =========================================================================
  if (variant === 'field') {
    // 1. Face-Down Concealed Unit (Horizontal obsidian card back, fits cleanly inside aspect-[4/5])
    if (resolvedZoneKind === 'unit' && !faceUp) {
      return (
        <button
          type="button"
          data-sfx="custom"
          data-card-interactive="true"
          onClick={handleButtonClick}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          style={{
            borderColor: `${cardBackTint}b8`,
            background: `linear-gradient(145deg, ${baseMatTint}, #0a0d17 62%, #04060c)`,
          }}
          className={`group relative flex h-[60%] w-[92%] cursor-pointer items-center justify-center rounded-[5px] border shadow-[0_4px_10px_rgba(0,0,0,0.8)] transition active:brightness-115 ${ringClass} ${motionClass} ${flipMode === 'FORCE_CONCEAL' ? 'card-force-conceal' : ''}`}
        >
          <div
            className="pointer-events-none absolute inset-[3px] rounded-[3px] border opacity-35"
            style={{ borderColor: cardBackTint }}
          />
          <CompassSigil
            className="h-5 w-5 rotate-90 opacity-90"
            style={{
              color: cardBackTint,
              filter: `drop-shadow(0 0 5px ${cardBackTint}66)`,
            }}
          />
          <span className="sr-only">Concealed Unit</span>
          {canActIndicator && (
            <span className="absolute -left-1 -top-1 z-20 h-2.5 w-2.5 rounded-full border border-slate-950 bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.95)]" />
          )}
          {renderClashBadge()}
          {renderImpactFlash()}
        </button>
      );
    }

    // 2. Face-Down Set Strategy / Trap (Upright obsidian card back)
    if (resolvedZoneKind === 'strategy' && !faceUp) {
      return (
        <button
          type="button"
          data-sfx="custom"
          data-card-interactive="true"
          onClick={handleButtonClick}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          style={{
            borderColor: `${cardBackTint}b8`,
            background: `linear-gradient(160deg, ${baseMatTint}, #0b0915 62%, #05040a)`,
          }}
          className={`group relative flex h-[92%] w-[90%] cursor-pointer flex-col items-center justify-center rounded-[5px] border shadow-[0_4px_10px_rgba(0,0,0,0.78)] transition active:brightness-115 ${ringClass} ${motionClass}`}
        >
          <div
            className="pointer-events-none absolute inset-[3px] rounded-[3px] border opacity-35"
            style={{ borderColor: cardBackTint }}
          />
          <CompassSigil
            className="h-5 w-5 opacity-85"
            style={{
              color: cardBackTint,
              filter: `drop-shadow(0 0 5px ${cardBackTint}55)`,
            }}
          />
          <span className="sr-only">Set Trap Card</span>
          {isSameTurnLockedTrap && (
            <span
              title="Cannot activate on the turn it was Set"
              className="absolute -right-1 -top-1 rounded-full border border-slate-600 bg-slate-950 px-1 text-[7px] text-amber-200 shadow"
            >
              🔒
            </span>
          )}
          {renderClashBadge()}
        </button>
      );
    }

    const effectiveAtk = stats?.atk ?? (isUnitCard(card) ? card.atk : null);
    const effectiveDef = stats?.def ?? (isUnitCard(card) ? card.def : null);
    const baseAtk = isUnitCard(card) ? card.atk : null;
    const baseDef = isUnitCard(card) ? card.def : null;

    const atkColor =
      effectiveAtk !== null && baseAtk !== null
        ? effectiveAtk > baseAtk
          ? 'text-emerald-300'
          : effectiveAtk < baseAtk
            ? 'text-rose-400'
            : 'text-white'
        : 'text-white';

    const defColor =
      effectiveDef !== null && baseDef !== null
        ? effectiveDef > baseDef
          ? 'text-cyan-300'
          : effectiveDef < baseDef
            ? 'text-rose-400'
            : 'text-white'
        : 'text-white';

    const elLabel = isUnitCard(card)
      ? affinityIndexToElement(card.affinityIndex)
      : null;
    const affinityColor = isUnitCard(card)
      ? activeUniverse.getAffinityColor(card.affinityIndex)
      : frame.outerBorder;

    // 3 & 4. Unified Field Unit — Face-Up ATTACK (0°) & DEFENSE (-90° scaled)
    // Shares one DOM tree so STANCE_SWITCHED animates smoothly (~240ms) while keeping the stat pill upright.
    if (resolvedZoneKind === 'unit') {
      const isDefense = stance === 'DEFENSE';
      return (
        <button
          type="button"
          data-sfx="custom"
          data-card-interactive="true"
          data-unit-stance={stance}
          data-frame-tier={frame.tier}
          onClick={handleButtonClick}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          className={`relative flex h-full w-full cursor-pointer items-center justify-center overflow-visible rounded-md transition active:brightness-115 ${
            !isDefense && hasAttacked ? 'opacity-75 saturate-75' : ''
          } ${motionClass}`}
        >
          {/* Unified Miniature Option 2 Framed Card (smoothly rotates 0deg <-> -90deg & scales to fit aspect-[4/5]) */}
          <div
            style={{
              borderColor: frame.outerBorder,
              background: frame.background,
              boxShadow: frame.boxShadow,
              transform: isDefense
                ? 'translateY(-3px) rotate(-90deg) scale(0.71)'
                : 'translateY(0px) rotate(0deg) scale(1)',
            }}
            className={`relative flex h-[92%] w-[92%] flex-col justify-between overflow-hidden rounded-[5px] border-[1.5px] px-[3px] pb-[7px] pt-[3px] text-left transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${ringClass} ${flipAnimClass}`}
          >
            {renderTierOrnament(true)}

            {/* Compact Top Strip: Level Crest + Affinity Medallion */}
            <div className="relative z-10 flex items-center justify-between gap-0.5">
              {isUnitCard(card) && <LevelCrest level={card.level} compact />}
              {elLabel && (
                <span
                  className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border shadow-sm"
                  style={{
                    borderColor: affinityColor,
                    backgroundColor: `${affinityColor}30`,
                    color: affinityColor,
                  }}
                >
                  <ElementIcon element={elLabel} className="h-2.5 w-2.5" />
                </span>
              )}
            </div>

            {/* Framed Miniature Art Window (CardArtImage with procedural fallback) */}
            <div
              className="relative mt-[2px] flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[3px] border"
              style={{
                borderColor: `${frame.innerAccent}90`,
                background: `radial-gradient(circle at center, ${affinityColor}34 0%, #050812 90%)`,
              }}
            >
              {elLabel && (
                <ElementIcon
                  element={elLabel}
                  className="h-5 w-5 opacity-75"
                  style={{ color: affinityColor }}
                />
              )}
              <CardArtImage imagePath={card.imagePath} alt={card.name} />
              {!isDefense && (
                <div className="yiny-compact-hide pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/92 via-slate-950/50 to-transparent px-0.5 pb-[1px] pt-1.5">
                  <div className="truncate text-[6.5px] font-extrabold leading-none text-slate-100 drop-shadow">
                    {card.name}
                  </div>
                </div>
              )}
            </div>

            {/* Compact Bottom Keyword Strip for Special / Evolved Units */}
            {!isDefense && keywordPill && (
              <div
                className="yiny-compact-hide relative z-10 mt-[1.5px] truncate rounded-[2px] px-1 py-[0.5px] text-center text-[5.5px] font-black uppercase tracking-wider text-slate-100"
                style={{
                  backgroundColor:
                    frame.tier === 'EVOLVED'
                      ? 'rgba(229,192,123,0.22)'
                      : `${frame.innerAccent}2e`,
                  borderTop: `1px solid ${frame.innerAccent}77`,
                }}
              >
                {keywordPill}
              </div>
            )}
          </div>

          {/* High-Contrast Upright Floating Stat Pill (always stays upright & readable across stance shifts) */}
          <div
            className={`pointer-events-none absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border bg-slate-950/95 px-1 py-[1px] font-mono shadow-[0_2px_8px_rgba(0,0,0,0.95)] transition-colors duration-200 ${
              isDefense
                ? 'bottom-[2px] border-cyan-300/70'
                : '-bottom-1 border-amber-400/70'
            }`}
          >
            {isDefense ? (
              <>
                <ShieldIcon className="h-2 w-2 text-cyan-300" />
                <span className={`text-[8px] font-black leading-none ${defColor}`}>
                  {effectiveDef}
                </span>
                <span className={`yiny-compact-hide text-[6px] font-bold leading-none opacity-70 ${atkColor}`}>
                  /{effectiveAtk}
                </span>
              </>
            ) : (
              <>
                <SwordIcon className="h-2 w-2 text-amber-300" />
                <span className={`text-[8px] font-black leading-none ${atkColor}`}>
                  {effectiveAtk}
                </span>
                <span className={`yiny-compact-hide text-[6px] font-bold leading-none opacity-70 ${defColor}`}>
                  /{effectiveDef}
                </span>
              </>
            )}
          </div>

          {hasRelic && (
            <span
              title="Equipped with Relic"
              className="absolute right-0 top-0 z-20 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-yellow-300 bg-amber-950 text-yellow-300 shadow"
            >
              <RelicBadgeIcon className="h-2 w-2" />
            </span>
          )}
          {canActIndicator && (isDefense || !hasAttacked) && (
            <span
              className={`absolute left-0.5 top-0.5 z-20 h-2.5 w-2.5 rounded-full border border-slate-950 ${
                isDefense
                  ? 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.95)]'
                  : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.95)]'
              }`}
            />
          )}
          {renderMatchupBadge()}
          {renderClashBadge()}
          {renderImpactFlash()}
        </button>
      );
    }

    // 5. Face-Up Strategy Card or Field Zone Card (Emerald Spell / Rose-Pink Trap / Teal-Gold Field)
    const isFieldCard = resolvedZoneKind === 'field';
    const subtypeDisplay = isFieldCard
      ? 'Field'
      : card.subtype === 'Relic / Gear'
        ? activeUniverse.formatSubtype(card.category, card.subtype) ?? 'Relic'
        : activeUniverse.formatSubtype(card.category, card.subtype) ??
          activeUniverse.formatCategory(card.category);

    return (
      <button
        type="button"
        data-sfx="custom"
        data-card-interactive="true"
        data-frame-tier={frame.tier}
        onClick={handleButtonClick}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        style={{
          borderColor: frame.outerBorder,
          background: frame.background,
          boxShadow: frame.boxShadow,
        }}
        className={`relative flex h-[92%] w-[92%] cursor-pointer flex-col justify-between overflow-visible rounded-[5px] border-[1.5px] p-[3px] text-left transition active:brightness-115 ${ringClass} ${motionClass}`}
      >
        {renderTierOrnament(true)}

        {/* Compact Top Strip: Subtype Badge + Subtype Icon */}
        <div className="relative z-10 flex items-center justify-between gap-0.5 rounded-[2.5px] bg-slate-950/85 px-1 py-[1px]">
          <span
            className="truncate text-[6px] font-black uppercase tracking-wider"
            style={{ color: frame.outerBorder }}
          >
            {subtypeDisplay}
          </span>
          <span className="shrink-0" style={{ color: frame.innerAccent }}>
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-2.5 w-2.5"
            />
          </span>
        </div>

        {/* Framed Miniature Art Window */}
        <div
          className="relative my-[2px] flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[3px] border"
          style={{
            borderColor: `${frame.innerAccent}88`,
            background: `radial-gradient(circle at center, ${frame.outerBorder}38 0%, #050812 90%)`,
          }}
        >
          <span style={{ color: frame.outerBorder }}>
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-4.5 w-4.5 opacity-80"
            />
          </span>
          <CardArtImage imagePath={card.imagePath} alt={card.name} />
        </div>

        {/* Clean Single-Line Card Title Footer */}
        <div className="yiny-compact-hide relative z-10 flex items-center justify-between gap-0.5 rounded-[2.5px] bg-slate-950/90 px-1 py-[1px]">
          <span className="min-w-0 flex-1 truncate text-[6.5px] font-extrabold leading-tight text-slate-100">
            {card.name}
          </span>
          {card.subtype === 'Relic / Gear' && (
            <RelicBadgeIcon className="h-2.5 w-2.5 shrink-0 text-yellow-300" />
          )}
        </div>

        {renderClashBadge()}
      </button>
    );
  }

  // =========================================================================
  // HAND MODE — Responsive Option 2 Framed Cards (.yiny-hand-card)
  // =========================================================================
  const elLabel = isUnitCard(card)
    ? affinityIndexToElement(card.affinityIndex)
    : null;
  const displayAffinityLabel = isUnitCard(card)
    ? activeUniverse.getAffinityLabel(card.affinityIndex)
    : null;
  const affinityColor = isUnitCard(card)
    ? activeUniverse.getAffinityColor(card.affinityIndex)
    : frame.outerBorder;

  return (
    <button
      type="button"
      data-sfx="custom"
      data-card-interactive="true"
      data-frame-tier={frame.tier}
      onClick={handleButtonClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        borderColor: frame.outerBorder,
        background: frame.background,
        boxShadow: isLifted
          ? `0 8px 20px rgba(0,0,0,0.88), 0 0 14px ${frame.outerBorder}65`
          : frame.boxShadow,
      }}
      className={`yiny-hand-card relative flex shrink-0 flex-col justify-between overflow-hidden rounded-lg border-[1.5px] p-1 text-left transition-all duration-150 ${
        isLifted
          ? '-translate-y-2.5 scale-[1.04] z-30 [@media(max-height:480px)]:-translate-y-1.5 [@media(max-height:480px)]:scale-[1.03]'
          : 'hover:-translate-y-1.5 active:scale-95'
      } ${ringClass}`}
    >
      {renderTierOrnament(false)}

      {/* Top Row: Level Diamond Crest (or Category) + Affinity Medallion (or Subtype Icon) */}
      <div className="relative z-10 flex items-center justify-between gap-0.5">
        {isUnitCard(card) ? (
          <LevelCrest level={card.level} compact />
        ) : (
          <span
            className="truncate rounded bg-slate-950/85 px-1 py-0.5 text-[6.5px] font-black uppercase tracking-wider"
            style={{ color: frame.outerBorder }}
          >
            {activeUniverse.formatCategory(card.category)}
          </span>
        )}

        {elLabel ? (
          <span
            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border shadow-sm"
            style={{
              borderColor: affinityColor,
              backgroundColor: `${affinityColor}2e`,
              color: affinityColor,
            }}
            title={displayAffinityLabel ?? elLabel}
          >
            <ElementIcon element={elLabel} className="h-2.5 w-2.5" />
          </span>
        ) : (
          <span
            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border bg-slate-950/85"
            style={{ borderColor: `${frame.outerBorder}88`, color: frame.innerAccent }}
          >
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-2 w-2"
            />
          </span>
        )}
      </div>

      {/* Framed Art Window with Title Overlay */}
      <div
        className="relative my-0.5 flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[4px] border"
        style={{
          borderColor: `${frame.innerAccent}80`,
          background: `radial-gradient(circle at center, ${affinityColor}30 0%, #050812 92%)`,
        }}
      >
        {elLabel ? (
          <ElementIcon
            element={elLabel}
            className="h-5 w-5 opacity-65"
            style={{ color: affinityColor }}
          />
        ) : (
          <span style={{ color: frame.outerBorder }}>
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-5 w-5 opacity-70"
            />
          </span>
        )}
        <CardArtImage imagePath={card.imagePath} alt={card.name} />
        <div className="yiny-compact-hide pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/60 to-transparent px-1 pb-0.5 pt-1.5">
          <div className="line-clamp-2 text-[7.5px] font-extrabold leading-[1.06] text-slate-50 drop-shadow">
            {card.name}
          </div>
          {keywordPill && (
            <div
              className="mt-0.5 inline-block max-w-full truncate rounded-sm border bg-slate-950/90 px-1 text-[5.5px] font-extrabold uppercase tracking-wider text-amber-100"
              style={{ borderColor: `${frame.innerAccent}77` }}
            >
              {keywordPill}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Stat Strip */}
      {isUnitCard(card) ? (
        <div className="relative z-10 flex items-center justify-between rounded-md border border-white/15 bg-slate-950/90 px-1 py-0.5 font-mono text-[7.5px] font-black leading-none">
          <span className="inline-flex items-center gap-0.5 text-white">
            <SwordIcon className="h-2 w-2 text-amber-300" />
            {card.atk}
          </span>
          <span className="yiny-compact-hide text-slate-500">/</span>
          <span className="yiny-compact-hide text-sky-200">{card.def}</span>
        </div>
      ) : (
        <div className="relative z-10 flex items-center justify-between rounded-md border border-white/10 bg-slate-950/85 px-1 py-0.5 text-[6.5px] font-bold leading-none text-slate-200">
          <span className="truncate">
            {activeUniverse.formatSubtype(card.category, card.subtype) ??
              card.subtype}
          </span>
        </div>
      )}
    </button>
  );
}

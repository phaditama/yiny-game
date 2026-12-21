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

/**
 * Blueprint v4 CardTile — Official 59×86 mm (aspect-[59/86]) scale:
 * - Center square slots (146×146): Upright face-up/Set cards render exact 100×146 px (23px flank clearance);
 *   Defense & Concealed units render exact 146×100 px (23px T/B clearance, ZERO scale(0.71) shrink!).
 * - Outer Field slot (100×146): fills exact 100×146 px.
 */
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

  const elevatedZClass =
    flipMode || isSelected || isHitShaking || lungeDirection ? 'z-30' : 'z-10';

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
            className="pointer-events-none absolute inset-[2px] z-[5] rounded-[4px] border"
            style={{ borderColor: `${frame.innerAccent}88` }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-[2px] top-[2px] z-[6] h-2 w-2 border-l-2 border-t-2"
            style={{ borderColor: frame.innerAccent }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-[2px] top-[2px] z-[6] h-2 w-2 border-r-2 border-t-2"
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
            className="pointer-events-none absolute inset-[2px] z-[5] rounded-[4px] border"
            style={{
              borderColor: '#e5c07b',
              boxShadow: 'inset 0 0 0 1px rgba(226,232,240,0.45)',
            }}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute right-0.5 top-0.5 z-20 flex items-center justify-center rounded-sm border border-amber-200/80 bg-slate-950/90 font-black leading-none text-amber-200 shadow ${
              compactField ? 'h-3 w-3 text-[7px]' : 'h-3.5 w-3.5 text-[8px]'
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
          className="pointer-events-none absolute inset-[2px] z-[5] rounded-[4px] border"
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
            cls: 'border-amber-300 bg-gradient-to-r from-rose-700 via-orange-600 to-amber-600 text-white shadow-[0_0_14px_rgba(249,115,22,0.8)]',
          }
        : matchupBadge === 'FORTIFY'
          ? {
              label: 'FORTIFY +500 DEF',
              cls: 'border-cyan-200 bg-gradient-to-r from-cyan-800 to-slate-800 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.75)]',
            }
          : {
              label: 'OPEN FLANK',
              cls: 'border-amber-300 bg-gradient-to-r from-amber-700 to-yellow-700 text-amber-50 shadow-[0_0_12px_rgba(245,158,11,0.7)]',
            };
    return (
      <span
        className={`pointer-events-none absolute -top-2.5 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[6.5px] font-black uppercase tracking-wider ${cfg.cls}`}
      >
        {cfg.label}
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
  // FIELD MODE — Exact 59×86 mm (100×146 / 146×100 px) cards inside hybrid 5×2 slots
  // =========================================================================
  if (variant === 'field') {
    // 1. Face-Down Concealed Unit (Full 146×100 px horizontal obsidian card back, 0 <img>)
    if (resolvedZoneKind === 'unit' && !faceUp) {
      return (
        <button
          type="button"
          data-sfx="custom"
          data-card-interactive="true"
          data-card-concealed="true"
          onClick={handleButtonClick}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          style={{
            borderColor: `${cardBackTint}b8`,
            background: `linear-gradient(145deg, ${baseMatTint}, #0a0d17 62%, #04060c)`,
          }}
          className={`group relative flex h-[100px] w-[146px] shrink-0 cursor-pointer items-center justify-center overflow-visible rounded-[6px] border-[1.5px] shadow-[0_4px_12px_rgba(0,0,0,0.82)] transition active:brightness-115 ${elevatedZClass} ${ringClass} ${motionClass} ${flipMode === 'FORCE_CONCEAL' ? 'card-force-conceal' : ''}`}
        >
          <div
            className="pointer-events-none absolute inset-[4px] rounded-[4px] border opacity-35"
            style={{ borderColor: cardBackTint }}
          />
          <CompassSigil
            className="h-8 w-8 rotate-90 opacity-90"
            style={{
              color: cardBackTint,
              filter: `drop-shadow(0 0 6px ${cardBackTint}66)`,
            }}
          />
          <span className="sr-only">Concealed Unit</span>
          {canActIndicator && (
            <span className="absolute -left-1 -top-1 z-20 h-3 w-3 rounded-full border border-slate-950 bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.95)]" />
          )}
          {renderClashBadge()}
          {renderImpactFlash()}
        </button>
      );
    }

    // 2. Face-Down Set Strategy / Trap (Full 100×146 px upright obsidian card back, 0 <img>)
    if (resolvedZoneKind === 'strategy' && !faceUp) {
      return (
        <button
          type="button"
          data-sfx="custom"
          data-card-interactive="true"
          data-card-set-strategy="true"
          onClick={handleButtonClick}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          style={{
            borderColor: `${cardBackTint}b8`,
            background: `linear-gradient(160deg, ${baseMatTint}, #0b0915 62%, #05040a)`,
          }}
          className={`group relative flex h-[146px] w-[100px] shrink-0 cursor-pointer flex-col items-center justify-center overflow-visible rounded-[6px] border-[1.5px] shadow-[0_4px_12px_rgba(0,0,0,0.8)] transition active:brightness-115 ${elevatedZClass} ${ringClass} ${motionClass}`}
        >
          <div
            className="pointer-events-none absolute inset-[4px] rounded-[4px] border opacity-35"
            style={{ borderColor: cardBackTint }}
          />
          <CompassSigil
            className="h-8 w-8 opacity-85"
            style={{
              color: cardBackTint,
              filter: `drop-shadow(0 0 6px ${cardBackTint}55)`,
            }}
          />
          <span className="sr-only">Set Trap Card</span>
          {isSameTurnLockedTrap && (
            <span
              title="Cannot activate on the turn it was Set"
              className="absolute -right-1 -top-1 rounded-full border border-slate-600 bg-slate-950 px-1 text-[8px] text-amber-200 shadow"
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

    // 3 & 4. Unified Field Unit — Full 100×146 px ATTACK (0°) & Full 146×100 px DEFENSE (-90°, ZERO shrink!)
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
          className={`relative flex h-full w-full cursor-pointer items-center justify-center overflow-visible rounded-md transition active:brightness-115 ${elevatedZClass} ${
            !isDefense && hasAttacked ? 'opacity-75 saturate-75' : ''
          } ${motionClass}`}
        >
          {/* Exact 100×146 px Option 2 Framed Card (rotates 0deg <-> -90deg at scale(1), zero shrink) */}
          <div
            data-unit-card-body="true"
            style={{
              borderColor: frame.outerBorder,
              background: frame.background,
              boxShadow: frame.boxShadow,
              transform: isDefense
                ? 'rotate(-90deg) scale(1)'
                : 'rotate(0deg) scale(1)',
            }}
            className={`relative flex h-[146px] w-[100px] shrink-0 flex-col justify-between overflow-hidden rounded-[6px] border-[1.5px] px-[4px] pb-[10px] pt-[4px] text-left transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${ringClass} ${flipAnimClass}`}
          >
            {renderTierOrnament(true)}

            {/* Top Strip: Level Crest + Affinity Medallion */}
            <div className="relative z-10 flex shrink-0 items-center justify-between gap-0.5">
              {isUnitCard(card) && <LevelCrest level={card.level} compact />}
              {elLabel && (
                <span
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border shadow-sm"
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

            {/* Framed 16:11 Art Window (exact proportion matching 590×860 template) */}
            <div
              className="relative mt-[3px] flex aspect-[16/11] w-full shrink-0 items-center justify-center overflow-hidden rounded-[3.5px] border"
              style={{
                borderColor: `${frame.innerAccent}90`,
                background: `radial-gradient(circle at center, ${affinityColor}34 0%, #050812 90%)`,
              }}
            >
              {elLabel && (
                <ElementIcon
                  element={elLabel}
                  className="h-6 w-6 opacity-75"
                  style={{ color: affinityColor }}
                />
              )}
              <CardArtImage imagePath={card.imagePath} alt={card.name} />
            </div>

            {/* Lower Card Plate: Name + Optional Keyword Strip */}
            <div className="relative z-10 mt-[3px] flex min-h-0 flex-1 flex-col justify-between rounded-[3px] border border-white/10 bg-slate-950/88 px-1 py-[2px]">
              <div className="line-clamp-2 text-[7.5px] font-extrabold leading-[1.1] text-slate-100">
                {card.name}
              </div>
              {keywordPill && (
                <div
                  className="mt-[2px] truncate rounded-[2px] px-1 py-[0.5px] text-center text-[6px] font-black uppercase tracking-wider text-amber-100"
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
          </div>

          {/* High-Contrast Upright Floating Stat Pill (stays upright & readable across stance shifts) */}
          <div
            className={`pointer-events-none absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border bg-slate-950/95 px-1.5 py-[1.5px] font-mono shadow-[0_2px_10px_rgba(0,0,0,0.95)] transition-all duration-200 ${
              isDefense
                ? 'bottom-[15px] border-cyan-300/75'
                : '-bottom-1 border-amber-400/75'
            }`}
          >
            {isDefense ? (
              <>
                <ShieldIcon className="h-2.5 w-2.5 text-cyan-300" />
                <span className={`text-[9px] font-black leading-none ${defColor}`}>
                  {effectiveDef}
                </span>
                <span className={`text-[7px] font-bold leading-none opacity-75 ${atkColor}`}>
                  /{effectiveAtk}
                </span>
              </>
            ) : (
              <>
                <SwordIcon className="h-2.5 w-2.5 text-amber-300" />
                <span className={`text-[9px] font-black leading-none ${atkColor}`}>
                  {effectiveAtk}
                </span>
                <span className={`text-[7px] font-bold leading-none opacity-75 ${defColor}`}>
                  /{effectiveDef}
                </span>
              </>
            )}
          </div>

          {hasRelic && (
            <span
              title="Equipped with Relic"
              className="absolute right-1 top-1 z-20 flex h-4 w-4 items-center justify-center rounded-full border border-yellow-300 bg-amber-950 text-yellow-300 shadow"
            >
              <RelicBadgeIcon className="h-2.5 w-2.5" />
            </span>
          )}
          {canActIndicator && (isDefense || !hasAttacked) && (
            <span
              className={`absolute left-1 top-1 z-20 h-3 w-3 rounded-full border border-slate-950 ${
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

    // 5. Face-Up Strategy Card (100×146 inside 146×146 square) or Field Zone Card (100×146 outer slot)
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
        className={`relative flex shrink-0 cursor-pointer flex-col justify-between overflow-visible rounded-[6px] border-[1.5px] p-[4px] text-left transition active:brightness-115 ${
          isFieldCard ? 'h-full w-full' : 'h-[146px] w-[100px]'
        } ${elevatedZClass} ${ringClass} ${motionClass}`}
      >
        {renderTierOrnament(true)}

        {/* Top Strip: Subtype Badge + Subtype Icon */}
        <div className="relative z-10 flex shrink-0 items-center justify-between gap-0.5 rounded-[3px] bg-slate-950/85 px-1 py-[1.5px]">
          <span
            className="truncate text-[6.5px] font-black uppercase tracking-wider"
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

        {/* Framed 16:11 Art Window */}
        <div
          className="relative my-[3px] flex aspect-[16/11] w-full shrink-0 items-center justify-center overflow-hidden rounded-[3.5px] border"
          style={{
            borderColor: `${frame.innerAccent}88`,
            background: `radial-gradient(circle at center, ${frame.outerBorder}38 0%, #050812 90%)`,
          }}
        >
          <span style={{ color: frame.outerBorder }}>
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-5 w-5 opacity-80"
            />
          </span>
          <CardArtImage imagePath={card.imagePath} alt={card.name} />
        </div>

        {/* Lower Plate: Card Title + Relic Badge */}
        <div className="relative z-10 flex min-h-0 flex-1 items-center justify-between gap-0.5 rounded-[3px] border border-white/10 bg-slate-950/90 px-1 py-[2px]">
          <span className="line-clamp-2 min-w-0 flex-1 text-[7.5px] font-extrabold leading-[1.1] text-slate-100">
            {card.name}
          </span>
          {card.subtype === 'Relic / Gear' && (
            <RelicBadgeIcon className="h-3 w-3 shrink-0 text-yellow-300" />
          )}
        </div>

        {renderClashBadge()}
      </button>
    );
  }

  // =========================================================================
  // HAND MODE — Blueprint v4 Exact 100×146 px (59×86 mm) Floating Hand Card
  // Resting 50% / Hover-Focus-Selected 90% slide is driven by `.yiny-float-hand-bottom`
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
          ? `0 10px 24px rgba(0,0,0,0.92), 0 0 16px ${frame.outerBorder}75`
          : frame.boxShadow,
      }}
      className={`relative flex h-[146px] w-[100px] shrink-0 cursor-pointer flex-col justify-between overflow-hidden rounded-[6px] border-[1.5px] p-[4px] text-left transition-shadow duration-150 ${ringClass}`}
    >
      {renderTierOrnament(true)}

      {/* Top Row: Level Crest (or Category) + Affinity Medallion (or Subtype Icon) */}
      <div className="relative z-10 flex shrink-0 items-center justify-between gap-0.5">
        {isUnitCard(card) ? (
          <LevelCrest level={card.level} compact />
        ) : (
          <span
            className="truncate rounded bg-slate-950/85 px-1 py-[1px] text-[6.5px] font-black uppercase tracking-wider"
            style={{ color: frame.outerBorder }}
          >
            {activeUniverse.formatCategory(card.category)}
          </span>
        )}

        {elLabel ? (
          <span
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border shadow-sm"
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
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border bg-slate-950/85"
            style={{ borderColor: `${frame.outerBorder}88`, color: frame.innerAccent }}
          >
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-2.5 w-2.5"
            />
          </span>
        )}
      </div>

      {/* Exact 16:11 Framed Art Window */}
      <div
        className="relative my-[3px] flex aspect-[16/11] w-full shrink-0 items-center justify-center overflow-hidden rounded-[3.5px] border"
        style={{
          borderColor: `${frame.innerAccent}85`,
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
      </div>

      {/* Lower Card Plate: Title + Keyword + Bottom Stat Strip */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-between gap-[2px]">
        <div className="line-clamp-2 text-[7.5px] font-extrabold leading-[1.08] text-slate-100">
          {card.name}
        </div>
        {isUnitCard(card) ? (
          <div className="flex items-center justify-between rounded border border-white/15 bg-slate-950/92 px-1 py-[1.5px] font-mono text-[8px] font-black leading-none">
            <span className="inline-flex items-center gap-0.5 text-white">
              <SwordIcon className="h-2 w-2 text-amber-300" />
              {card.atk}
            </span>
            <span className="text-sky-200">{card.def}</span>
          </div>
        ) : (
          <div className="truncate rounded border border-white/15 bg-slate-950/90 px-1 py-[1.5px] text-[7px] font-bold leading-none text-slate-200">
            {activeUniverse.formatSubtype(card.category, card.subtype) ??
              card.subtype}
          </div>
        )}
      </div>
    </button>
  );
}

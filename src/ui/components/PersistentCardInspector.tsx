import {
  affinityIndexToElement,
  isUnimplementedCustomEffect,
  isUnitCard,
  requireCardById,
} from '../../data';
import {
  getEffectiveStats,
  type GameState,
  type PlayerId,
} from '../../engine';
import { useUniverse } from '../context/UniverseContext';
import { resolveOption2CardFrame } from '../styles';
import type { InspectedLocation } from '../types';
import type { InspectorAction } from './CardInspectorDrawer';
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

interface PersistentCardInspectorProps {
  state: GameState;
  viewingPlayer: PlayerId;
  hovered: InspectedLocation | null;
  locked: InspectedLocation | null;
  actions?: InspectorAction[];
  compact?: boolean;
  onOpenFullDrawer: () => void;
  onClearLock: () => void;
}

function isSameLocation(
  a: InspectedLocation | null,
  b: InspectedLocation | null,
): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'DIVINE_INTERVENTION' && b.kind === 'DIVINE_INTERVENTION') {
    return true;
  }
  if (a.kind === 'HAND' && b.kind === 'HAND') {
    return (
      a.playerId === b.playerId &&
      a.instance.instanceId === b.instance.instanceId
    );
  }
  if (a.kind === 'DEPLOYMENT' && b.kind === 'DEPLOYMENT') {
    return a.playerId === b.playerId && a.slot === b.slot;
  }
  if (a.kind === 'STRATEGY' && b.kind === 'STRATEGY') {
    return a.playerId === b.playerId && a.slot === b.slot;
  }
  if (
    (a.kind === 'FALLEN' && b.kind === 'FALLEN') ||
    (a.kind === 'EVOLUTION' && b.kind === 'EVOLUTION') ||
    (a.kind === 'VOID' && b.kind === 'VOID')
  ) {
    return (
      a.playerId === b.playerId &&
      a.instance.instanceId === b.instance.instanceId
    );
  }
  return false;
}

export function PersistentCardInspector({
  state,
  viewingPlayer,
  hovered,
  locked,
  actions = [],
  compact = false,
  onOpenFullDrawer,
  onClearLock,
}: PersistentCardInspectorProps) {
  const { activeUniverse } = useUniverse();
  const active = hovered ?? locked;
  const isHoverPreview = Boolean(hovered && !isSameLocation(hovered, locked));

  // Idle Neutral Nexus placeholder when nothing is hovered or locked
  if (!active) {
    const affinities = activeUniverse.glossary.affinities;
    return (
      <aside
        data-persistent-inspector="true"
        aria-label="Card Inspector"
        className="flex h-full w-full flex-col justify-between border-l border-amber-500/20 bg-gradient-to-b from-[#0b1020]/96 via-[#080c17]/98 to-[#050810] p-2.5"
      >
        <div className="flex items-center justify-between gap-1.5 border-b border-slate-800/80 pb-1.5">
          <span className="text-[9.5px] font-black uppercase tracking-[0.16em] text-amber-300/90">
            Card Inspector
          </span>
          <span className="rounded-full border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[7.5px] font-bold uppercase tracking-wider text-slate-400">
            Nexus Ready
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-2 text-center">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-2xl border bg-slate-950/80 shadow-inner"
            style={{
              borderColor: `${activeUniverse.theme.borderAccent}66`,
              boxShadow: `0 0 24px ${activeUniverse.theme.borderAccent}20`,
            }}
          >
            <CompassSigil
              className="h-7 w-7 opacity-80"
              style={{ color: activeUniverse.theme.cardBackCrestTint }}
            />
          </div>
          <p className="mt-2.5 text-[11px] font-extrabold text-slate-200">
            {activeUniverse.manifest.title}
          </p>
          <p className="mt-1 text-[9.5px] leading-snug text-slate-400">
            Hover any face-up card for a live preview, or tap/click to lock it here.
          </p>

          {!compact && (
            <div className="mt-3 w-full rounded-xl border border-slate-800/90 bg-slate-950/75 p-2 text-left">
              <div className="text-[8px] font-black uppercase tracking-[0.14em] text-slate-400">
                Option 2 Frame Legend
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-1 text-[8.5px] font-bold">
                {([0, 1, 2, 3] as const).map((idx) => {
                  const color = activeUniverse.getAffinityColor(idx);
                  const el = affinityIndexToElement(idx);
                  return (
                    <div
                      key={idx}
                      className="flex items-center gap-1 rounded border px-1.5 py-0.5"
                      style={{
                        borderColor: `${color}80`,
                        backgroundColor: `${color}16`,
                        color,
                      }}
                    >
                      <ElementIcon element={el} className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{affinities[idx]?.label}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1 text-[8px] font-extrabold">
                <span className="rounded border border-emerald-400/70 bg-emerald-950/60 px-1.5 py-0.5 text-emerald-200">
                  Spell
                </span>
                <span className="rounded border border-pink-400/75 bg-pink-950/60 px-1.5 py-0.5 text-pink-200">
                  Trap
                </span>
                <span className="rounded border border-teal-400/75 bg-teal-950/60 px-1.5 py-0.5 text-amber-200">
                  Field
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-slate-800/80 pt-1.5 text-center text-[8px] font-bold uppercase tracking-wider text-slate-500">
          Neutral Nexus Mat • 5×2 Equal Zones
        </div>
      </aside>
    );
  }

  let cardId: string | null = null;
  let hiddenFromViewer = false;
  let stats = null;
  let zoneCaption = '';
  let unitStanceTag: string | null = null;
  let equippedRelicCount = 0;
  let tetheredUnitName: string | null = null;
  let setTurnNote: string | null = null;

  if (active.kind === 'HAND') {
    cardId = active.instance.cardId;
    zoneCaption = 'In Hand';
  } else if (active.kind === 'FALLEN') {
    cardId = active.instance.cardId;
    zoneCaption = 'Discard Zone';
  } else if (active.kind === 'EVOLUTION') {
    cardId = active.instance.cardId;
    zoneCaption = 'Evolution Zone';
  } else if (active.kind === 'VOID') {
    cardId = active.instance.cardId;
    zoneCaption = 'Void Zone';
  } else if (active.kind === 'DIVINE_INTERVENTION') {
    if (state.divineIntervention) {
      cardId = state.divineIntervention.instance.cardId;
      zoneCaption = 'Field Zone';
    }
  } else if (active.kind === 'DEPLOYMENT') {
    const u = state.players[active.playerId].deploymentZones[active.slot];
    if (u) {
      cardId = u.instance.cardId;
      hiddenFromViewer = !u.faceUp && active.playerId !== viewingPlayer;
      stats = getEffectiveStats(state, active.playerId, active.slot);
      zoneCaption = `Unit Zone ${active.slot + 1}`;
      unitStanceTag = !u.faceUp
        ? 'Concealed'
        : u.stance === 'ATTACK'
          ? 'ATK Stance'
          : 'DEF Stance';
      equippedRelicCount = stats?.equippedRelicIds.length ?? 0;
    }
  } else if (active.kind === 'STRATEGY') {
    const st = state.players[active.playerId].strategyZones[active.slot];
    if (st) {
      cardId = st.instance.cardId;
      hiddenFromViewer = !st.faceUp && active.playerId !== viewingPlayer;
      zoneCaption = `Strategy Zone ${active.slot + 1}`;
      if (!st.faceUp) {
        setTurnNote =
          st.setTurn >= state.turnNumber
            ? 'Locked until next turn'
            : 'Live & Ready';
      }
      if (st.equippedToInstanceId) {
        for (const p of state.players) {
          for (const u of p.deploymentZones) {
            if (u && u.instance.instanceId === st.equippedToInstanceId) {
              tetheredUnitName = requireCardById(u.instance.cardId).name;
            }
          }
        }
      }
    }
  }

  if (!cardId) {
    return null;
  }

  const { theme: uniTheme } = activeUniverse;

  const hasDockedActions = !isHoverPreview && actions.length > 0;

  const renderDockedActions = () => {
    if (!hasDockedActions) return null;
    const allDisabledWithReason = actions.every(
      (a) => a.disabled && a.disabledReason,
    );
    return (
      <div
        data-floating-actions="true"
        className={`relative z-10 shrink-0 rounded-lg border border-amber-400/35 bg-[#060a14]/95 ${
          compact ? 'mt-1 p-1' : 'mt-1.5 p-1.5'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1">
          {actions.map((act) => {
            const pillStyle =
              act.variant === 'primary'
                ? 'border-cyan-300 bg-gradient-to-r from-cyan-600 to-sky-600 text-white shadow-[0_3px_12px_rgba(6,182,212,0.4)] hover:from-cyan-500 hover:to-sky-500'
                : act.variant === 'gold'
                  ? 'border-amber-300 bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-[0_3px_12px_rgba(245,158,11,0.4)] hover:from-amber-500 hover:to-orange-500'
                  : act.variant === 'danger'
                    ? 'border-rose-300 bg-gradient-to-r from-rose-600 to-red-600 text-white shadow-[0_3px_12px_rgba(244,63,94,0.45)] hover:from-rose-500 hover:to-red-500'
                    : 'border-slate-400/75 bg-gradient-to-r from-slate-800 to-slate-700 text-slate-100 shadow-[0_3px_10px_rgba(0,0,0,0.75)] hover:from-slate-700 hover:to-slate-600';
            return (
              <button
                key={act.id}
                type="button"
                disabled={act.disabled}
                title={act.disabledReason ?? act.sublabel}
                onClick={act.onTrigger}
                className={`flex min-h-[34px] flex-1 basis-[44%] items-center justify-center whitespace-nowrap rounded-lg border-2 px-2 py-1 font-black uppercase tracking-wider transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${
                  compact ? 'text-[9px]' : 'min-h-[36px] text-[10px]'
                } ${pillStyle}`}
              >
                {act.pillLabel}
              </button>
            );
          })}
        </div>
        {allDisabledWithReason && (
          <p className="mt-1 text-center text-[8px] font-bold leading-tight text-amber-200/90">
            {actions[0].disabledReason}
          </p>
        )}
      </div>
    );
  };

  // Hidden enemy card preview (strictly 0 <img> tags, zero leaked card info)
  if (hiddenFromViewer) {
    const backTint = uniTheme.cardBackCrestTint;
    return (
      <aside
        data-persistent-inspector="true"
        aria-label="Inspect hidden card"
        className={`flex h-full w-full flex-col border-l border-amber-500/20 bg-gradient-to-b from-[#0b1020]/96 via-[#080c17]/98 to-[#050810] ${
          compact ? 'p-1.5' : 'p-2.5'
        }`}
      >
        <div className="mb-1.5 flex items-center justify-between gap-1">
          <span className="truncate text-[8.5px] font-black uppercase tracking-wider text-slate-400">
            {zoneCaption}
          </span>
          <div className="flex items-center gap-1">
            <span className="rounded-full border border-slate-700 bg-slate-900 px-1.5 py-0 text-[7.5px] font-bold uppercase text-slate-400">
              {isHoverPreview ? 'Hover' : 'Locked'}
            </span>
            {locked && !isHoverPreview && (
              <button
                type="button"
                onClick={onClearLock}
                aria-label="Clear selection"
                className="rounded border border-slate-700 bg-slate-900 px-1 text-[9px] font-bold text-slate-400 hover:text-white"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <div
          style={{
            borderColor: `${backTint}b0`,
            background: `linear-gradient(160deg, ${uniTheme.baseMatTint}f5, #090d1a 62%, #04060d 100%)`,
            boxShadow: `0 10px 26px rgba(0,0,0,0.85), 0 0 16px ${backTint}22`,
          }}
          className="flex min-h-0 flex-1 flex-col rounded-xl border-2 p-2.5"
        >
          <h3 className="text-xs font-extrabold text-slate-100">
            {active.kind === 'DEPLOYMENT'
              ? 'Concealed Enemy Unit'
              : 'Set Enemy Strategy'}
          </h3>

          <div
            className={`mt-2 flex items-center justify-center rounded-lg border bg-slate-950/85 ${
              compact ? 'h-16' : 'aspect-[16/11]'
            }`}
            style={{ borderColor: `${backTint}44` }}
          >
            <CompassSigil
              className={`h-10 w-10 opacity-85 ${
                active.kind === 'DEPLOYMENT' ? 'rotate-90' : ''
              }`}
              style={{ color: backTint }}
            />
          </div>

          <p className="mt-2 min-h-0 flex-1 overflow-y-auto text-[10px] leading-snug text-slate-300">
            {active.kind === 'DEPLOYMENT'
              ? 'Face-down Defense Stance. Flips face-up during Combat Step 3 before Damage Calculation.'
              : 'Face-down Strategy Card. May activate in a LIFO Trap Clash window when its trigger condition is met.'}
          </p>

          <div className="mt-2 flex items-center justify-end">
            <button
              type="button"
              onClick={onOpenFullDrawer}
              className="rounded-md border border-amber-400/55 bg-amber-950/60 px-2 py-0.5 text-[9px] font-extrabold text-amber-200 hover:bg-amber-900/70"
            >
              Details ↗
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // Face-up / Owner's Full Option 2 Framed Card Preview
  const card = activeUniverse.requireCardById(cardId);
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
  const displayAffinity = isUnitCard(card)
    ? activeUniverse.getAffinityLabel(card.affinityIndex)
    : null;
  const displayTag = isUnitCard(card)
    ? activeUniverse.getTagLabel(card.tagIndex)
    : null;
  const displayCategory = activeUniverse.formatCategory(card.category);
  const displaySubtype = activeUniverse.formatSubtype(card.category, card.subtype);
  const displayText = activeUniverse.formatCardText(card);

  const baseAtk = isUnitCard(card) ? card.atk : null;
  const baseDef = isUnitCard(card) ? card.def : null;
  const effAtk = stats?.atk ?? baseAtk;
  const effDef = stats?.def ?? baseDef;

  const atkColor =
    effAtk !== null && baseAtk !== null
      ? effAtk > baseAtk
        ? 'text-emerald-300'
        : effAtk < baseAtk
          ? 'text-rose-400'
          : 'text-white'
      : 'text-white';
  const defColor =
    effDef !== null && baseDef !== null
      ? effDef > baseDef
        ? 'text-cyan-300'
        : effDef < baseDef
          ? 'text-rose-400'
          : 'text-slate-100'
      : 'text-slate-100';

  const isEvolved = frame.tier === 'EVOLVED';
  const isSpecial = frame.tier === 'SPECIAL';
  const isField = frame.tier === 'FIELD';

  return (
    <aside
      data-persistent-inspector="true"
      data-inspector-tier={frame.tier}
      aria-label={`Inspect ${card.name}`}
      className={`flex h-full w-full flex-col overflow-hidden border-l border-amber-500/20 bg-gradient-to-b from-[#0b1020]/96 via-[#080c17]/98 to-[#050810] ${
        compact ? 'p-1.5' : 'p-2.5'
      }`}
    >
      {/* Top Status Strip */}
      <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
        <span className="truncate text-[8.5px] font-black uppercase tracking-wider text-slate-400">
          {zoneCaption}
        </span>
        <div className="flex items-center gap-1">
          <span
            className={`rounded-full border px-1.5 py-0 text-[7.5px] font-bold uppercase ${
              isHoverPreview
                ? 'border-cyan-400/50 bg-cyan-950/60 text-cyan-200'
                : 'border-amber-400/50 bg-amber-950/60 text-amber-200'
            }`}
          >
            {isHoverPreview ? 'Hover' : 'Locked'}
          </span>
          {locked && !isHoverPreview && (
            <button
              type="button"
              onClick={onClearLock}
              aria-label="Clear locked card"
              className="rounded border border-slate-700 bg-slate-900 px-1 text-[9px] font-bold text-slate-400 hover:text-white"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Option 2 Framed Card Shell */}
      <div
        style={{
          borderColor: frame.outerBorder,
          background: frame.background,
          boxShadow: frame.boxShadow,
        }}
        className={`relative flex min-h-0 flex-1 flex-col rounded-xl border-2 ${
          compact ? 'p-1.5' : 'p-2'
        }`}
      >
        {/* Ornamental Tier Inner Rim */}
        {(isSpecial || isEvolved || isField) && (
          <div
            aria-hidden="true"
            style={{
              borderColor: isEvolved
                ? 'rgba(229, 192, 123, 0.72)'
                : isField
                  ? 'rgba(229, 192, 123, 0.65)'
                  : `${frame.innerAccent}77`,
            }}
            className="pointer-events-none absolute inset-[3px] rounded-[9px] border"
          />
        )}

        {/* Header: Card Name + Evolved Crown + Affinity / Subtype Icon */}
        <div
          className="relative z-10 flex shrink-0 items-center justify-between gap-1 rounded-lg border bg-slate-950/90 px-2 py-1"
          style={{ borderColor: `${frame.outerBorder}66` }}
        >
          <span
            className={`min-w-0 flex-1 truncate font-extrabold text-slate-50 ${
              compact ? 'text-[10px]' : 'text-[11.5px]'
            }`}
          >
            {card.name}
          </span>

          {isEvolved && (
            <span
              title="Evolved Unit"
              className="shrink-0 rounded border border-amber-200/75 bg-gradient-to-r from-slate-200/20 to-amber-300/25 px-1 py-0 text-[7px] font-black uppercase tracking-wider text-amber-100"
            >
              ♛ EVO
            </span>
          )}

          {elLabel ? (
            <span
              className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border"
              style={{
                borderColor: affinityColor,
                backgroundColor: `${affinityColor}28`,
                color: affinityColor,
              }}
              title={displayAffinity ?? elLabel}
            >
              <ElementIcon element={elLabel} className="h-2.5 w-2.5" />
            </span>
          ) : (
            <span
              className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border bg-slate-900"
              style={{
                borderColor: `${frame.outerBorder}88`,
                color: frame.outerBorder,
              }}
            >
              <SubtypeIcon
                category={card.category}
                subtype={card.subtype}
                className="h-2.5 w-2.5"
              />
            </span>
          )}
        </div>

        {/* Meta Badges */}
        <div className="relative z-10 mt-1 flex shrink-0 flex-wrap items-center justify-between gap-1 px-0.5 text-[8px]">
          <div className="flex flex-wrap items-center gap-1">
            {isUnitCard(card) ? (
              <>
                <LevelCrest level={card.level} compact />
                {displayAffinity && (
                  <span
                    className="rounded border px-1 py-0 font-bold"
                    style={{
                      borderColor: `${affinityColor}78`,
                      backgroundColor: `${affinityColor}1c`,
                      color: affinityColor,
                    }}
                  >
                    {displayAffinity}
                  </span>
                )}
                {displayTag && !compact && (
                  <span className="rounded border border-white/15 bg-slate-950/85 px-1 py-0 font-semibold text-slate-200">
                    {displayTag}
                  </span>
                )}
              </>
            ) : (
              <span
                className="rounded border bg-slate-950/85 px-1.5 py-0 font-extrabold uppercase tracking-wider"
                style={{
                  borderColor: `${frame.outerBorder}80`,
                  color: frame.outerBorder,
                }}
              >
                {displayCategory}
              </span>
            )}
          </div>

          {displaySubtype && displaySubtype !== displayCategory && (
            <span
              className="truncate rounded border bg-slate-950/90 px-1 py-0 text-[7.5px] font-extrabold uppercase tracking-wider"
              style={{
                borderColor: `${frame.innerAccent}85`,
                color: isSpecial || isEvolved ? '#fde68a' : frame.innerAccent,
              }}
            >
              {displaySubtype}
            </span>
          )}
        </div>

          {/* Framed 16:11 Card Art Window (compact caps height when actions are docked so rules stay scrollable) */}
        <div
          className={`relative z-10 mt-1 w-full shrink-0 overflow-hidden rounded-lg border bg-slate-950 shadow-inner ${
            compact
              ? hasDockedActions
                ? 'h-[78px]'
                : 'aspect-[16/9]'
              : 'aspect-[16/11]'
          }`}
          style={{ borderColor: `${frame.outerBorder}88` }}
        >
          <div
            className="flex h-full w-full items-center justify-center"
            style={{
              background: `radial-gradient(circle at center, ${affinityColor}36 0%, #050812 92%)`,
            }}
          >
            {elLabel ? (
              <ElementIcon
                element={elLabel}
                className="h-9 w-9 opacity-75"
                style={{ color: affinityColor }}
              />
            ) : (
              <span style={{ color: frame.outerBorder }}>
                <SubtypeIcon
                  category={card.category}
                  subtype={card.subtype}
                  className="h-9 w-9 opacity-80"
                />
              </span>
            )}
          </div>
          <CardArtImage imagePath={card.imagePath} alt={card.name} />

          {isUnimplementedCustomEffect(card) && (
            <span className="absolute right-1 top-1 rounded border border-amber-300 bg-amber-950/90 px-1 py-0.5 text-[7.5px] font-black uppercase text-amber-200">
              Needs Code
            </span>
          )}

          {equippedRelicCount > 0 && (
            <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded-full border border-yellow-300/80 bg-amber-950/90 px-1.5 py-0.5 text-[7.5px] font-black text-yellow-200 shadow">
              <RelicBadgeIcon className="h-2.5 w-2.5" />
              Relic ×{equippedRelicCount}
            </span>
          )}
        </div>

        {/* Live ATK / DEF Strip */}
        {isUnitCard(card) && (
          <div className="relative z-10 mt-1 flex shrink-0 flex-wrap items-center justify-between gap-x-2 rounded-md border border-white/15 bg-slate-950/90 px-2 py-0.5 font-mono text-[9.5px]">
            <div className="flex items-center gap-1.5">
              <span className={`inline-flex items-center gap-0.5 font-black ${atkColor}`}>
                <SwordIcon className="h-2.5 w-2.5 text-amber-300" />
                {effAtk}
                {effAtk !== baseAtk && (
                  <span className="text-[7.5px] font-normal text-slate-400">
                    ({baseAtk})
                  </span>
                )}
              </span>
              <span className="text-slate-600">/</span>
              <span className={`inline-flex items-center gap-0.5 font-black ${defColor}`}>
                <ShieldIcon className="h-2.5 w-2.5 text-cyan-300" />
                {effDef}
                {effDef !== baseDef && (
                  <span className="text-[7.5px] font-normal text-slate-400">
                    ({baseDef})
                  </span>
                )}
              </span>
            </div>
            {unitStanceTag && (
              <span className="shrink-0 font-sans text-[8px] font-bold text-slate-300">
                {unitStanceTag}
              </span>
            )}
          </div>
        )}

        {tetheredUnitName && (
          <div className="relative z-10 mt-1 flex shrink-0 items-center gap-1 rounded-md border border-yellow-400/40 bg-yellow-950/35 px-2 py-0.5 text-[8.5px] font-bold text-yellow-200">
            <RelicBadgeIcon className="h-2.5 w-2.5 shrink-0 text-yellow-300" />
            <span className="truncate">Tethered: {tetheredUnitName}</span>
          </div>
        )}

        {setTurnNote && (
          <div className="relative z-10 mt-1 shrink-0 rounded-md border border-pink-400/40 bg-pink-950/35 px-2 py-0.5 text-[8.5px] font-bold text-pink-200">
            ❖ {setTurnNote}
          </div>
        )}

        {/* Scrollable Rules / Lore Text Box */}
        <div
          className={`hand-scroll relative z-10 mt-1 min-h-[34px] flex-1 overflow-y-auto rounded-lg border border-white/15 bg-slate-950/90 px-2 py-1 leading-snug text-slate-100 ${
            compact ? 'text-[8.5px]' : 'text-[10px]'
          }`}
        >
          {displayText}
        </div>

        {/* Unified Contextual Action Footer (zero overlap with mat S1/S2/S3 or hand fan) */}
        {renderDockedActions()}

        {/* Footer: Category + Details Drawer Button */}
        <div
          className={`relative z-10 flex shrink-0 items-center justify-between gap-2 px-0.5 ${
            compact ? 'mt-1' : 'mt-1.5'
          }`}
        >
          <span className="truncate text-[8px] font-bold uppercase tracking-wider text-slate-400">
            {displayCategory}
          </span>
          <button
            type="button"
            onClick={onOpenFullDrawer}
            className="rounded-md border border-amber-400/60 bg-amber-950/75 px-2 py-0.5 text-[8.5px] font-extrabold text-amber-200 transition hover:bg-amber-900/80 active:scale-95"
          >
            Details ↗
          </button>
        </div>
      </div>
    </aside>
  );
}

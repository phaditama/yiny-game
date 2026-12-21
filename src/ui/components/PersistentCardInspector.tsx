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

/**
 * Blueprint v4 Fixed-Geometry Card Inspector (exact 256×388 px: 28px header + 360px preview frame
 * holding an exact 236×344 px [4.00 px/mm, 59×86 mm] Option 2 framed card).
 * Never changes height when hovering, locking, or clearing so the 256×332 px Action Log below never jumps.
 */
export function PersistentCardInspector({
  state,
  viewingPlayer,
  hovered,
  locked,
  onOpenFullDrawer,
  onClearLock,
}: PersistentCardInspectorProps) {
  const { activeUniverse } = useUniverse();
  const active = hovered ?? locked;
  const isHoverPreview = Boolean(hovered && !isSameLocation(hovered, locked));
  const { theme: uniTheme } = activeUniverse;

  let cardId: string | null = null;
  let hiddenFromViewer = false;
  let stats = null;
  let zoneCaption = '';
  let unitStanceTag: string | null = null;
  let equippedRelicCount = 0;
  let tetheredUnitName: string | null = null;
  let setTurnNote: string | null = null;

  if (active) {
    if (active.kind === 'HAND') {
      cardId = active.instance.cardId;
      zoneCaption = 'IN HAND';
    } else if (active.kind === 'FALLEN') {
      cardId = active.instance.cardId;
      zoneCaption = 'DISCARD ZONE';
    } else if (active.kind === 'EVOLUTION') {
      cardId = active.instance.cardId;
      zoneCaption = 'EVOLUTION ZONE';
    } else if (active.kind === 'VOID') {
      cardId = active.instance.cardId;
      zoneCaption = 'VOID ZONE';
    } else if (active.kind === 'DIVINE_INTERVENTION') {
      if (state.divineIntervention) {
        cardId = state.divineIntervention.instance.cardId;
        zoneCaption = 'FIELD ZONE';
      }
    } else if (active.kind === 'DEPLOYMENT') {
      const u = state.players[active.playerId].deploymentZones[active.slot];
      if (u) {
        cardId = u.instance.cardId;
        hiddenFromViewer = !u.faceUp && active.playerId !== viewingPlayer;
        stats = getEffectiveStats(state, active.playerId, active.slot);
        zoneCaption = `UNIT ZONE ${active.slot + 1}`;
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
        zoneCaption = `STRATEGY ZONE ${active.slot + 1}`;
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
  }

  const renderHeader = (statusLabel: string, showDetails: boolean) => (
    <div
      data-inspector-header="true"
      className="flex h-[28px] w-full shrink-0 items-center justify-between gap-1.5 border-b border-slate-800/90 bg-[#070b15] px-2.5"
    >
      <span className="min-w-0 truncate text-[8.5px] font-black uppercase tracking-[0.14em] text-amber-300/90">
        {statusLabel}
      </span>
      <div className="flex shrink-0 items-center gap-1">
        {showDetails && (
          <button
            type="button"
            onClick={onOpenFullDrawer}
            className="rounded border border-amber-400/55 bg-amber-950/75 px-1.5 py-0.5 text-[8px] font-extrabold text-amber-200 transition hover:bg-amber-900/80"
          >
            Details ↗
          </button>
        )}
        {locked && !isHoverPreview && cardId && (
          <button
            type="button"
            onClick={onClearLock}
            aria-label="Clear locked card"
            className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[8px] font-bold text-slate-400 hover:text-white"
          >
            ✕
          </button>
        )}
      </div>
    </div>
  );

  // Idle placeholder (keeps exact 256×388 px geometry so the Action Log below never jumps)
  if (!active || !cardId) {
    const affinities = activeUniverse.glossary.affinities;
    return (
      <section
        data-persistent-inspector="true"
        aria-label="Card Inspector"
        className="flex h-[388px] w-full shrink-0 flex-col overflow-hidden border-b border-amber-500/20 bg-[#070b15]"
      >
        {renderHeader('CARD INSPECTOR · READY', false)}
        <div className="relative flex h-[360px] w-full shrink-0 items-center justify-center px-[9px] py-[8px]">
          <div
            data-inspector-card-frame="true"
            className="flex h-[344px] w-[236px] flex-col items-center justify-between rounded-xl border border-slate-800/90 bg-gradient-to-b from-[#0d1324] via-[#090d19] to-[#050811] p-3 text-center shadow-inner"
          >
            <div className="flex flex-1 flex-col items-center justify-center">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl border bg-slate-950/85 shadow-inner"
                style={{
                  borderColor: `${uniTheme.borderAccent}66`,
                  boxShadow: `0 0 22px ${uniTheme.borderAccent}20`,
                }}
              >
                <CompassSigil
                  className="h-8 w-8 opacity-80"
                  style={{ color: uniTheme.cardBackCrestTint }}
                />
              </div>
              <p className="mt-3 text-xs font-extrabold text-slate-200">
                {activeUniverse.manifest.title}
              </p>
              <p className="mt-1 text-[9.5px] leading-snug text-slate-400">
                Hover any face-up card to inspect it at 59×86 mm scale, or click to lock it.
              </p>
            </div>

            <div className="w-full rounded-lg border border-slate-800/90 bg-slate-950/75 p-2 text-left">
              <div className="text-[7.5px] font-black uppercase tracking-[0.14em] text-slate-400">
                Option 2 Frame Legend
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-1 text-[8px] font-bold">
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
              <div className="mt-1.5 flex flex-wrap gap-1 text-[7.5px] font-extrabold">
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
          </div>
        </div>
      </section>
    );
  }

  // Hidden enemy card preview (strictly 0 <img> tags, zero leaked card info)
  if (hiddenFromViewer) {
    const backTint = uniTheme.cardBackCrestTint;
    return (
      <section
        data-persistent-inspector="true"
        aria-label="Inspect hidden card"
        className="flex h-[388px] w-full shrink-0 flex-col overflow-hidden border-b border-amber-500/20 bg-[#070b15]"
      >
        {renderHeader(
          `${zoneCaption} · ${isHoverPreview ? 'HOVER' : 'LOCKED'}`,
          true,
        )}
        <div className="relative flex h-[360px] w-full shrink-0 items-center justify-center px-[9px] py-[8px]">
          <div
            data-inspector-card-frame="true"
            style={{
              borderColor: `${backTint}b0`,
              background: `linear-gradient(160deg, ${uniTheme.baseMatTint}f5, #090d1a 62%, #04060d 100%)`,
              boxShadow: `0 10px 26px rgba(0,0,0,0.85), 0 0 16px ${backTint}22`,
            }}
            className="flex h-[344px] w-[236px] flex-col rounded-xl border-2 p-2.5"
          >
            <h3 className="text-xs font-extrabold text-slate-100">
              {active.kind === 'DEPLOYMENT'
                ? 'Concealed Enemy Unit'
                : 'Set Enemy Strategy'}
            </h3>

            <div
              className="mt-2 flex aspect-[16/11] w-full items-center justify-center rounded-lg border bg-slate-950/85"
              style={{ borderColor: `${backTint}44` }}
            >
              <CompassSigil
                className={`h-11 w-11 opacity-85 ${
                  active.kind === 'DEPLOYMENT' ? 'rotate-90' : ''
                }`}
                style={{ color: backTint }}
              />
            </div>

            <p className="mt-2.5 flex-1 text-[10px] leading-relaxed text-slate-300">
              {active.kind === 'DEPLOYMENT'
                ? 'Face-down Defense Stance. Flips face-up during Combat Step 3 before Damage Calculation.'
                : 'Face-down Strategy Card. May activate in a LIFO Trap Clash window when its trigger condition is met.'}
            </p>
          </div>
        </div>
      </section>
    );
  }

  // Face-up / Owner's Exact 236×344 px (59×86 mm @ 4.00 px/mm) Option 2 Framed Card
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
  const displaySubtype = activeUniverse.formatSubtype(
    card.category,
    card.subtype,
  );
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
    <section
      data-persistent-inspector="true"
      data-inspector-tier={frame.tier}
      aria-label={`Inspect ${card.name}`}
      className="flex h-[388px] w-full shrink-0 flex-col overflow-hidden border-b border-amber-500/20 bg-[#070b15]"
    >
      {renderHeader(
        `${zoneCaption} · ${isHoverPreview ? 'HOVER' : 'LOCKED'}`,
        true,
      )}

      {/* Fixed 360px Preview Frame holding exact 236×344 px (59×86 mm) card */}
      <div className="relative flex h-[360px] w-full shrink-0 items-center justify-center px-[9px] py-[8px]">
        <div
          data-inspector-card-frame="true"
          style={{
            borderColor: frame.outerBorder,
            background: frame.background,
            boxShadow: frame.boxShadow,
          }}
          className="relative flex h-[344px] w-[236px] flex-col overflow-hidden rounded-xl border-2 p-[7px]"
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
            className="relative z-10 flex shrink-0 items-center justify-between gap-1 rounded-md border bg-slate-950/90 px-1.5 py-0.5"
            style={{ borderColor: `${frame.outerBorder}66` }}
          >
            <span className="min-w-0 flex-1 truncate text-[11px] font-extrabold text-slate-50">
              {card.name}
            </span>

            {isEvolved && (
              <span
                title="Evolved Unit"
                className="shrink-0 rounded border border-amber-200/75 bg-gradient-to-r from-slate-200/20 to-amber-300/25 px-1 py-0 text-[6.5px] font-black uppercase tracking-wider text-amber-100"
              >
                ♛ EVO
              </span>
            )}

            {elLabel ? (
              <span
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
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
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border bg-slate-900"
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
          <div className="relative z-10 mt-1 flex shrink-0 flex-wrap items-center justify-between gap-1 px-0.5 text-[7.5px]">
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
                  {displayTag && (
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
                className="truncate rounded border bg-slate-950/90 px-1 py-0 text-[7px] font-extrabold uppercase tracking-wider"
                style={{
                  borderColor: `${frame.innerAccent}85`,
                  color: isSpecial || isEvolved ? '#fde68a' : frame.innerAccent,
                }}
              >
                {displaySubtype}
              </span>
            )}
          </div>

          {/* Exact 16:11 Art Window (~218×150 px inside 236×344 card) */}
          <div
            className="relative z-10 mt-1 aspect-[16/11] w-full shrink-0 overflow-hidden rounded-md border bg-slate-950 shadow-inner"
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
              <span className="absolute right-1 top-1 rounded border border-amber-300 bg-amber-950/90 px-1 py-0.5 text-[7px] font-black uppercase text-amber-200">
                Needs Code
              </span>
            )}

            {equippedRelicCount > 0 && (
              <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded-full border border-yellow-300/80 bg-amber-950/90 px-1.5 py-0.5 text-[7px] font-black text-yellow-200 shadow">
                <RelicBadgeIcon className="h-2.5 w-2.5" />
                Relic ×{equippedRelicCount}
              </span>
            )}
          </div>

          {/* Live ATK / DEF Strip */}
          {isUnitCard(card) && (
            <div className="relative z-10 mt-1 flex shrink-0 items-center justify-between gap-1 rounded border border-white/15 bg-slate-950/90 px-1.5 py-0.5 font-mono text-[9.5px]">
              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-0.5 font-black ${atkColor}`}
                >
                  <SwordIcon className="h-2.5 w-2.5 text-amber-300" />
                  {effAtk}
                  {effAtk !== baseAtk && (
                    <span className="text-[7px] font-normal text-slate-400">
                      ({baseAtk})
                    </span>
                  )}
                </span>
                <span className="text-slate-600">/</span>
                <span
                  className={`inline-flex items-center gap-0.5 font-black ${defColor}`}
                >
                  <ShieldIcon className="h-2.5 w-2.5 text-cyan-300" />
                  {effDef}
                  {effDef !== baseDef && (
                    <span className="text-[7px] font-normal text-slate-400">
                      ({baseDef})
                    </span>
                  )}
                </span>
              </div>
              {unitStanceTag && (
                <span className="shrink-0 font-sans text-[7.5px] font-bold text-slate-300">
                  {unitStanceTag}
                </span>
              )}
            </div>
          )}

          {tetheredUnitName && (
            <div className="relative z-10 mt-1 flex shrink-0 items-center gap-1 rounded border border-yellow-400/40 bg-yellow-950/35 px-1.5 py-0.5 text-[8px] font-bold text-yellow-200">
              <RelicBadgeIcon className="h-2.5 w-2.5 shrink-0 text-yellow-300" />
              <span className="truncate">Tethered: {tetheredUnitName}</span>
            </div>
          )}

          {setTurnNote && (
            <div className="relative z-10 mt-1 shrink-0 rounded border border-pink-400/40 bg-pink-950/35 px-1.5 py-0.5 text-[8px] font-bold text-pink-200">
              ❖ {setTurnNote}
            </div>
          )}

          {/* Expanded Rules / Lore Text Box (~22%+ of 344px card height, scrollable) */}
          <div className="hand-scroll relative z-10 mt-1 min-h-0 flex-1 overflow-y-auto rounded-md border border-white/15 bg-slate-950/90 px-2 py-1 text-[9.5px] leading-snug text-slate-100">
            {displayText}
          </div>
        </div>
      </div>
    </section>
  );
}

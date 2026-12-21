import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import { getUniverseFrameAccent } from '../styles';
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

interface FloatingCardInspectorProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  state: GameState;
  viewingPlayer: PlayerId;
  selected: InspectedLocation | null;
  hasFloatingActions: boolean;
  onOpenFullDrawer: () => void;
  onDismiss: () => void;
}

interface FloatingPosition {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  caretX: number;
  placement: 'above' | 'below';
  compact: boolean;
}

function resolveAnchorSelector(selected: InspectedLocation): string | null {
  switch (selected.kind) {
    case 'HAND':
      return `[data-hand-instance-id="${selected.instance.instanceId}"]`;
    case 'DEPLOYMENT':
      return `[data-zone-key="deploy-${selected.playerId}-${selected.slot}"]`;
    case 'STRATEGY':
      return `[data-zone-key="strat-${selected.playerId}-${selected.slot}"]`;
    case 'DIVINE_INTERVENTION':
      return '[data-zone-key="field"]';
    case 'FALLEN':
      return `[data-zone-key="fallen-${selected.playerId}"]`;
    case 'EVOLUTION':
      return `[data-zone-key="evo-${selected.playerId}"]`;
    case 'VOID':
      return `[data-zone-key="fallen-${selected.playerId}"]`;
  }
}

export function FloatingCardInspector({
  containerRef,
  state,
  viewingPlayer,
  selected,
  hasFloatingActions,
  onOpenFullDrawer,
  onDismiss,
}: FloatingCardInspectorProps) {
  const { activeUniverse } = useUniverse();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<FloatingPosition | null>(null);

  // Dismiss on Escape key or tap outside floating preview / action pills / card targets
  useEffect(() => {
    if (!selected) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-floating-inspector="true"]')) return;
      if (target.closest('[data-floating-actions="true"]')) return;
      if (target.closest('[data-card-interactive="true"]')) return;
      if (target.closest('[data-effect-spotlight="true"]')) return;
      onDismiss();
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [selected, onDismiss]);

  // Compute viewport-clamped anchor position inside max-w-[430px] / 100dvh battle shell
  useLayoutEffect(() => {
    if (!selected) {
      setPos(null);
      return;
    }

    const CARET_PILL_CLEARANCE = 14; // >= 14px above floating action pills (clears 6px caret + air gap)
    const LIFTED_CARD_CLEARANCE = 12; // >= 12px above lifted hand card visual top
    const LIFTED_CARD_HEADROOM = 22; // Reserves -translate-y-4 (16px) + scale-105 (~3px) + buffer on frame 0

    const computePosition = () => {
      const container = containerRef.current;
      if (!container) return;
      const cRect = container.getBoundingClientRect();
      if (cRect.width === 0 || cRect.height === 0) return;

      const compact =
        cRect.height < 740 || (hasFloatingActions && cRect.height < 780);
      const cardW = compact
        ? Math.min(212, Math.max(196, Math.round(cRect.width - 28)))
        : Math.min(234, Math.max(200, Math.round(cRect.width - 24)));
      const fallbackCardH = compact ? 248 : 284;
      const cardH = cardRef.current?.offsetHeight || fallbackCardH;
      const padX = 10;
      const topMin = 44; // Keep top control header unobstructed

      const actionsEl = hasFloatingActions
        ? (container.querySelector('[data-floating-actions="true"]') as HTMLElement | null)
        : null;
      const actionsTop = actionsEl
        ? actionsEl.getBoundingClientRect().top - cRect.top
        : null;

      const selector = resolveAnchorSelector(selected);
      const anchorEl = selector
        ? (container.querySelector(selector) as HTMLElement | null)
        : null;

      // Determine strict bottom boundary from real DOM bounds (never covering pills or lifted card)
      let safeBottomEdge = hasFloatingActions
        ? actionsTop !== null
          ? Math.floor(actionsTop) - CARET_PILL_CLEARANCE
          : cRect.height - 178
        : cRect.height - 14;

      if (selected.kind === 'HAND' && !hasFloatingActions && anchorEl) {
        const aRect = anchorEl.getBoundingClientRect();
        const anchorTop = aRect.top - cRect.top;
        const innerBtn = anchorEl.querySelector('button') as HTMLElement | null;
        const btnTop = innerBtn
          ? innerBtn.getBoundingClientRect().top - cRect.top
          : anchorTop;
        const visualCardTop = Math.min(anchorTop - LIFTED_CARD_HEADROOM, btnTop);
        safeBottomEdge = Math.min(
          safeBottomEdge,
          Math.floor(visualCardTop) - LIFTED_CARD_CLEARANCE,
        );
      }

      const maxHeight = Math.max(176, Math.floor(safeBottomEdge - topMin));
      const effectiveCardH = Math.min(cardH, maxHeight);
      const topMax = Math.max(topMin, Math.floor(safeBottomEdge - effectiveCardH));

      if (!anchorEl) {
        const left = Math.round((cRect.width - cardW) / 2);
        const top = Math.max(
          topMin,
          Math.min(topMax, Math.round((cRect.height - effectiveCardH) / 2)),
        );
        setPos({
          left,
          top,
          width: cardW,
          maxHeight,
          caretX: Math.round(cardW / 2),
          placement: 'above',
          compact,
        });
        return;
      }

      const aRect = anchorEl.getBoundingClientRect();
      const anchorCenterX = aRect.left - cRect.left + aRect.width / 2;
      const anchorTop = aRect.top - cRect.top;
      const anchorBottom = aRect.bottom - cRect.top;
      const anchorCenterY = anchorTop + aRect.height / 2;

      const left = Math.max(
        padX,
        Math.min(cRect.width - cardW - padX, Math.round(anchorCenterX - cardW / 2)),
      );
      const caretX = Math.max(
        18,
        Math.min(cardW - 18, Math.round(anchorCenterX - left)),
      );

      let placement: 'above' | 'below';
      let rawTop: number;

      if (selected.kind === 'HAND') {
        placement = 'above';
        rawTop = safeBottomEdge - effectiveCardH;
      } else {
        const spaceAbove = anchorTop - topMin;
        const spaceBelow = safeBottomEdge - anchorBottom;
        if (anchorCenterY < cRect.height * 0.46 || spaceBelow >= spaceAbove) {
          placement = 'below';
          rawTop = anchorBottom + 10;
        } else {
          placement = 'above';
          rawTop = anchorTop - effectiveCardH - 10;
        }
      }

      const top = Math.max(topMin, Math.min(topMax, Math.round(rawTop)));
      setPos({ left, top, width: cardW, maxHeight, caretX, placement, compact });
    };

    computePosition();
    const raf = window.requestAnimationFrame(computePosition);
    // Re-measure right after the 150ms hand-lift transition settles
    const settleTimer = window.setTimeout(computePosition, 165);

    const container = containerRef.current;
    const actionsEl = container?.querySelector(
      '[data-floating-actions="true"]',
    ) as HTMLElement | null;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(computePosition);
      if (container) ro.observe(container);
      if (cardRef.current) ro.observe(cardRef.current);
      if (actionsEl) ro.observe(actionsEl);
    }
    window.addEventListener('resize', computePosition);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      ro?.disconnect();
      window.removeEventListener('resize', computePosition);
    };
  }, [containerRef, selected, hasFloatingActions, state.log.length]);

  if (!selected) return null;

  let cardId: string | null = null;
  let hiddenFromViewer = false;
  let stats = null;
  let zoneCaption = '';
  let unitStanceTag: string | null = null;
  let equippedRelicCount = 0;
  let tetheredUnitName: string | null = null;
  let setTurnNote: string | null = null;

  if (selected.kind === 'HAND') {
    cardId = selected.instance.cardId;
    zoneCaption = 'In Hand';
  } else if (selected.kind === 'FALLEN') {
    cardId = selected.instance.cardId;
    zoneCaption = 'Discard Zone';
  } else if (selected.kind === 'EVOLUTION') {
    cardId = selected.instance.cardId;
    zoneCaption = 'Evolution Zone';
  } else if (selected.kind === 'VOID') {
    cardId = selected.instance.cardId;
    zoneCaption = 'Void Zone';
  } else if (selected.kind === 'DIVINE_INTERVENTION') {
    if (!state.divineIntervention) return null;
    cardId = state.divineIntervention.instance.cardId;
    zoneCaption = 'Field Zone';
  } else if (selected.kind === 'DEPLOYMENT') {
    const u = state.players[selected.playerId].deploymentZones[selected.slot];
    if (!u) return null;
    cardId = u.instance.cardId;
    hiddenFromViewer = !u.faceUp && selected.playerId !== viewingPlayer;
    stats = getEffectiveStats(state, selected.playerId, selected.slot);
    zoneCaption = `Unit Zone ${selected.slot + 1}`;
    unitStanceTag = !u.faceUp
      ? 'Concealed'
      : u.stance === 'ATTACK'
        ? 'ATK Stance'
        : 'DEF Stance';
    equippedRelicCount = stats?.equippedRelicIds.length ?? 0;
  } else if (selected.kind === 'STRATEGY') {
    const st = state.players[selected.playerId].strategyZones[selected.slot];
    if (!st) return null;
    cardId = st.instance.cardId;
    hiddenFromViewer = !st.faceUp && selected.playerId !== viewingPlayer;
    zoneCaption = `Strategy Zone ${selected.slot + 1}`;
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

  if (!cardId) return null;

  const { theme: uniTheme } = activeUniverse;
  const isCompact = pos?.compact ?? false;
  const stylePos: React.CSSProperties = pos
    ? { left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }
    : { left: 16, top: 64, width: 212, opacity: 0 };

  // Face-down enemy card preview (obsidian card-back style)
  if (hiddenFromViewer) {
    const backTint = uniTheme.cardBackCrestTint;
    return (
      <div
        ref={cardRef}
        data-floating-inspector="true"
        role="dialog"
        aria-label="Inspect hidden card"
        style={{
          ...stylePos,
          borderColor: `${backTint}aa`,
          background: `linear-gradient(160deg, ${uniTheme.baseMatTint}f5, #090d1a 60%, #04060d 100%)`,
          boxShadow: `0 16px 38px rgba(0,0,0,0.9), 0 0 18px ${backTint}2e`,
        }}
        className={`floating-inspector-pop pointer-events-auto absolute z-[35] flex flex-col rounded-2xl border-2 backdrop-blur-md ${isCompact ? 'p-2' : 'p-2.5'}`}
      >
        {pos && (
          <span
            aria-hidden="true"
            style={{
              left: pos.caretX - 5,
              borderColor: `${backTint}aa`,
            }}
            className={`pointer-events-none absolute h-2.5 w-2.5 rotate-45 bg-[#090d1a] ${
              pos.placement === 'below'
                ? '-top-[6px] border-l-2 border-t-2'
                : '-bottom-[6px] border-b-2 border-r-2'
            }`}
          />
        )}

        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[8.5px] font-black uppercase tracking-wider text-slate-400">
              {zoneCaption}
            </span>
            <h3 className="text-xs font-extrabold text-slate-100">
              {selected.kind === 'DEPLOYMENT'
                ? 'Concealed Enemy Unit'
                : 'Set Enemy Strategy'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close preview"
            className="rounded-md border border-slate-700 bg-slate-900/90 px-1.5 py-0.5 text-[10px] font-bold text-slate-400 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div
          className="mt-2 flex h-16 items-center justify-center rounded-lg border bg-slate-950/80"
          style={{ borderColor: `${backTint}44` }}
        >
          <CompassSigil
            className={`h-9 w-9 opacity-85 ${
              selected.kind === 'DEPLOYMENT' ? 'rotate-90' : ''
            }`}
            style={{ color: backTint }}
          />
        </div>

        <p className="mt-2 text-[10px] leading-snug text-slate-300">
          {selected.kind === 'DEPLOYMENT'
            ? 'Face-down Defense Stance. Flips face-up on Combat Step 3 before Damage Calculation.'
            : 'Face-down Strategy Card. May activate when its trigger condition is met.'}
        </p>

        <div className="mt-2 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={onOpenFullDrawer}
            className="rounded-md border border-amber-400/55 bg-amber-950/60 px-2 py-0.5 text-[9.5px] font-extrabold text-amber-200 hover:bg-amber-900/70"
          >
            Full Details
          </button>
        </div>
      </div>
    );
  }

  // Face-up / owner's full YINY floating card preview
  const card = activeUniverse.requireCardById(cardId);
  const frameAccent = getUniverseFrameAccent(card.category, uniTheme);
  const elLabel = isUnitCard(card)
    ? affinityIndexToElement(card.affinityIndex)
    : null;
  const affinityColor = isUnitCard(card)
    ? activeUniverse.getAffinityColor(card.affinityIndex)
    : frameAccent;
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

  return (
    <div
      ref={cardRef}
      data-floating-inspector="true"
      role="dialog"
      aria-label={`Inspect ${card.name}`}
      style={{
        ...stylePos,
        borderColor: frameAccent,
        background: `linear-gradient(180deg, ${frameAccent}40 0%, ${uniTheme.baseMatTint}f6 34%, #060913fa 100%)`,
        boxShadow: `0 18px 42px rgba(0,0,0,0.92), 0 0 22px ${frameAccent}40`,
      }}
      className={`floating-inspector-pop pointer-events-auto absolute z-[35] flex flex-col rounded-2xl border-2 backdrop-blur-md ${isCompact ? 'p-1.5' : 'p-2'}`}
    >
      {/* Anchored Caret Pointer */}
      {pos && (
        <span
          aria-hidden="true"
          style={{
            left: pos.caretX - 5,
            borderColor: frameAccent,
            backgroundColor: pos.placement === 'below' ? uniTheme.baseMatTint : '#060913',
          }}
          className={`pointer-events-none absolute h-2.5 w-2.5 rotate-45 ${
            pos.placement === 'below'
              ? '-top-[6px] border-l-2 border-t-2'
              : '-bottom-[6px] border-b-2 border-r-2'
          }`}
        />
      )}

      {/* Header Strip: Card Name + Affinity/Subtype + Close */}
      <div
        className="flex items-center justify-between gap-1.5 rounded-lg border bg-slate-950/90 px-2 py-1"
        style={{ borderColor: `${frameAccent}66` }}
      >
        <span className="min-w-0 flex-1 truncate text-[11px] font-extrabold text-slate-50">
          {card.name}
        </span>

        {elLabel ? (
          <span
            className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border"
            style={{
              borderColor: affinityColor,
              backgroundColor: `${affinityColor}2c`,
              color: affinityColor,
            }}
            title={displayAffinity ?? elLabel}
          >
            <ElementIcon element={elLabel} className="h-2.5 w-2.5" />
          </span>
        ) : (
          <span
            className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border bg-slate-900"
            style={{ borderColor: `${frameAccent}88`, color: frameAccent }}
          >
            <SubtypeIcon
              category={card.category}
              subtype={card.subtype}
              className="h-2.5 w-2.5"
            />
          </span>
        )}

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close card preview"
          className="ml-0.5 rounded px-1 text-[10px] font-bold text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          ✕
        </button>
      </div>

      {/* Meta Badges: Level / Tag / Category / Subtype */}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 px-0.5 text-[8.5px]">
        <div className="flex flex-wrap items-center gap-1">
          {isUnitCard(card) ? (
            <>
              <LevelCrest level={card.level} compact />
              {displayAffinity && (
                <span
                  className="rounded border px-1 py-0 font-bold"
                  style={{
                    borderColor: `${affinityColor}70`,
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
              style={{ borderColor: `${frameAccent}75`, color: frameAccent }}
            >
              {displayCategory}
            </span>
          )}
        </div>

        {displaySubtype && displaySubtype !== displayCategory && (
          <span
            className="truncate rounded border bg-slate-950/85 px-1 py-0 text-[8px] font-extrabold uppercase tracking-wider"
            style={{ borderColor: `${frameAccent}75`, color: frameAccent }}
          >
            {displaySubtype}
          </span>
        )}
      </div>

      {/* Framed Card Art Window (16:9 when compact on shorter viewports, 16:11 otherwise) */}
      <div
        className={`relative mt-1 w-full shrink-0 overflow-hidden rounded-lg border bg-slate-950 shadow-inner ${
          isCompact ? 'aspect-[16/9]' : 'aspect-[16/11]'
        }`}
        style={{ borderColor: `${frameAccent}85` }}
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
              className="h-10 w-10 opacity-75"
              style={{ color: affinityColor }}
            />
          ) : (
            <span style={{ color: frameAccent }}>
              <SubtypeIcon
                category={card.category}
                subtype={card.subtype}
                className="h-10 w-10 opacity-80"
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

      {/* Live Stats Strip (Units) or Strategy Tether/Set Note */}
      {isUnitCard(card) && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-md border border-white/15 bg-slate-950/90 px-2 py-0.5 font-mono text-[9.5px]">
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
        <div className="mt-1 flex items-center gap-1 rounded-md border border-yellow-400/40 bg-yellow-950/35 px-2 py-0.5 text-[8.5px] font-bold text-yellow-200">
          <RelicBadgeIcon className="h-2.5 w-2.5 shrink-0 text-yellow-300" />
          <span className="truncate">Tethered: {tetheredUnitName}</span>
        </div>
      )}

      {setTurnNote && (
        <div className="mt-1 rounded-md border border-fuchsia-400/35 bg-fuchsia-950/35 px-2 py-0.5 text-[8.5px] font-bold text-fuchsia-200">
          ❖ {setTurnNote}
        </div>
      )}

      {/* Rules / Lore Text Box */}
      <div
        className={`mt-1 min-h-0 flex-1 overflow-y-auto rounded-lg border border-white/15 bg-slate-950/90 px-2 py-1 text-[9.5px] leading-snug text-slate-100 ${
          isCompact ? 'max-h-[54px]' : 'max-h-[68px]'
        }`}
      >
        {displayText}
      </div>

      {/* Footer: Zone Label + Expand into CardInspectorDrawer */}
      <div className="mt-1 flex shrink-0 items-center justify-between gap-2 px-0.5">
        <span className="truncate text-[8.5px] font-bold uppercase tracking-wider text-slate-400">
          {zoneCaption}
        </span>
        <button
          type="button"
          onClick={onOpenFullDrawer}
          className="rounded-md border border-amber-400/60 bg-amber-950/75 px-2 py-0.5 text-[9px] font-extrabold text-amber-200 transition hover:bg-amber-900/80 active:scale-95"
        >
          Expand Drawer ↗
        </button>
      </div>
    </div>
  );
}

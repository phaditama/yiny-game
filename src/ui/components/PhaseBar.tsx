import { canEnterCombat, type GameState, type Phase } from '../../engine';

interface PhaseBarProps {
  state: GameState;
  isAiTurn?: boolean;
  turnOwnerLabel?: string;
  targetingBannerText?: string | null;
  onCancelTargeting?: () => void;
  onDrawCard: () => void;
  onEnterCombat: () => void;
  onEndTurn: () => void;
}

const PHASES: Array<{ id: Phase; short: string; title: string }> = [
  { id: 'DRAW', short: 'D', title: 'Draw Phase' },
  { id: 'ACTION', short: 'A', title: 'Action Phase' },
  { id: 'COMBAT', short: 'C', title: 'Combat Phase' },
  { id: 'END', short: 'E', title: 'End Phase' },
];

/**
 * Blueprint v4 Middle Phase Panel (exact 256×140 px), docked between the
 * top Opponent Avatar (256×290) and bottom Player Avatar (256×290).
 */
export function PhaseBar({
  state,
  isAiTurn = false,
  turnOwnerLabel,
  targetingBannerText = null,
  onCancelTargeting,
  onDrawCard,
  onEnterCombat,
  onEndTurn,
}: PhaseBarProps) {
  const isBlocked =
    isAiTurn ||
    state.winner !== null ||
    state.pendingPrompt !== null ||
    state.clash !== null;

  const canCombat = canEnterCombat(state, state.activePlayer);

  const ownerBadge =
    turnOwnerLabel ??
    (state.winner !== null
      ? 'DUEL COMPLETE'
      : isAiTurn
        ? 'AI TURN'
        : state.pendingPrompt?.type === 'CLASH_RESPONSE'
          ? 'CLASH WINDOW'
          : 'YOUR TURN');

  let primaryLabel = 'END TURN ▸';
  let primaryAction = onEndTurn;
  let primaryStyle =
    'border-amber-300/85 from-amber-600 via-orange-600 to-amber-700 text-white shadow-[0_0_18px_rgba(245,158,11,0.42)] hover:from-amber-500 hover:to-orange-500';

  if (state.phase === 'DRAW') {
    primaryLabel = 'DRAW CARD ▸';
    primaryAction = onDrawCard;
    primaryStyle =
      'border-cyan-300/85 from-cyan-600 via-sky-600 to-blue-700 text-white shadow-[0_0_18px_rgba(34,211,238,0.42)] hover:from-cyan-500 hover:to-sky-500';
  } else if (state.phase === 'ACTION' && canCombat) {
    primaryLabel = 'COMBAT PHASE ▸';
    primaryAction = onEnterCombat;
    primaryStyle =
      'border-rose-300/85 from-rose-600 via-red-600 to-orange-600 text-white shadow-[0_0_18px_rgba(244,63,94,0.48)] hover:from-rose-500 hover:to-orange-500';
  } else if (state.phase === 'ACTION' && state.turnNumber === 1) {
    primaryLabel = 'END TURN 1 ▸';
    primaryAction = onEndTurn;
  } else if (state.phase === 'COMBAT') {
    primaryLabel = 'END TURN ▸';
    primaryAction = onEndTurn;
  }

  // When a targeting flow is active, surface a clear prompt + cancel button inside the 256×140 panel
  if (targetingBannerText) {
    return (
      <div
        data-phase-panel="true"
        className="relative z-20 flex h-[140px] w-full shrink-0 flex-col items-center justify-between border-y border-amber-400/70 bg-gradient-to-b from-amber-950/90 via-[#0d111e] to-amber-950/85 px-3 py-3 text-center shadow-[inset_0_0_24px_rgba(251,191,36,0.2)]"
      >
        <div className="text-[9px] font-black uppercase tracking-[0.2em] text-amber-300">
          Select Target
        </div>
        <p className="line-clamp-2 text-[11px] font-extrabold leading-snug text-amber-100">
          ▸ {targetingBannerText}
        </p>
        <button
          type="button"
          onClick={onCancelTargeting}
          className="flex h-[32px] w-[208px] items-center justify-center rounded-lg border-2 border-rose-300/80 bg-gradient-to-r from-rose-700 to-red-700 text-[10.5px] font-black uppercase tracking-[0.14em] text-white shadow hover:from-rose-600 hover:to-red-600 active:scale-[0.98]"
        >
          Cancel Targeting ✕
        </button>
      </div>
    );
  }

  return (
    <div
      data-phase-panel="true"
      className="relative z-20 flex h-[140px] w-full shrink-0 flex-col items-center justify-between bg-gradient-to-b from-[#0b1020] via-[#0e1528] to-[#090d1a] px-3 py-2.5 shadow-[inset_0_1px_0_rgba(245,158,11,0.22),inset_0_-1px_0_rgba(245,158,11,0.22)]"
    >
      {/* Top Row: Turn Badge + Shared Standard Deployment Pip */}
      <div className="flex w-full items-center justify-between gap-1.5">
        <div
          className={`truncate rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.14em] ${
            isAiTurn
              ? 'animate-pulse border-orange-400/60 bg-orange-950/60 text-orange-200'
              : 'border-amber-400/50 bg-amber-950/50 text-amber-200'
          }`}
        >
          TURN {state.turnNumber} · {ownerBadge}
        </div>
        <span
          title="Shared Standard Deployment (Deploy / Conceal / Promote: 1 per turn)"
          className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-extrabold ${
            state.standardDeploymentUsedThisTurn
              ? 'border-slate-700 bg-slate-950/75 text-slate-500'
              : 'border-emerald-400/50 bg-emerald-950/55 text-emerald-300'
          }`}
        >
          STD {state.standardDeploymentUsedThisTurn ? '0/1' : '1/1'}
        </span>
      </div>

      {/* Middle Row: Horizontal D → A → C → E Medallions (~60px rhythm across 232px) */}
      <div className="flex w-full items-center justify-between px-1">
        {PHASES.map((p, idx) => {
          const active = state.phase === p.id;
          const disabledTurn1 =
            state.turnNumber === 1 && (p.id === 'DRAW' || p.id === 'COMBAT');
          return (
            <div key={p.id} className="flex items-center">
              <div className="flex flex-col items-center">
                <span
                  title={p.title}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border-2 font-mono text-xs font-black transition-all ${
                    active
                      ? 'border-amber-200 bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-[0_0_14px_rgba(251,191,36,0.75)]'
                      : disabledTurn1
                        ? 'border-slate-800 bg-slate-950/70 text-slate-700 line-through'
                        : 'border-slate-700/90 bg-slate-900/90 text-slate-400'
                  }`}
                >
                  {p.short}
                </span>
              </div>
              {idx < PHASES.length - 1 && (
                <span
                  aria-hidden="true"
                  className="mx-1.5 text-[10px] font-black text-slate-600"
                >
                  ▸
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Row: Chunky 208×32 Primary Phase Action Button (+ Skip to End when Combat available) */}
      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-1.5">
          {!isAiTurn && state.phase === 'ACTION' && canCombat ? (
            <>
              <button
                type="button"
                disabled={isBlocked}
                onClick={primaryAction}
                className={`flex h-[32px] w-[142px] items-center justify-center rounded-lg border-2 bg-gradient-to-r text-[10px] font-black uppercase tracking-[0.12em] transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${primaryStyle}`}
              >
                {primaryLabel}
              </button>
              <button
                type="button"
                disabled={isBlocked}
                onClick={onEndTurn}
                title="Skip Combat and End Turn"
                className="flex h-[32px] w-[60px] items-center justify-center rounded-lg border border-slate-600/90 bg-slate-900/95 text-[9.5px] font-black uppercase tracking-wider text-slate-200 transition hover:border-amber-400/60 hover:text-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
              >
                End
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={isBlocked}
              onClick={primaryAction}
              className={`flex h-[32px] w-[208px] items-center justify-center rounded-lg border-2 bg-gradient-to-r text-[10.5px] font-black uppercase tracking-[0.14em] transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${primaryStyle}`}
            >
              {isAiTurn ? 'AI THINKING…' : primaryLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

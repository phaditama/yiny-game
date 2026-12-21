import { canEnterCombat, type GameState, type Phase } from '../../engine';

interface PhaseBarProps {
  state: GameState;
  isAiTurn?: boolean;
  compact?: boolean;
  targetingBannerText?: string | null;
  onCancelTargeting?: () => void;
  onDrawCard: () => void;
  onEnterCombat: () => void;
  onEndTurn: () => void;
  onOpenLog: () => void;
}

const PHASES: Array<{ id: Phase; short: string; title: string }> = [
  { id: 'DRAW', short: 'D', title: 'Draw Phase' },
  { id: 'ACTION', short: 'A', title: 'Action Phase' },
  { id: 'COMBAT', short: 'C', title: 'Combat Phase' },
  { id: 'END', short: 'E', title: 'End Phase' },
];

export function PhaseBar({
  state,
  isAiTurn = false,
  compact = false,
  targetingBannerText = null,
  onCancelTargeting,
  onDrawCard,
  onEnterCombat,
  onEndTurn,
  onOpenLog,
}: PhaseBarProps) {
  const isBlocked =
    isAiTurn ||
    state.winner !== null ||
    state.pendingPrompt !== null ||
    state.clash !== null;

  const canCombat = canEnterCombat(state, state.activePlayer);

  let primaryLabel = 'END';
  let primarySub = 'TURN';
  let primaryAction = onEndTurn;
  let primaryStyle =
    'border-amber-300/85 from-amber-600 via-orange-600 to-amber-700 text-white shadow-[0_0_18px_rgba(245,158,11,0.45)] hover:from-amber-500 hover:to-orange-500';

  if (state.phase === 'DRAW') {
    primaryLabel = 'DRAW';
    primarySub = 'CARD';
    primaryAction = onDrawCard;
    primaryStyle =
      'border-cyan-300/85 from-cyan-600 via-sky-600 to-blue-700 text-white shadow-[0_0_18px_rgba(34,211,238,0.45)] hover:from-cyan-500 hover:to-sky-500';
  } else if (state.phase === 'ACTION' && canCombat) {
    primaryLabel = 'COMBAT';
    primarySub = 'PHASE';
    primaryAction = onEnterCombat;
    primaryStyle =
      'border-rose-300/85 from-rose-600 via-red-600 to-orange-600 text-white shadow-[0_0_18px_rgba(244,63,94,0.5)] hover:from-rose-500 hover:to-orange-500';
  } else if (state.phase === 'ACTION' && state.turnNumber === 1) {
    primaryLabel = 'END';
    primarySub = 'T1';
    primaryAction = onEndTurn;
  } else if (state.phase === 'COMBAT') {
    primaryLabel = 'END';
    primarySub = 'TURN';
    primaryAction = onEndTurn;
  }

  // When a targeting flow is active, highlight the midline with an unmistakable prompt + Cancel button
  if (targetingBannerText) {
    return (
      <div
        className={`relative z-20 flex items-center justify-between gap-2 rounded-xl border border-amber-400/75 bg-gradient-to-r from-amber-950/95 via-slate-950/95 to-amber-950/95 shadow-[0_0_20px_rgba(251,191,36,0.3)] ${
          compact ? 'min-h-[26px] px-2 py-0.5' : 'min-h-[36px] px-2.5 py-1'
        }`}
      >
        <span
          className={`min-w-0 flex-1 truncate font-extrabold text-amber-200 ${
            compact ? 'text-[9px]' : 'text-[10.5px]'
          }`}
        >
          ▸ {targetingBannerText}
        </span>
        <button
          type="button"
          onClick={onCancelTargeting}
          className={`shrink-0 rounded-full border border-rose-400/70 bg-rose-900/85 font-black uppercase tracking-wider text-rose-100 shadow hover:bg-rose-800 active:scale-95 ${
            compact ? 'px-2 py-0.5 text-[8.5px]' : 'px-3 py-1 text-[10px]'
          }`}
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div
      className={`relative z-20 flex items-center justify-between gap-1 rounded-xl border border-amber-500/30 bg-gradient-to-r from-[#0a0f1d]/95 via-[#101627]/95 to-[#0a0f1d]/95 shadow-[0_4px_18px_rgba(0,0,0,0.65)] backdrop-blur-sm ${
        compact ? 'min-h-[26px] px-1.5 py-0.5' : 'min-h-[36px] px-2 py-1'
      }`}
    >
      {/* Left: Turn + Phase Pips + Standard Deploy Pip */}
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenLog}
          title="Open Battle Log"
          className={`flex shrink-0 items-center gap-1 rounded-full border border-slate-700/90 bg-slate-900/95 font-extrabold text-amber-200 hover:border-amber-400/60 ${
            compact ? 'h-5 px-1.5 text-[8px]' : 'h-6 px-2 text-[9px]'
          }`}
        >
          <span>T{state.turnNumber}</span>
          {!compact && <span className="text-[7.5px] text-slate-400">LOG</span>}
        </button>

        {/* Compact D • A • C • E Phase Pips */}
        <div className="flex items-center gap-0.5 rounded-full border border-slate-800 bg-slate-950/90 px-0.5 py-0.5">
          {PHASES.map((p) => {
            const active = state.phase === p.id;
            const disabledTurn1 =
              state.turnNumber === 1 && (p.id === 'DRAW' || p.id === 'COMBAT');
            return (
              <span
                key={p.id}
                title={p.title}
                className={`flex items-center justify-center rounded-full font-black transition-all ${
                  compact ? 'h-4 w-4 text-[7.5px]' : 'h-5 w-5 text-[8.5px]'
                } ${
                  active
                    ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-[0_0_8px_rgba(251,191,36,0.7)]'
                    : disabledTurn1
                      ? 'text-slate-700 line-through'
                      : 'text-slate-400'
                }`}
              >
                {p.short}
              </span>
            );
          })}
        </div>

        <span
          title="Shared Standard Deployment (Deploy / Conceal / Promote: 1 per turn)"
          className={`inline-flex shrink-0 items-center rounded-full border font-mono font-bold ${
            compact ? 'px-1 py-0 text-[7px]' : 'px-1.5 py-0.5 text-[8px]'
          } ${
            state.standardDeploymentUsedThisTurn
              ? 'border-slate-800 bg-slate-950/60 text-slate-500'
              : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
          }`}
        >
          {compact
            ? state.standardDeploymentUsedThisTurn
              ? '0/1'
              : '1/1'
            : `STD ${state.standardDeploymentUsedThisTurn ? '0/1' : '1/1'}`}
        </span>
      </div>

      {/* Right Midline: Tactile Phase Control */}
      <div className="flex shrink-0 items-center gap-1">
        {!isAiTurn && state.phase === 'ACTION' && canCombat && (
          <button
            type="button"
            disabled={isBlocked}
            onClick={onEndTurn}
            title="Skip Combat and End Turn"
            className={`rounded-full border border-slate-600/80 bg-slate-900/95 font-extrabold uppercase tracking-wider text-slate-300 transition hover:border-slate-400 hover:text-white active:scale-95 disabled:opacity-40 ${
              compact ? 'px-1.5 py-0.5 text-[7.5px]' : 'px-2 py-1 text-[8.5px]'
            }`}
          >
            End
          </button>
        )}

        <button
          type="button"
          disabled={isBlocked}
          onClick={primaryAction}
          className={`flex items-center justify-center gap-1 rounded-full border-2 bg-gradient-to-r font-black uppercase tracking-wider transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${
            compact
              ? 'min-w-[58px] px-2 py-0.5 text-[8.5px]'
              : 'min-w-[74px] px-2.5 py-1 text-[9.5px]'
          } ${primaryStyle}`}
        >
          {isAiTurn ? (
            <span>AI…</span>
          ) : (
            <>
              <span>{primaryLabel}</span>
              {!compact && (
                <span className="text-[7.5px] font-bold opacity-85">{primarySub}</span>
              )}
            </>
          )}
        </button>
      </div>
    </div>
  );
}

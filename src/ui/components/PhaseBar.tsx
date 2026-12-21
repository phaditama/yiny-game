import { canEnterCombat, type GameState, type Phase } from '../../engine';

interface PhaseBarProps {
  state: GameState;
  isAiTurn?: boolean;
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
      <div className="relative z-20 flex min-h-[38px] items-center justify-between gap-2 rounded-xl border border-amber-400/75 bg-gradient-to-r from-amber-950/95 via-slate-950/95 to-amber-950/95 px-2.5 py-1 shadow-[0_0_20px_rgba(251,191,36,0.3)]">
        <span className="min-w-0 flex-1 truncate text-[10.5px] font-extrabold text-amber-200">
          ▸ {targetingBannerText}
        </span>
        <button
          type="button"
          onClick={onCancelTargeting}
          className="shrink-0 rounded-full border border-rose-400/70 bg-rose-900/85 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-rose-100 shadow hover:bg-rose-800 active:scale-95"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="relative z-20 flex min-h-[40px] items-center justify-between gap-1.5 rounded-xl border border-amber-500/30 bg-gradient-to-r from-[#0a0f1d]/95 via-[#101627]/95 to-[#0a0f1d]/95 px-2 py-1 shadow-[0_4px_18px_rgba(0,0,0,0.65)] backdrop-blur-sm">
      {/* Left: Turn + Phase Pips + Standard Deploy Pip */}
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenLog}
          title="Open Battle Log"
          className="flex h-7 shrink-0 items-center gap-1 rounded-full border border-slate-700/90 bg-slate-900/95 px-2 text-[9px] font-extrabold text-amber-200 hover:border-amber-400/60"
        >
          <span>T{state.turnNumber}</span>
          <span className="text-[8px] text-slate-400">LOG</span>
        </button>

        {/* Compact D • A • C • E Phase Pips */}
        <div className="flex items-center gap-0.5 rounded-full border border-slate-800 bg-slate-950/90 px-1 py-0.5">
          {PHASES.map((p) => {
            const active = state.phase === p.id;
            const disabledTurn1 =
              state.turnNumber === 1 && (p.id === 'DRAW' || p.id === 'COMBAT');
            return (
              <span
                key={p.id}
                title={p.title}
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[8.5px] font-black transition-all ${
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
          className={`hidden min-[360px]:inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-bold ${
            state.standardDeploymentUsedThisTurn
              ? 'border-slate-800 bg-slate-950/60 text-slate-500'
              : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
          }`}
        >
          STD {state.standardDeploymentUsedThisTurn ? '0/1' : '1/1'}
        </span>
      </div>

      {/* Right Midline: Tactile One-Thumb Phase Control */}
      <div className="flex shrink-0 items-center gap-1.5">
        {!isAiTurn && state.phase === 'ACTION' && canCombat && (
          <button
            type="button"
            disabled={isBlocked}
            onClick={onEndTurn}
            title="Skip Combat and End Turn"
            className="rounded-full border border-slate-600/80 bg-slate-900/95 px-2 py-1 text-[9px] font-extrabold uppercase tracking-wider text-slate-300 transition hover:border-slate-400 hover:text-white active:scale-95 disabled:opacity-40"
          >
            End
          </button>
        )}

        <button
          type="button"
          disabled={isBlocked}
          onClick={primaryAction}
          className={`flex min-w-[78px] items-center justify-center gap-1 rounded-full border-2 bg-gradient-to-r px-3 py-1 text-[10px] font-black uppercase tracking-wider transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${primaryStyle}`}
        >
          {isAiTurn ? (
            <span>AI…</span>
          ) : (
            <>
              <span>{primaryLabel}</span>
              <span className="text-[8px] font-bold opacity-85">{primarySub}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

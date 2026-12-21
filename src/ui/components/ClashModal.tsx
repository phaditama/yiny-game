import { getEffectById } from '../../data';
import type { GameState, ZoneSlotIndex } from '../../engine';
import { useUniverse } from '../context/UniverseContext';
import { SubtypeIcon } from './CardIcons';

interface ClashModalProps {
  state: GameState;
  onActivateTrap: (strategySlot: ZoneSlotIndex) => void;
  onPassClash: () => void;
}

export function ClashModal({
  state,
  onActivateTrap,
  onPassClash,
}: ClashModalProps) {
  const { activeUniverse } = useUniverse();
  if (
    !state.clash ||
    state.pendingPrompt?.type !== 'CLASH_RESPONSE'
  ) {
    return null;
  }

  const prompt = state.pendingPrompt;
  const responder = state.players[prompt.playerId];
  const stack = state.clash.stack;
  const topLink = stack.length > 0 ? stack[stack.length - 1] : null;
  const counterOnly = topLink?.speed === 'COUNTER';

  return (
    <div
      data-clash-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
    >
      <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,620px)] overflow-y-auto rounded-2xl border border-pink-400/65 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-4 shadow-[0_0_40px_rgba(236,72,153,0.32)] [@media(max-height:480px)]:p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="rounded border border-fuchsia-400/50 bg-fuchsia-500/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-widest text-fuchsia-200">
              ⚡ Trap Clash Window
            </span>
            <h3 className="mt-1.5 text-base font-extrabold text-white">
              {responder.name} May Respond
            </h3>
          </div>
          <div className="text-right font-mono text-xs text-amber-300">
            HP: {responder.hp}
          </div>
        </div>

        {/* LIFO Clash Stack Display */}
        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/90 p-2.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <span>Clash Stack (LIFO)</span>
            <span className="text-amber-300">Resolves Top → Bottom</span>
          </div>

          {stack.length === 0 ? (
            <div className="mt-2 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-2 text-xs text-rose-200">
              ⚔ Attack Declared! Activate a live Snare Trap to interrupt before Step 3.
            </div>
          ) : (
            <div className="mt-2 flex flex-col-reverse gap-1.5">
              {stack.map((link, idx) => {
                const card = activeUniverse.requireCardById(link.instance.cardId);
                const ownerName = state.players[link.controller].name;
                return (
                  <div
                    key={link.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                      link.speed === 'COUNTER'
                        ? 'border-fuchsia-400/75 bg-fuchsia-950/55 text-fuchsia-100'
                        : 'border-teal-400/50 bg-slate-900/90 text-slate-100'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="clash-ring-pulse inline-flex shrink-0 items-center justify-center rounded-full border border-amber-300 bg-gradient-to-br from-fuchsia-700 to-purple-950 px-2 py-0.5 font-mono text-[9.5px] font-black uppercase text-amber-100 shadow-[0_0_10px_rgba(232,121,249,0.6)]">
                        CLASH {idx + 1}
                      </span>
                      <div className="min-w-0 truncate">
                        <span className="font-bold">{card.name}</span>
                        <span className="ml-1.5 text-[10px] text-slate-400">
                          ({ownerName})
                        </span>
                      </div>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                        link.speed === 'COUNTER'
                          ? 'bg-fuchsia-500/30 text-fuchsia-200'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      <SubtypeIcon
                        category={card.category}
                        subtype={card.subtype}
                        className="h-2.5 w-2.5"
                      />
                      {link.speed}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {counterOnly && (
            <p className="mt-2 text-[10px] font-semibold text-fuchsia-300">
              Counter Hierarchy active: only a Counter Trap can respond to a Counter Trap.
            </p>
          )}
        </div>

        {/* Eligible Face-Down Traps */}
        <div
          className={`mt-3 grid gap-2 ${
            prompt.eligibleStrategySlots.length > 1
              ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-1'
          }`}
        >
          {prompt.eligibleStrategySlots.map((slot) => {
            const strat = responder.strategyZones[slot]!;
            const card = activeUniverse.requireCardById(strat.instance.cardId);
            const isCounter = card.category === 'Trap Card' && card.subtype === 'Counter';
            const trapEffect = getEffectById(card.effectId);
            const hpCost =
              trapEffect?.mode === 'BLOCK' && trapEffect.cost?.kind === 'PAY_HP'
                ? trapEffect.cost.amount
                : 0;
            const kindLabel =
              activeUniverse.formatSubtype(card.category, card.subtype) ??
              (isCounter ? 'Counter' : 'Snare');
            return (
              <button
                key={slot}
                type="button"
                onClick={() => onActivateTrap(slot)}
                className="w-full rounded-xl border border-fuchsia-400/70 bg-gradient-to-r from-fuchsia-900/80 to-purple-900/80 p-2.5 text-left transition hover:from-fuchsia-800 hover:to-purple-800 active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-white">
                    Activate {card.name}
                  </span>
                  <span className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                    {hpCost > 0
                      ? `${kindLabel} • -${hpCost} HP`
                      : `${kindLabel} • Zone ${slot + 1}`}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-fuchsia-100/90">
                  {activeUniverse.formatCardText(card)}
                </p>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onPassClash}
          className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-bold text-slate-300 transition hover:border-slate-500 hover:text-white active:scale-[0.99]"
        >
          Pass Priority (Do Not Activate)
        </button>
      </div>
    </div>
  );
}

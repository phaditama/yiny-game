import { affinityIndexToElement, isUnitCard } from '../../data';
import type { CardInstance, GameEvent, GameState } from '../../engine';
import { useUniverse } from '../context/UniverseContext';
import { ELEMENT_THEMES } from '../styles';
import type { ZoneBrowserState } from '../types';

interface ZoneBrowserModalProps {
  state: GameState;
  browser: ZoneBrowserState | null;
  onClose: () => void;
  onInspectCard: (
    zone: 'FALLEN' | 'EVOLUTION' | 'VOID',
    playerId: 0 | 1,
    instance: CardInstance,
  ) => void;
}

export function ZoneBrowserModal({
  state,
  browser,
  onClose,
  onInspectCard,
}: ZoneBrowserModalProps) {
  const { activeUniverse } = useUniverse();
  if (!browser) return null;
  const player = state.players[browser.playerId];
  const cards =
    browser.zone === 'FALLEN'
      ? [...player.fallenZone].reverse()
      : browser.zone === 'EVOLUTION'
        ? player.evolutionZone
        : [...player.voidZone].reverse();

  const title =
    browser.zone === 'FALLEN'
      ? `${player.name}'s Discard Zone`
      : browser.zone === 'EVOLUTION'
        ? `${player.name}'s Evolution Zone`
        : `${player.name}'s Void Zone`;

  return (
    <div
      data-zone-browser-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-[min(92vw,660px)] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-amber-200">
            {title} ({cards.length})
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-bold text-slate-300"
          >
            ✕
          </button>
        </div>

        {cards.length === 0 ? (
          <p className="mt-4 text-center text-xs text-slate-500">
            No cards in this zone.
          </p>
        ) : (
          <div className="hand-scroll mt-3 grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {cards.map((inst) => {
              const card = activeUniverse.requireCardById(inst.cardId);
              const el = isUnitCard(card)
                ? ELEMENT_THEMES[affinityIndexToElement(card.affinityIndex)]
                : null;
              const catLabel = activeUniverse.formatCategory(card.category);
              const subLabel = activeUniverse.formatSubtype(card.category, card.subtype);
              return (
                <button
                  key={inst.instanceId}
                  type="button"
                  onClick={() => {
                    onClose();
                    onInspectCard(browser.zone, browser.playerId, inst);
                  }}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-left text-xs hover:border-amber-400/50"
                >
                  <div>
                    <div className="font-bold text-slate-100">
                      {el?.symbol ? `${el.symbol} ` : ''}
                      {card.name}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {catLabel}
                      {isUnitCard(card)
                        ? ` • ◆${card.level} • ${card.atk}/${card.def}`
                        : subLabel && subLabel !== catLabel
                          ? ` • ${subLabel}`
                          : ''}
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-amber-300">
                    Inspect ▸
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

interface BattleLogDrawerProps {
  open: boolean;
  events: GameEvent[];
  onClose: () => void;
}

export function BattleLogDrawer({
  open,
  events,
  onClose,
}: BattleLogDrawerProps) {
  if (!open) return null;
  const recent = [...events].reverse();

  return (
    <div
      data-battle-log-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-[min(92vw,640px)] flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3"
      >
        <div className="flex shrink-0 items-center justify-between">
          <h3 className="text-sm font-extrabold text-amber-200">
            Battle Log ({events.length} events)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-xs font-bold text-slate-300"
          >
            ✕
          </button>
        </div>

        <div className="hand-scroll mt-3 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs">
          {recent.map((ev, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-slate-800/80 bg-slate-900/70 px-2.5 py-1.5"
            >
              <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-slate-500">
                <span>
                  T{ev.turn} • {ev.phase}
                </span>
                <span className="text-amber-400/80">{ev.type}</span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-200">
                {ev.message}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import {
  useUniverse,
  type ResolvedUniverseView,
} from '../context/UniverseContext';

interface MultiverseHubModalProps {
  open: boolean;
  /** True when switching Universes would reset an in-progress match. */
  matchInProgress?: boolean;
  onClose: () => void;
  onUniverseSwitched?: (universeId: string) => void;
}

function getAccessBadge(
  u: ResolvedUniverseView,
  isActive: boolean,
): { label: string; className: string } {
  if (isActive) {
    return {
      label: 'Active',
      className: 'border-emerald-400/70 bg-emerald-950/70 text-emerald-200',
    };
  }
  switch (u.access.reason) {
    case 'SCHEDULED_ACTIVE':
      return {
        label: 'Scheduled Event',
        className: 'border-cyan-400/70 bg-cyan-950/70 text-cyan-200',
      };
    case 'SCHEDULED_ARCHIVED':
    case 'SCHEDULED_KEPT_UNLOCKED':
      return {
        label: 'Archived',
        className: 'border-amber-400/60 bg-amber-950/70 text-amber-200',
      };
    case 'STORY_UNLOCKED':
      return {
        label: 'Story Unlocked',
        className: 'border-violet-400/70 bg-violet-950/70 text-violet-200',
      };
    case 'MANUAL':
      return {
        label: 'Unlocked',
        className: 'border-slate-600 bg-slate-900 text-slate-200',
      };
    default:
      return {
        label: u.manifest.access.story ? 'Story Locked' : 'Locked',
        className: 'border-rose-500/45 bg-rose-950/55 text-rose-300',
      };
  }
}

export function MultiverseHubModal({
  open,
  matchInProgress = false,
  onClose,
  onUniverseSwitched,
}: MultiverseHubModalProps) {
  const {
    activeUniverse,
    allUniverses,
    activeOverrideId,
    switchUniverse,
    clearUniverseOverride,
  } = useUniverse();

  const [pendingConfirmId, setPendingConfirmId] = useState<string | null>(null);

  if (!open) return null;

  const handleSelect = (target: ResolvedUniverseView) => {
    if (target.id === activeUniverse.id) {
      onClose();
      return;
    }
    if (!target.access.accessible) return;
    if (matchInProgress && pendingConfirmId !== target.id) {
      setPendingConfirmId(target.id);
      return;
    }
    switchUniverse(target.id);
    setPendingConfirmId(null);
    onUniverseSwitched?.(target.id);
    onClose();
  };

  return (
    <div
      data-multiverse-hub-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm"
    >
      <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,680px)] overflow-y-auto rounded-2xl border border-amber-400/50 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-4 shadow-[0_0_50px_rgba(245,158,11,0.22)] [@media(max-height:480px)]:p-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-[0.26em] text-amber-400">
                Multiverse Hub
              </span>
              {activeOverrideId && (
                <span className="rounded border border-fuchsia-400/70 bg-fuchsia-950/80 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-fuchsia-200">
                  DEV OVERRIDE
                </span>
              )}
            </div>
            <h2 className="mt-0.5 text-base font-extrabold text-white">
              Select Active Universe
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setPendingConfirmId(null);
              onClose();
            }}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-bold text-slate-300 hover:border-slate-500 hover:text-white"
            aria-label="Close Multiverse Hub"
          >
            ✕
          </button>
        </div>

        {/* Optional URL Override Notice */}
        {activeOverrideId && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-fuchsia-500/45 bg-fuchsia-950/40 px-2.5 py-1.5 text-[10px] text-fuchsia-100">
            <span className="min-w-0 truncate">
              URL override active: <code className="font-mono font-bold">?universe={activeOverrideId}</code>
            </span>
            <button
              type="button"
              onClick={() => {
                clearUniverseOverride();
                setPendingConfirmId(null);
              }}
              className="shrink-0 rounded border border-fuchsia-400/60 bg-fuchsia-900/70 px-1.5 py-0.5 text-[9px] font-extrabold text-white hover:bg-fuchsia-800"
            >
              Clear
            </button>
          </div>
        )}

        {/* Universe Pack Landscape Card Grid */}
        <div
          className={`mt-3 grid gap-2.5 ${
            allUniverses.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {allUniverses.map((u) => {
            const isActive = u.id === activeUniverse.id;
            const isLocked = !u.access.accessible && activeOverrideId !== u.id;
            const isAwaitingConfirm = pendingConfirmId === u.id;
            const badge = getAccessBadge(u, isActive);

            return (
              <div
                key={u.id}
                className={`rounded-xl border p-3 transition ${
                  isActive
                    ? 'border-amber-400/75 bg-slate-900/95 shadow-[0_0_18px_rgba(245,158,11,0.16)]'
                    : isLocked
                      ? 'border-slate-800/80 bg-slate-950/75 opacity-60'
                      : 'border-slate-800 bg-slate-900/75 hover:border-slate-600'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: u.theme.borderAccent,
                          boxShadow: `0 0 8px ${u.theme.midlineGlow}`,
                        }}
                      />
                      <h3 className="truncate text-xs font-extrabold text-white">
                        {u.manifest.title}
                      </h3>
                    </div>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-slate-400">
                      {u.manifest.tagline}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[8.5px] font-extrabold uppercase tracking-wider ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* Affinity Palette + Card Pool Count */}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {u.glossary.affinities.map((af) => (
                      <span
                        key={af.index}
                        className="rounded border px-1.5 py-0.5 text-[8.5px] font-bold"
                        style={{
                          borderColor: `${af.color}55`,
                          color: af.color,
                          backgroundColor: `${af.color}14`,
                        }}
                      >
                        {af.label}
                      </span>
                    ))}
                  </div>
                  <span className="font-mono text-[9.5px] font-bold text-slate-400">
                    {u.cards.length} Cards • {u.starterDecks.length} Decks
                  </span>
                </div>

                {/* Action Button / Live Match Confirmation */}
                {!isActive && (
                  <div className="mt-2">
                    {isAwaitingConfirm ? (
                      <div className="rounded-lg border border-amber-400/60 bg-amber-950/50 p-2">
                        <p className="text-[10px] font-semibold text-amber-100">
                          Switching to <b>{u.manifest.title}</b> will reset the current match. Continue?
                        </p>
                        <div className="mt-1.5 flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelect(u)}
                            className="flex-1 rounded-md bg-amber-500 py-1 text-[10px] font-black text-slate-950 hover:bg-amber-400"
                          >
                            Switch Universe
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingConfirmId(null)}
                            className="flex-1 rounded-md border border-slate-700 bg-slate-900 py-1 text-[10px] font-bold text-slate-300 hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => handleSelect(u)}
                        className="w-full rounded-lg border border-amber-400/55 bg-amber-950/45 py-1.5 text-[10.5px] font-extrabold text-amber-100 transition hover:bg-amber-900/60 disabled:cursor-not-allowed disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-500"
                      >
                        {isLocked ? 'Locked Universe' : `Enter ${u.manifest.title}`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setPendingConfirmId(null);
            onClose();
          }}
          className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-bold text-slate-300 hover:border-slate-500 hover:text-white"
        >
          Done
        </button>
      </div>
    </div>
  );
}

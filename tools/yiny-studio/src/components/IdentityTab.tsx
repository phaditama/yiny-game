import { useState } from 'react';
import type {
  CardDefinition,
  PostEventPolicy,
  SharedPoolPolicy,
  StoryFlagDefinition,
  UniverseManifest,
} from '../../../../src/data/types';
import type { UniverseAccessResult } from '../../../../src/data/universeAccess';

interface IdentityTabProps {
  manifest: UniverseManifest;
  allUniverseIds: Array<{ id: string; title: string }>;
  sharedCards: CardDefinition[];
  storyFlags: StoryFlagDefinition[];
  accessPreview: UniverseAccessResult;
  isActiveLaunchWinner: boolean;
  onChangeManifest: (next: UniverseManifest) => void;
  onSaveManifest: () => void;
  savingManifest: boolean;
  dirtyManifest: boolean;
  onChangeStoryFlags: (next: StoryFlagDefinition[]) => void;
  onSaveStoryFlags: () => void;
  savingStoryFlags: boolean;
  dirtyStoryFlags: boolean;
}

const POST_EVENT_POLICIES: Array<{ value: PostEventPolicy; label: string; desc: string }> = [
  { value: 'HIDE', label: 'Hide After Event', desc: 'Hidden & locked once the schedule ends.' },
  {
    value: 'ARCHIVE_PLAYABLE',
    label: 'Archive Playable',
    desc: 'Remains selectable in Multiverse Hub as an archive.',
  },
  {
    value: 'KEEP_IF_UNLOCKED',
    label: 'Keep If Unlocked',
    desc: 'Stays playable for players who unlocked it during the event.',
  },
];

export function IdentityTab({
  manifest,
  allUniverseIds,
  sharedCards,
  storyFlags,
  accessPreview,
  isActiveLaunchWinner,
  onChangeManifest,
  onSaveManifest,
  savingManifest,
  dirtyManifest,
  onChangeStoryFlags,
  onSaveStoryFlags,
  savingStoryFlags,
  dirtyStoryFlags,
}: IdentityTabProps) {
  const [newFlagId, setNewFlagId] = useState('');
  const [newFlagLabel, setNewFlagLabel] = useState('');
  const [newFlagDesc, setNewFlagDesc] = useState('');
  const [flagError, setFlagError] = useState<string | null>(null);

  const patchManifest = (partial: Partial<UniverseManifest>) => {
    onChangeManifest({ ...manifest, ...partial });
  };

  const toggleSharedWhitelist = (cardId: string) => {
    const current = new Set(manifest.sharedCardIds ?? []);
    if (current.has(cardId)) current.delete(cardId);
    else current.add(cardId);
    patchManifest({ sharedCardIds: [...current] });
  };

  const toggleScheduled = (enabled: boolean) => {
    const nextAccess = { ...manifest.access };
    if (enabled) {
      nextAccess.scheduled = nextAccess.scheduled ?? {
        mode: 'RECURRING_ANNUAL',
        start: '12-15',
        end: '01-05',
        postEventPolicy: 'ARCHIVE_PLAYABLE',
      };
    } else {
      delete nextAccess.scheduled;
    }
    patchManifest({ access: nextAccess });
  };

  const toggleStory = (enabled: boolean) => {
    const nextAccess = { ...manifest.access };
    if (enabled) {
      nextAccess.story = nextAccess.story ?? {
        operator: 'AND',
        requiredFlags: storyFlags[0] ? [storyFlags[0].id] : [],
      };
    } else {
      delete nextAccess.story;
    }
    patchManifest({ access: nextAccess });
  };

  const toggleRequiredFlag = (flagId: string) => {
    const story = manifest.access.story ?? { operator: 'AND' as const, requiredFlags: [] };
    const exists = story.requiredFlags.includes(flagId);
    const nextFlags = exists
      ? story.requiredFlags.filter((f) => f !== flagId)
      : [...story.requiredFlags, flagId];
    patchManifest({
      access: {
        ...manifest.access,
        story: { ...story, requiredFlags: nextFlags },
      },
    });
  };

  const handleAddFlag = () => {
    const cleanedId = newFlagId
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_');
    const cleanedLabel = newFlagLabel.trim();
    if (!cleanedId || !/^[A-Z0-9_]+$/.test(cleanedId)) {
      setFlagError('Flag ID must use UPPER_SNAKE_CASE (A-Z, 0-9, _).');
      return;
    }
    if (storyFlags.some((f) => f.id === cleanedId)) {
      setFlagError(`Flag "${cleanedId}" already exists.`);
      return;
    }
    if (!cleanedLabel) {
      setFlagError('Flag label is required.');
      return;
    }
    setFlagError(null);
    onChangeStoryFlags([
      ...storyFlags,
      {
        id: cleanedId,
        label: cleanedLabel,
        ...(newFlagDesc.trim() ? { description: newFlagDesc.trim() } : {}),
      },
    ]);
    setNewFlagId('');
    setNewFlagLabel('');
    setNewFlagDesc('');
  };

  const handleDeleteFlag = (flagId: string) => {
    onChangeStoryFlags(storyFlags.filter((f) => f.id !== flagId));
    if (manifest.access.story?.requiredFlags.includes(flagId)) {
      patchManifest({
        access: {
          ...manifest.access,
          story: {
            ...manifest.access.story,
            requiredFlags: manifest.access.story.requiredFlags.filter((f) => f !== flagId),
          },
        },
      });
    }
  };

  const handleUpdateFlag = (
    flagId: string,
    patch: Partial<Pick<StoryFlagDefinition, 'label' | 'description'>>,
  ) => {
    onChangeStoryFlags(
      storyFlags.map((f) => (f.id === flagId ? { ...f, ...patch } : f)),
    );
  };

  return (
    <div className="grid h-full grid-cols-[1.2fr_1fr] gap-4 overflow-hidden p-4">
      {/* Left Column: Manifest Identity & Access Rules */}
      <div className="flex flex-col gap-4 overflow-y-auto pr-1">
        {/* Identity Card */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-amber-300">
                Universe Manifest Identity
              </h2>
              <p className="text-xs text-slate-400">
                Metadata, shared card policy, and Multiverse priority stored in{' '}
                <code className="text-amber-200/80">manifest.json</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={onSaveManifest}
              disabled={savingManifest}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
                dirtyManifest
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'border border-amber-500/35 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
              }`}
            >
              {savingManifest
                ? 'Saving...'
                : dirtyManifest
                  ? 'Save Manifest *'
                  : 'Save Manifest'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Universe ID (Locked)
              </span>
              <input
                type="text"
                value={manifest.id}
                readOnly
                className="mt-1 w-full cursor-not-allowed rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5 font-mono text-xs text-amber-300/80"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Display Title
              </span>
              <input
                type="text"
                value={manifest.title}
                onChange={(e) => patchManifest({ title: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="col-span-2 block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Tagline
              </span>
              <input
                type="text"
                value={manifest.tagline}
                onChange={(e) => patchManifest({ tagline: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Universe Version
              </span>
              <input
                type="text"
                value={manifest.universeVersion}
                onChange={(e) => patchManifest({ universeVersion: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Min Engine Version
              </span>
              <input
                type="text"
                value={manifest.minEngineVersion}
                onChange={(e) => patchManifest({ minEngineVersion: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Priority (Higher Wins Ties)
              </span>
              <input
                type="number"
                value={manifest.priority}
                onChange={(e) =>
                  patchManifest({ priority: Number.parseInt(e.target.value, 10) || 0 })
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Fallback Universe
              </span>
              <select
                value={manifest.fallbackUniverseId}
                onChange={(e) => patchManifest({ fallbackUniverseId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              >
                {allUniverseIds.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.title} ({u.id})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {/* Shared Pool Policy */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <h3 className="text-xs font-black uppercase tracking-wider text-amber-300">
            Shared Card Pool Policy
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Controls which global <code className="text-sky-300">SHARED</code> staples enter this
            Universe&apos;s legal deckbuilding pool.
          </p>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {(['NONE', 'ALL', 'WHITELIST'] as SharedPoolPolicy[]).map((policy) => {
              const active = manifest.sharedPoolPolicy === policy;
              return (
                <button
                  key={policy}
                  type="button"
                  onClick={() => patchManifest({ sharedPoolPolicy: policy })}
                  className={`rounded-lg border px-3 py-2 text-left text-xs font-bold transition ${
                    active
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  <div>{policy}</div>
                  <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                    {policy === 'NONE'
                      ? 'Universe cards only'
                      : policy === 'ALL'
                        ? `All ${sharedCards.length} shared cards`
                        : 'Select specific staples'}
                  </div>
                </button>
              );
            })}
          </div>

          {manifest.sharedPoolPolicy === 'WHITELIST' && (
            <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Whitelisted Shared Cards ({manifest.sharedCardIds?.length ?? 0} selected)
              </div>
              {sharedCards.length === 0 ? (
                <p className="text-xs text-slate-500">No shared cards exist yet.</p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {sharedCards.map((card) => {
                    const checked = (manifest.sharedCardIds ?? []).includes(card.id);
                    return (
                      <label
                        key={card.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition ${
                          checked
                            ? 'border-sky-500/50 bg-sky-950/30 text-sky-100'
                            : 'border-slate-800 bg-slate-900/40 text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSharedWhitelist(card.id)}
                          className="accent-amber-400"
                        />
                        <span className="font-mono text-[10px] text-amber-300">{card.id}</span>
                        <span className="truncate font-semibold">{card.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Composable Access Triggers */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-300">
                Composable Access Triggers
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Combine Manual, Scheduled Event, and Story Flag unlock rules.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${
                  accessPreview.accessible
                    ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-200'
                    : 'border-rose-500/50 bg-rose-950/60 text-rose-200'
                }`}
              >
                Sim: {accessPreview.reason}
              </span>
              {isActiveLaunchWinner && (
                <span className="rounded-full border border-amber-400/70 bg-amber-500/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-200">
                  Launch Default
                </span>
              )}
            </div>
          </div>

          {/* Manual */}
          <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-slate-100">
              <input
                type="checkbox"
                checked={manifest.access.manual === true}
                onChange={(e) =>
                  patchManifest({
                    access: { ...manifest.access, manual: e.target.checked || undefined },
                  })
                }
                className="accent-amber-400"
              />
              Manual Selection (Always Unlocked in Multiverse Hub)
            </label>
          </div>

          {/* Scheduled */}
          <div className="mt-2.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-slate-100">
              <input
                type="checkbox"
                checked={Boolean(manifest.access.scheduled)}
                onChange={(e) => toggleScheduled(e.target.checked)}
                className="accent-amber-400"
              />
              Scheduled Event Window
            </label>

            {manifest.access.scheduled && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-800/80 pt-3">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Schedule Mode
                  </span>
                  <select
                    value={manifest.access.scheduled.mode}
                    onChange={(e) => {
                      const mode = e.target.value as 'RECURRING_ANNUAL' | 'FIXED_RANGE';
                      patchManifest({
                        access: {
                          ...manifest.access,
                          scheduled: {
                            ...manifest.access.scheduled!,
                            mode,
                            start: mode === 'RECURRING_ANNUAL' ? '12-15' : '2026-12-15',
                            end: mode === 'RECURRING_ANNUAL' ? '01-05' : '2027-01-05',
                          },
                        },
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="RECURRING_ANNUAL">Recurring Annual (MM-DD)</option>
                    <option value="FIXED_RANGE">Fixed Date Range (YYYY-MM-DD)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Post-Event Policy
                  </span>
                  <select
                    value={manifest.access.scheduled.postEventPolicy}
                    onChange={(e) =>
                      patchManifest({
                        access: {
                          ...manifest.access,
                          scheduled: {
                            ...manifest.access.scheduled!,
                            postEventPolicy: e.target.value as PostEventPolicy,
                          },
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {POST_EVENT_POLICIES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Start ({manifest.access.scheduled.mode === 'RECURRING_ANNUAL' ? 'MM-DD' : 'ISO'})
                  </span>
                  <input
                    type="text"
                    value={manifest.access.scheduled.start}
                    onChange={(e) =>
                      patchManifest({
                        access: {
                          ...manifest.access,
                          scheduled: {
                            ...manifest.access.scheduled!,
                            start: e.target.value,
                          },
                        },
                      })
                    }
                    placeholder={
                      manifest.access.scheduled.mode === 'RECURRING_ANNUAL'
                        ? '12-15'
                        : '2026-12-15'
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    End ({manifest.access.scheduled.mode === 'RECURRING_ANNUAL' ? 'MM-DD' : 'ISO'})
                  </span>
                  <input
                    type="text"
                    value={manifest.access.scheduled.end}
                    onChange={(e) =>
                      patchManifest({
                        access: {
                          ...manifest.access,
                          scheduled: {
                            ...manifest.access.scheduled!,
                            end: e.target.value,
                          },
                        },
                      })
                    }
                    placeholder={
                      manifest.access.scheduled.mode === 'RECURRING_ANNUAL'
                        ? '01-05'
                        : '2027-01-05'
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Story */}
          <div className="mt-2.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-slate-100">
              <input
                type="checkbox"
                checked={Boolean(manifest.access.story)}
                onChange={(e) => toggleStory(e.target.checked)}
                className="accent-amber-400"
              />
              Story Progression Gate
            </label>

            {manifest.access.story && (
              <div className="mt-3 space-y-2.5 border-t border-slate-800/80 pt-3">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Requirement Logic:
                  </span>
                  {(['AND', 'OR'] as const).map((op) => (
                    <button
                      key={op}
                      type="button"
                      onClick={() =>
                        patchManifest({
                          access: {
                            ...manifest.access,
                            story: { ...manifest.access.story!, operator: op },
                          },
                        })
                      }
                      className={`rounded-md border px-2.5 py-0.5 text-[11px] font-extrabold ${
                        manifest.access.story!.operator === op
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {op === 'AND' ? 'ALL (AND)' : 'ANY (OR)'}
                    </button>
                  ))}
                </div>

                {storyFlags.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Create Story Flags in the right-hand registry first, then check them here.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {storyFlags.map((flag) => {
                      const active = manifest.access.story!.requiredFlags.includes(flag.id);
                      return (
                        <button
                          key={flag.id}
                          type="button"
                          onClick={() => toggleRequiredFlag(flag.id)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? 'border-violet-400 bg-violet-950/60 text-violet-100'
                              : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:border-slate-500'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {flag.label}{' '}
                          <span className="font-mono text-[10px] opacity-70">({flag.id})</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Right Column: Global Story Flags Registry CRUD */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-violet-300">
              Global Story Flags Registry
            </h2>
            <p className="text-xs text-slate-400">
              Shared milestones stored in <code className="text-violet-200">storyFlags.json</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onSaveStoryFlags}
            disabled={savingStoryFlags}
            className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
              dirtyStoryFlags
                ? 'bg-violet-500 text-white hover:bg-violet-400'
                : 'border border-violet-500/40 bg-violet-950/40 text-violet-200 hover:bg-violet-900/40'
            }`}
          >
            {savingStoryFlags
              ? 'Saving...'
              : dirtyStoryFlags
                ? 'Save Flags *'
                : 'Save Flags'}
          </button>
        </div>

        {/* Add New Flag Form */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-3">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
            Add Story Flag
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input
              type="text"
              value={newFlagId}
              onChange={(e) => setNewFlagId(e.target.value)}
              placeholder="CHAPTER_1_CLEAR"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-violet-400 focus:outline-none"
            />
            <input
              type="text"
              value={newFlagLabel}
              onChange={(e) => setNewFlagLabel(e.target.value)}
              placeholder="Chapter 1 Cleared"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-violet-400 focus:outline-none"
            />
            <input
              type="text"
              value={newFlagDesc}
              onChange={(e) => setNewFlagDesc(e.target.value)}
              placeholder="Optional description..."
              className="col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-violet-400 focus:outline-none"
            />
          </div>
          {flagError && (
            <p className="mt-1.5 text-xs font-semibold text-rose-300">{flagError}</p>
          )}
          <button
            type="button"
            onClick={handleAddFlag}
            className="mt-2 w-full rounded-lg border border-violet-500/50 bg-violet-950/50 py-1.5 text-xs font-bold text-violet-100 hover:bg-violet-900/50"
          >
            + Add Flag to Registry
          </button>
        </div>

        {/* Existing Flags List */}
        <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
          {storyFlags.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
              No Story Flags defined yet. Add one above to unlock Story-gated Universes and test
              them in the top Simulator Bar.
            </div>
          ) : (
            storyFlags.map((flag) => (
              <div
                key={flag.id}
                className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-violet-300">{flag.id}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteFlag(flag.id)}
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold text-rose-300 hover:bg-rose-950/60"
                  >
                    Delete
                  </button>
                </div>
                <input
                  type="text"
                  value={flag.label}
                  onChange={(e) => handleUpdateFlag(flag.id, { label: e.target.value })}
                  className="mt-1.5 w-full rounded border border-slate-800 bg-slate-900/80 px-2 py-1 text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={flag.description ?? ''}
                  onChange={(e) =>
                    handleUpdateFlag(flag.id, {
                      description: e.target.value || undefined,
                    })
                  }
                  placeholder="Optional description"
                  className="mt-1 w-full rounded border border-slate-800 bg-slate-900/60 px-2 py-1 text-[11px] text-slate-400"
                />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

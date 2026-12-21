import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AffinityIndex,
  CardDefinition,
  EffectDefinition,
  StarterDeckDefinition,
  StoryFlagDefinition,
  UniverseCardSkinOverride,
  UniverseGlossary,
  UniverseManifest,
  UniverseTheme,
} from '../../../src/data/types';
import {
  resolveActiveUniverse,
  resolveUniverseAccess,
} from '../../../src/data/universeAccess';
import {
  createUniverseOnDisk,
  fetchStudioWorkspace,
  runRepoChecks,
  saveEffectsOnDisk,
  saveSharedCardsOnDisk,
  saveStoryFlagsOnDisk,
  saveUniverseOnDisk,
  type RunChecksResponse,
  type StudioUniverseBundle,
} from './api';
import { CardsTab } from './components/CardsTab';
import { DecksTab } from './components/DecksTab';
import { EffectsTab } from './components/EffectsTab';
import { GlossaryTab } from './components/GlossaryTab';
import { IdentityTab } from './components/IdentityTab';
import { ThemeTab } from './components/ThemeTab';

type StudioTab = 'identity' | 'theme' | 'glossary' | 'effects' | 'cards' | 'decks';

const TABS: Array<{ id: StudioTab; label: string; icon: string }> = [
  { id: 'identity', label: '1. Identity & Access', icon: '🪪' },
  { id: 'theme', label: '2. Theme & Nexus Mat', icon: '🎨' },
  { id: 'glossary', label: '3. Glossary & Verbs', icon: '📖' },
  { id: 'effects', label: '4. Shared Effects', icon: '⚡' },
  { id: 'cards', label: '5. Cards Workshop', icon: '🃏' },
  { id: 'decks', label: '6. Starter Decks & Bot', icon: '🤖' },
];

function todayIsoDate(): string {
  const now = new Date();
  return now.toISOString().slice(0, 10);
}

export function StudioApp() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [universes, setUniverses] = useState<StudioUniverseBundle[]>([]);
  const [effects, setEffects] = useState<Record<string, EffectDefinition>>({});
  const [sharedCards, setSharedCards] = useState<CardDefinition[]>([]);
  const [storyFlags, setStoryFlags] = useState<StoryFlagDefinition[]>([]);
  const [sharedArtFiles, setSharedArtFiles] = useState<string[]>([]);

  const [activeUniverseId, setActiveUniverseId] = useState<string>('high-fantasy');
  const [activeTab, setActiveTab] = useState<StudioTab>('identity');
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [selectedEffectId, setSelectedEffectId] = useState<string>('');

  // Dirty flags
  const [dirtyManifest, setDirtyManifest] = useState(false);
  const [dirtyTheme, setDirtyTheme] = useState(false);
  const [dirtyGlossary, setDirtyGlossary] = useState(false);
  const [dirtyUniverseCards, setDirtyUniverseCards] = useState(false);
  const [dirtySharedCards, setDirtySharedCards] = useState(false);
  const [dirtyDecks, setDirtyDecks] = useState(false);
  const [dirtyEffects, setDirtyEffects] = useState(false);
  const [dirtyStoryFlags, setDirtyStoryFlags] = useState(false);

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; message: string } | null>(null);

  // Date & Story Access Simulator Bar state
  const [simDate, setSimDate] = useState<string>(todayIsoDate);
  const [simFlags, setSimFlags] = useState<string[]>([]);
  const [simSandboxUnlockAll, setSimSandboxUnlockAll] = useState<boolean>(false);

  // New Universe Wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<'BLANK' | 'CLONE' | 'CLONE_RESKIN'>('CLONE_RESKIN');
  const [wizardSourceId, setWizardSourceId] = useState('high-fantasy');
  const [wizardId, setWizardId] = useState('');
  const [wizardTitle, setWizardTitle] = useState('');
  const [wizardTagline, setWizardTagline] = useState('');
  const [wizardErr, setWizardErr] = useState<string | null>(null);
  const [creatingUniverse, setCreatingUniverse] = useState(false);

  // Repo Checks Modal state
  const [runningChecks, setRunningChecks] = useState(false);
  const [checksModal, setChecksModal] = useState<RunChecksResponse | null>(null);

  const showToast = useCallback((kind: 'ok' | 'err', message: string) => {
    setToast({ kind, message });
    window.setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 3600);
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const data = await fetchStudioWorkspace();
      setUniverses(data.universes);
      setEffects(data.effects);
      setSharedCards(data.sharedCards);
      setStoryFlags(data.storyFlags);
      setSharedArtFiles(data.sharedArtFiles);
      setLoadError(null);

      setActiveUniverseId((prev) =>
        data.universes.some((u) => u.manifest.id === prev)
          ? prev
          : data.universes[0]?.manifest.id ?? 'high-fantasy',
      );
      setSelectedEffectId((prev) =>
        prev && data.effects[prev] ? prev : Object.keys(data.effects)[0] ?? '',
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Refreshes only disk-discovered art file lists (`artFiles`, `sharedArtFiles`)
   * without clobbering unsaved in-memory edits to cards, skin overrides, or themes.
   */
  const refreshArtFiles = useCallback(async () => {
    try {
      const data = await fetchStudioWorkspace();
      const artByUniverseId = new Map(
        data.universes.map((u) => [u.manifest.id, u.artFiles]),
      );
      setUniverses((prev) =>
        prev.map((u) => {
          const freshArtFiles = artByUniverseId.get(u.manifest.id);
          return freshArtFiles ? { ...u, artFiles: freshArtFiles } : u;
        }),
      );
      setSharedArtFiles(data.sharedArtFiles);
    } catch {
      // Non-fatal: keep local unsaved state intact if gallery refresh fails
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeUniverse = useMemo(
    () =>
      universes.find((u) => u.manifest.id === activeUniverseId) ?? universes[0] ?? null,
    [universes, activeUniverseId],
  );

  // Keep selectedCardId valid when switching Universes
  useEffect(() => {
    if (!activeUniverse) return;
    const allIds = new Set([
      ...activeUniverse.cards.map((c) => c.id),
      ...sharedCards.map((c) => c.id),
    ]);
    if (!selectedCardId || !allIds.has(selectedCardId)) {
      setSelectedCardId(activeUniverse.cards[0]?.id ?? sharedCards[0]?.id ?? '');
    }
  }, [activeUniverse, sharedCards, selectedCardId]);

  const patchActiveUniverse = useCallback(
    (updater: (prev: StudioUniverseBundle) => StudioUniverseBundle) => {
      setUniverses((list) =>
        list.map((u) => (u.manifest.id === activeUniverseId ? updater(u) : u)),
      );
    },
    [activeUniverseId],
  );

  // Access Simulator evaluation
  const simNowDate = useMemo(() => {
    const parsed = Date.parse(`${simDate}T12:00:00Z`);
    return Number.isNaN(parsed) ? new Date() : new Date(parsed);
  }, [simDate]);

  const simUnlockedIds = useMemo(
    () => (simSandboxUnlockAll ? universes.map((u) => u.manifest.id) : []),
    [simSandboxUnlockAll, universes],
  );

  const selectedAccessPreview = useMemo(() => {
    if (!activeUniverse) {
      return {
        accessible: true,
        visible: true,
        isScheduledActive: false,
        isStoryUnlocked: false,
        reason: 'MANUAL' as const,
      };
    }
    if (simSandboxUnlockAll) {
      return {
        accessible: true,
        visible: true,
        isScheduledActive: false,
        isStoryUnlocked: false,
        reason: 'MANUAL' as const,
      };
    }
    return resolveUniverseAccess(activeUniverse.manifest, {
      now: simNowDate,
      storyFlags: simFlags,
      unlockedUniverseIds: simUnlockedIds,
    });
  }, [activeUniverse, simSandboxUnlockAll, simNowDate, simFlags, simUnlockedIds]);

  const activeLaunchWinner = useMemo(() => {
    if (universes.length === 0) return null;
    const manifests = universes.map((u) =>
      simSandboxUnlockAll
        ? { ...u.manifest, access: { ...u.manifest.access, manual: true } }
        : u.manifest,
    );
    return resolveActiveUniverse(manifests, {
      now: simNowDate,
      storyFlags: simFlags,
      unlockedUniverseIds: simUnlockedIds,
    });
  }, [universes, simSandboxUnlockAll, simNowDate, simFlags, simUnlockedIds]);

  const anyDirty =
    dirtyManifest ||
    dirtyTheme ||
    dirtyGlossary ||
    dirtyUniverseCards ||
    dirtySharedCards ||
    dirtyDecks ||
    dirtyEffects ||
    dirtyStoryFlags;

  const saveUniverseSlice = async (
    slices: Array<'manifest' | 'theme' | 'glossary' | 'cards' | 'decks'>,
  ) => {
    if (!activeUniverse) return;
    setSaving(true);
    try {
      const payload: {
        manifest?: UniverseManifest;
        theme?: UniverseTheme;
        glossary?: UniverseGlossary;
        cards?: CardDefinition[];
        decks?: StarterDeckDefinition[];
      } = {};
      if (slices.includes('manifest')) payload.manifest = activeUniverse.manifest;
      if (slices.includes('theme')) payload.theme = activeUniverse.theme;
      if (slices.includes('glossary')) payload.glossary = activeUniverse.glossary;
      if (slices.includes('cards')) payload.cards = activeUniverse.cards;
      if (slices.includes('decks')) payload.decks = activeUniverse.decks;

      await saveUniverseOnDisk(activeUniverse.manifest.id, payload);
      if (slices.includes('manifest')) setDirtyManifest(false);
      if (slices.includes('theme')) setDirtyTheme(false);
      if (slices.includes('glossary')) setDirtyGlossary(false);
      if (slices.includes('cards')) setDirtyUniverseCards(false);
      if (slices.includes('decks')) setDirtyDecks(false);
      showToast('ok', `Saved ${slices.join(', ')} for "${activeUniverse.manifest.title}".`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCardsAndSkins = async () => {
    if (!activeUniverse) return;
    setSaving(true);
    try {
      if (dirtyUniverseCards || dirtyManifest) {
        await saveUniverseOnDisk(activeUniverse.manifest.id, {
          ...(dirtyUniverseCards ? { cards: activeUniverse.cards } : {}),
          ...(dirtyManifest ? { manifest: activeUniverse.manifest } : {}),
        });
        setDirtyUniverseCards(false);
        setDirtyManifest(false);
      }
      if (dirtySharedCards) {
        await saveSharedCardsOnDisk(sharedCards);
        setDirtySharedCards(false);
      }
      showToast('ok', 'Saved Universe cards, Shared cards & skin overrides.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEffects = async () => {
    setSaving(true);
    try {
      await saveEffectsOnDisk(effects);
      setDirtyEffects(false);
      showToast('ok', `Saved ${Object.keys(effects).length} global effects.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStoryFlags = async () => {
    setSaving(true);
    try {
      await saveStoryFlagsOnDisk(storyFlags);
      setDirtyStoryFlags(false);
      showToast('ok', `Saved ${storyFlags.length} story flag(s).`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = async () => {
    if (!activeUniverse) return;
    setSaving(true);
    try {
      const uniPayload: {
        manifest?: UniverseManifest;
        theme?: UniverseTheme;
        glossary?: UniverseGlossary;
        cards?: CardDefinition[];
        decks?: StarterDeckDefinition[];
      } = {};
      if (dirtyManifest) uniPayload.manifest = activeUniverse.manifest;
      if (dirtyTheme) uniPayload.theme = activeUniverse.theme;
      if (dirtyGlossary) uniPayload.glossary = activeUniverse.glossary;
      if (dirtyUniverseCards) uniPayload.cards = activeUniverse.cards;
      if (dirtyDecks) uniPayload.decks = activeUniverse.decks;

      if (Object.keys(uniPayload).length > 0) {
        await saveUniverseOnDisk(activeUniverse.manifest.id, uniPayload);
      }
      if (dirtySharedCards) await saveSharedCardsOnDisk(sharedCards);
      if (dirtyEffects) await saveEffectsOnDisk(effects);
      if (dirtyStoryFlags) await saveStoryFlagsOnDisk(storyFlags);

      setDirtyManifest(false);
      setDirtyTheme(false);
      setDirtyGlossary(false);
      setDirtyUniverseCards(false);
      setDirtySharedCards(false);
      setDirtyDecks(false);
      setDirtyEffects(false);
      setDirtyStoryFlags(false);
      showToast('ok', 'All pending changes saved to disk.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateUniverse = async () => {
    const cleanId = wizardId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanId) || cleanId === 'shared') {
      setWizardErr('Use lowercase kebab-case (e.g. winter-eve) and not "shared".');
      return;
    }
    if (!wizardTitle.trim()) {
      setWizardErr('Universe display title is required.');
      return;
    }
    setCreatingUniverse(true);
    setWizardErr(null);
    try {
      const res = await createUniverseOnDisk({
        id: cleanId,
        title: wizardTitle.trim(),
        tagline: wizardTagline.trim(),
        mode: wizardMode,
        sourceUniverseId: wizardMode !== 'BLANK' ? wizardSourceId : undefined,
      });
      await loadWorkspace();
      setActiveUniverseId(res.universe.manifest.id);
      setWizardOpen(false);
      setWizardId('');
      setWizardTitle('');
      setWizardTagline('');
      showToast('ok', `Scaffolded Universe "${res.universe.manifest.title}" (${cleanId}).`);
    } catch (err) {
      setWizardErr(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingUniverse(false);
    }
  };

  const handleRunChecks = async () => {
    setRunningChecks(true);
    try {
      const res = await runRepoChecks();
      setChecksModal(res);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRunningChecks(false);
    }
  };

  const handleSwitchUniverse = (nextId: string) => {
    if (
      anyDirty &&
      !window.confirm(
        'You have unsaved edits in the current Universe. Switch anyway?',
      )
    ) {
      return;
    }
    setActiveUniverseId(nextId);
    setDirtyManifest(false);
    setDirtyTheme(false);
    setDirtyGlossary(false);
    setDirtyUniverseCards(false);
    setDirtyDecks(false);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[#060811] text-sm font-bold text-amber-300">
        Loading Unified Universe Studio…
      </div>
    );
  }

  if (loadError || !activeUniverse) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#060811] p-6 text-center">
        <p className="text-sm font-bold text-rose-300">
          Failed to load workspace: {loadError ?? 'No Universes discovered.'}
        </p>
        <button
          type="button"
          onClick={() => void loadWorkspace()}
          className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-black text-slate-950"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#060811] text-slate-100">
      {/* === TOP BAR: BRAND + UNIVERSE SWITCHER + SAVE + RUN CHECKS === */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-amber-500/25 bg-[#090d19] px-4 py-2.5 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-400/60 bg-amber-500/15 text-sm font-black text-amber-300">
              ◈
            </span>
            <div>
              <div className="text-xs font-black uppercase tracking-[0.2em] text-amber-300">
                YINY Unified Universe Studio
              </div>
              <div className="text-[10px] text-slate-400">
                Local Dev Workbench • 127.0.0.1:5179
              </div>
            </div>
          </div>

          <div className="h-6 w-[1px] bg-slate-800" />

          {/* Universe Switcher */}
          <div className="flex items-center gap-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Universe:
            </label>
            <select
              value={activeUniverse.manifest.id}
              onChange={(e) => handleSwitchUniverse(e.target.value)}
              className="rounded-lg border border-amber-500/40 bg-slate-950 px-2.5 py-1 text-xs font-extrabold text-amber-100 focus:border-amber-400 focus:outline-none"
            >
              {universes.map((u) => (
                <option key={u.manifest.id} value={u.manifest.id}>
                  {u.manifest.title} ({u.manifest.id})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setWizardSourceId(activeUniverse.manifest.id);
                setWizardErr(null);
                setWizardOpen(true);
              }}
              className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs font-extrabold text-amber-200 hover:bg-amber-500/25"
            >
              + New Universe
            </button>
          </div>
        </div>

        {/* Save Status & Actions */}
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${
              anyDirty
                ? 'border-amber-400/60 bg-amber-950/50 text-amber-200'
                : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
            }`}
          >
            {anyDirty ? '● Unsaved Changes' : '✓ Synced to Disk'}
          </span>
          <button
            type="button"
            disabled={!anyDirty || saving}
            onClick={() => void handleSaveAll()}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            {saving ? 'Saving…' : 'Save All'}
          </button>
          <button
            type="button"
            disabled={runningChecks}
            onClick={() => void handleRunChecks()}
            className="rounded-lg border border-sky-400/50 bg-sky-950/50 px-3 py-1.5 text-xs font-extrabold text-sky-200 hover:bg-sky-900/50 disabled:opacity-50"
          >
            {runningChecks ? 'Running Checks…' : '✓ Run Checks'}
          </button>
        </div>
      </header>

      {/* === DATE & STORY ACCESS SIMULATOR BAR === */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#070a14] px-4 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-black uppercase tracking-wider text-violet-300">
            Access Simulator:
          </span>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span>Date</span>
            <input
              type="date"
              value={simDate}
              onChange={(e) => setSimDate(e.target.value)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-100"
            />
          </label>

          <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-amber-200">
            <input
              type="checkbox"
              checked={simSandboxUnlockAll}
              onChange={(e) => setSimSandboxUnlockAll(e.target.checked)}
              className="accent-amber-400"
            />
            Sandbox Unlock-All
          </label>

          {storyFlags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-slate-500">Flags:</span>
              {storyFlags.map((flag) => {
                const active = simFlags.includes(flag.id);
                return (
                  <button
                    key={flag.id}
                    type="button"
                    onClick={() =>
                      setSimFlags((prev) =>
                        prev.includes(flag.id)
                          ? prev.filter((id) => id !== flag.id)
                          : [...prev, flag.id],
                      )
                    }
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      active
                        ? 'border-violet-400 bg-violet-600/35 text-violet-100'
                        : 'border-slate-800 bg-slate-900 text-slate-400'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {flag.id}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-slate-400">
            Selected:{' '}
            <strong
              className={
                selectedAccessPreview.accessible ? 'text-emerald-300' : 'text-rose-300'
              }
            >
              {selectedAccessPreview.reason}
            </strong>
          </span>
          <span className="text-slate-700">|</span>
          <span className="text-slate-400">
            Would Launch:{' '}
            <strong className="text-amber-200">
              {activeLaunchWinner ? activeLaunchWinner.title : '—'}
            </strong>
          </span>
        </div>
      </div>

      {/* === 6-TAB NAVIGATION BAR === */}
      <nav className="flex shrink-0 items-center gap-1 border-b border-amber-500/20 bg-[#080c17] px-4 pt-2">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-t-lg border-x border-t px-3.5 py-2 text-xs font-extrabold transition ${
                active
                  ? 'border-amber-500/40 bg-[#0d1324] text-amber-200'
                  : 'border-transparent bg-transparent text-slate-400 hover:bg-slate-900/50 hover:text-slate-200'
              }`}
            >
              <span className="mr-1.5">{tab.icon}</span>
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* === ACTIVE TAB CONTENT === */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTab === 'identity' && (
          <IdentityTab
            manifest={activeUniverse.manifest}
            allUniverseIds={universes.map((u) => ({
              id: u.manifest.id,
              title: u.manifest.title,
            }))}
            sharedCards={sharedCards}
            storyFlags={storyFlags}
            accessPreview={selectedAccessPreview}
            isActiveLaunchWinner={activeLaunchWinner?.id === activeUniverse.manifest.id}
            onChangeManifest={(next) => {
              patchActiveUniverse((u) => ({ ...u, manifest: next }));
              setDirtyManifest(true);
            }}
            onSaveManifest={() => void saveUniverseSlice(['manifest'])}
            savingManifest={saving}
            dirtyManifest={dirtyManifest}
            onChangeStoryFlags={(next) => {
              setStoryFlags(next);
              setDirtyStoryFlags(true);
            }}
            onSaveStoryFlags={() => void handleSaveStoryFlags()}
            savingStoryFlags={saving}
            dirtyStoryFlags={dirtyStoryFlags}
          />
        )}

        {activeTab === 'theme' && (
          <ThemeTab
            universeId={activeUniverse.manifest.id}
            universeTitle={activeUniverse.manifest.title}
            theme={activeUniverse.theme}
            glossary={activeUniverse.glossary}
            onChangeTheme={(next) => {
              patchActiveUniverse((u) => ({ ...u, theme: next }));
              setDirtyTheme(true);
            }}
            onChangeAffinityColor={(idx: AffinityIndex, color: string) => {
              patchActiveUniverse((u) => {
                const nextAffinities = u.glossary.affinities.map((a, i) =>
                  i === idx ? { ...a, color } : a,
                ) as UniverseGlossary['affinities'];
                return { ...u, glossary: { ...u.glossary, affinities: nextAffinities } };
              });
              setDirtyGlossary(true);
            }}
            onSaveTheme={() =>
              void saveUniverseSlice(dirtyGlossary ? ['theme', 'glossary'] : ['theme'])
            }
            savingTheme={saving}
            dirtyTheme={dirtyTheme || dirtyGlossary}
            onRefreshWorkspace={refreshArtFiles}
          />
        )}

        {activeTab === 'glossary' && (
          <GlossaryTab
            glossary={activeUniverse.glossary}
            effects={effects}
            universeCards={activeUniverse.cards}
            onChangeGlossary={(next) => {
              patchActiveUniverse((u) => ({ ...u, glossary: next }));
              setDirtyGlossary(true);
            }}
            onSaveGlossary={() => void saveUniverseSlice(['glossary'])}
            savingGlossary={saving}
            dirtyGlossary={dirtyGlossary}
          />
        )}

        {activeTab === 'effects' && (
          <EffectsTab
            activeUniverseId={activeUniverse.manifest.id}
            activeGlossary={activeUniverse.glossary}
            allUniverses={universes}
            sharedCards={sharedCards}
            effects={effects}
            selectedEffectId={selectedEffectId}
            onSelectEffect={setSelectedEffectId}
            onUpdateEffect={(eff) => {
              setEffects((prev) => ({ ...prev, [eff.id]: eff }));
              setDirtyEffects(true);
            }}
            onCreateEffect={(eff) => {
              setEffects((prev) => ({ ...prev, [eff.id]: eff }));
              setSelectedEffectId(eff.id);
              setDirtyEffects(true);
            }}
            onDeleteEffect={(id) => {
              setEffects((prev) => {
                const next = { ...prev };
                delete next[id];
                return next;
              });
              setDirtyEffects(true);
            }}
            onSaveEffects={() => void handleSaveEffects()}
            savingEffects={saving}
            dirtyEffects={dirtyEffects}
            onJumpToCard={(cardId, uniId) => {
              if (uniId && uniId !== activeUniverse.manifest.id) {
                setActiveUniverseId(uniId);
              }
              setSelectedCardId(cardId);
              setActiveTab('cards');
            }}
          />
        )}

        {activeTab === 'cards' && (
          <CardsTab
            activeUniverse={activeUniverse}
            allUniverses={universes}
            sharedCards={sharedCards}
            sharedArtFiles={sharedArtFiles}
            effects={effects}
            selectedCardId={selectedCardId}
            onSelectCard={setSelectedCardId}
            onUpdateUniverseCard={(card) => {
              patchActiveUniverse((u) => ({
                ...u,
                cards: u.cards.map((c) => (c.id === card.id ? card : c)),
              }));
              setDirtyUniverseCards(true);
            }}
            onCreateUniverseCard={(card) => {
              patchActiveUniverse((u) => ({
                ...u,
                cards: [...u.cards, card],
              }));
              setSelectedCardId(card.id);
              setDirtyUniverseCards(true);
            }}
            onDeleteUniverseCard={(id) => {
              patchActiveUniverse((u) => ({
                ...u,
                cards: u.cards.filter((c) => c.id !== id),
              }));
              setDirtyUniverseCards(true);
            }}
            onUpdateSharedCard={(card) => {
              setSharedCards((prev) => prev.map((c) => (c.id === card.id ? card : c)));
              setDirtySharedCards(true);
            }}
            onCreateSharedCard={(card) => {
              setSharedCards((prev) => [...prev, card]);
              setSelectedCardId(card.id);
              setDirtySharedCards(true);
            }}
            onDeleteSharedCard={(id) => {
              setSharedCards((prev) => prev.filter((c) => c.id !== id));
              setDirtySharedCards(true);
            }}
            onPromoteToShared={(cardId) => {
              const target = activeUniverse.cards.find((c) => c.id === cardId);
              if (!target) return;
              const promoted: CardDefinition = { ...target, scope: 'SHARED' };
              delete promoted.universeId;
              patchActiveUniverse((u) => ({
                ...u,
                cards: u.cards.filter((c) => c.id !== cardId),
              }));
              setSharedCards((prev) => [...prev, promoted]);
              setDirtyUniverseCards(true);
              setDirtySharedCards(true);
              showToast('ok', `Promoted "${target.name}" (${cardId}) to Shared Pool.`);
            }}
            onForkSharedToUniverse={(cardId) => {
              const target = sharedCards.find((c) => c.id === cardId);
              if (!target) return;
              const prefix = activeUniverse.manifest.id
                .split('-')
                .map((w) => w[0] ?? 'U')
                .join('')
                .toUpperCase()
                .slice(0, 3);
              let n = activeUniverse.cards.length + 1;
              let nextId = `${prefix}-${String(n).padStart(2, '0')}`;
              while (
                activeUniverse.cards.some((c) => c.id === nextId) ||
                sharedCards.some((c) => c.id === nextId)
              ) {
                n += 1;
                nextId = `${prefix}-${String(n).padStart(2, '0')}`;
              }
              const forked: CardDefinition = {
                ...structuredClone(target),
                id: nextId,
                printIds: [nextId],
                scope: 'UNIVERSE',
                universeId: activeUniverse.manifest.id,
                name: `${target.name} (${activeUniverse.manifest.title})`,
              };
              patchActiveUniverse((u) => ({
                ...u,
                cards: [...u.cards, forked],
              }));
              setSelectedCardId(nextId);
              setDirtyUniverseCards(true);
              showToast('ok', `Forked "${target.name}" into "${activeUniverse.manifest.id}" as ${nextId}.`);
            }}
            onUpdateSkinOverride={(cardId, override: UniverseCardSkinOverride | null) => {
              patchActiveUniverse((u) => {
                const nextOverrides = { ...(u.manifest.skinOverrides ?? {}) };
                if (override) nextOverrides[cardId] = override;
                else delete nextOverrides[cardId];
                return {
                  ...u,
                  manifest: {
                    ...u.manifest,
                    skinOverrides:
                      Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
                  },
                };
              });
              setDirtyManifest(true);
            }}
            onSaveCards={() => void handleSaveCardsAndSkins()}
            savingCards={saving}
            dirtyCards={dirtyUniverseCards || dirtySharedCards || dirtyManifest}
            onJumpToEffect={(effId) => {
              setSelectedEffectId(effId);
              setActiveTab('effects');
            }}
            onRefreshWorkspace={refreshArtFiles}
          />
        )}

        {activeTab === 'decks' && (
          <DecksTab
            activeUniverse={activeUniverse}
            sharedCards={sharedCards}
            effects={effects}
            onChangeDecks={(next) => {
              patchActiveUniverse((u) => ({ ...u, decks: next }));
              setDirtyDecks(true);
            }}
            onSaveDecks={() => saveUniverseSlice(['decks'])}
            savingDecks={saving}
            dirtyDecks={dirtyDecks}
          />
        )}
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 rounded-xl border px-4 py-2.5 text-xs font-extrabold shadow-2xl ${
            toast.kind === 'ok'
              ? 'border-emerald-400/60 bg-emerald-950/95 text-emerald-100'
              : 'border-rose-500/60 bg-rose-950/95 text-rose-100'
          }`}
        >
          {toast.kind === 'ok' ? '✓ ' : '✕ '}
          {toast.message}
        </div>
      )}

      {/* + New Universe Wizard Modal */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-amber-500/40 bg-[#0b1020] p-5 shadow-2xl">
            <h3 className="text-sm font-black uppercase tracking-wider text-amber-300">
              + New Universe Wizard
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Scaffolds <code>src/data/universes/&lt;id&gt;/</code> (5 JSON files) and{' '}
              <code>public/universes/&lt;id&gt;/art/</code>. Auto-discovered immediately!
            </p>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['BLANK', 'Blank', 'Empty cards & decks'],
                    ['CLONE', 'Clone Existing', 'Full copy with new IDs'],
                    ['CLONE_RESKIN', 'Clone as Reskin', 'Balanced decks, clear art'],
                  ] as const
                ).map(([m, label, desc]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setWizardMode(m)}
                    className={`rounded-lg border p-2.5 text-left ${
                      wizardMode === m
                        ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400'
                    }`}
                  >
                    <div className="font-extrabold">{label}</div>
                    <div className="mt-0.5 text-[10px] text-slate-400">{desc}</div>
                  </button>
                ))}
              </div>

              {wizardMode !== 'BLANK' && (
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Source Universe
                  </span>
                  <select
                    value={wizardSourceId}
                    onChange={(e) => setWizardSourceId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  >
                    {universes.map((u) => (
                      <option key={u.manifest.id} value={u.manifest.id}>
                        {u.manifest.title} ({u.manifest.id})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Universe Slug ID
                  </span>
                  <input
                    type="text"
                    value={wizardId}
                    onChange={(e) => setWizardId(e.target.value)}
                    placeholder="winter-eve"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-amber-100"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    Display Title
                  </span>
                  <input
                    type="text"
                    value={wizardTitle}
                    onChange={(e) => setWizardTitle(e.target.value)}
                    placeholder="Winter Eve"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  Tagline (Optional)
                </span>
                <input
                  type="text"
                  value={wizardTagline}
                  onChange={(e) => setWizardTagline(e.target.value)}
                  placeholder="Seasonal frost & hearth showdown."
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                />
              </label>

              {wizardErr && <p className="font-semibold text-rose-300">{wizardErr}</p>}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingUniverse}
                onClick={() => void handleCreateUniverse()}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {creatingUniverse ? 'Scaffolding…' : 'Create Universe'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Repo Checks Output Modal */}
      {checksModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-amber-500/40 bg-[#0b1020] p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black uppercase tracking-wider text-amber-300">
                Repository Verification Checks —{' '}
                <span className={checksModal.ok ? 'text-emerald-300' : 'text-rose-300'}>
                  {checksModal.ok ? 'ALL PASSED' : 'FAILED'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setChecksModal(null)}
                className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-bold text-slate-300"
              >
                Close
              </button>
            </div>

            <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
              {(
                [
                  ['Root Typecheck (npm run typecheck)', checksModal.typecheck],
                  ['Studio Typecheck (tools/yiny-studio)', checksModal.studioTypecheck],
                  ['Vitest Suite (npm run test)', checksModal.test],
                ] as const
              ).map(([title, res]) => (
                <div
                  key={title}
                  className={`rounded-xl border p-3 ${
                    res.ok
                      ? 'border-emerald-500/40 bg-emerald-950/25'
                      : 'border-rose-500/50 bg-rose-950/30'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>{title}</span>
                    <span className={res.ok ? 'text-emerald-300' : 'text-rose-300'}>
                      {res.ok ? '✓ PASS' : `✕ FAIL (exit ${res.code})`}
                    </span>
                  </div>
                  {res.output && (
                    <pre className="mt-2 max-h-40 overflow-auto rounded bg-slate-950/90 p-2 font-mono text-[10px] text-slate-300">
                      {res.output}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useMemo } from 'react';
import {
  ALL_AFFINITY_INDICES,
  ALL_TAG_INDICES,
  type AffinityIndex,
  type CardDefinition,
  type EffectDefinition,
  type TagIndex,
  type UniverseGlossary,
  type UniverseGlossaryVerbs,
} from '../../../../src/data/types';
import {
  UNIVERSAL_CATEGORY_LABELS,
  UNIVERSAL_TRIGGER_LABELS,
  UNIVERSAL_ZONE_LABELS,
  generateEffectText,
} from '../../../../src/engine/effectText';

interface GlossaryTabProps {
  glossary: UniverseGlossary;
  effects: Record<string, EffectDefinition>;
  universeCards: CardDefinition[];
  onChangeGlossary: (next: UniverseGlossary) => void;
  onSaveGlossary: () => void;
  savingGlossary: boolean;
  dirtyGlossary: boolean;
}

const VERB_FIELDS: Array<{
  key: keyof UniverseGlossaryVerbs;
  label: string;
  placeholder: string;
}> = [
  { key: 'deploy', label: 'Deploy (Standard Summon)', placeholder: 'Deploy' },
  { key: 'conceal', label: 'Conceal (Face-down Defense)', placeholder: 'Conceal' },
  { key: 'promote', label: 'Promote (Tribute Summon)', placeholder: 'Promote' },
  { key: 'rankUp', label: 'Rank Up (Special Summon)', placeholder: 'Rank Up' },
  { key: 'evolve', label: 'Evolve (Fusion Summon)', placeholder: 'Evolve' },
  { key: 'destroy', label: 'Destroy (lowercase verb)', placeholder: 'destroy' },
  { key: 'exile', label: 'Exile (lowercase verb)', placeholder: 'exile' },
];

const STRESS_FALLBACK_TEMPLATES: Array<{ label: string; effect: EffectDefinition }> = [
  {
    label: 'Blind Opponent Discard',
    effect: {
      id: 'STRESS_BLIND_DISCARD',
      name: 'Mind Siphon',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'DISCARD', count: 1, discardMode: 'OPPONENT_BLIND' }],
      aiMeta: { role: 'DISCARD', priority: 70 },
    },
  },
  {
    label: 'Revealed Opponent Discard',
    effect: {
      id: 'STRESS_REVEALED_DISCARD',
      name: 'True Sight Seizure',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'DISCARD', count: 1, discardMode: 'OPPONENT_REVEALED' }],
      aiMeta: { role: 'DISCARD', priority: 75 },
    },
  },
  {
    label: 'Exile to Void',
    effect: {
      id: 'STRESS_EXILE',
      name: 'Rift Banishment',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'EXILE_TO_VOID', target: 'ENEMY_UNIT', faceUpOnly: true }],
      aiMeta: { role: 'REMOVAL', priority: 85 },
    },
  },
  {
    label: 'Return Unit to Hand (ER-07)',
    effect: {
      id: 'STRESS_RETURN_UNIT',
      name: 'Tempest Recall',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'RETURN_TO_HAND', target: 'ENEMY_UNIT', faceUpOnly: true }],
      aiMeta: { role: 'REMOVAL', priority: 80 },
    },
  },
  {
    label: 'Change Stance (ER-08)',
    effect: {
      id: 'STRESS_CHANGE_STANCE',
      name: 'Tactical Pivot',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'CHANGE_STANCE', target: 'ENEMY_UNIT', toStance: 'TOGGLE', faceUpOnly: true }],
      aiMeta: { role: 'UTILITY', priority: 68 },
    },
  },
  {
    label: 'Force Conceal (ER-50)',
    effect: {
      id: 'STRESS_FORCE_CONCEAL',
      name: 'Veil of Eclipse',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [{ action: 'FORCE_CONCEAL', target: 'ANY_FACE_UP_UNIT' }],
      aiMeta: { role: 'UTILITY', priority: 74 },
    },
  },
  {
    label: 'Aura Lock — Discard Seal (ER-59)',
    effect: {
      id: 'STRESS_AURA_LOCK',
      name: 'Sanctum of Silence',
      mode: 'BLOCK',
      trigger: 'DIVINE_INTERVENTION',
      hardOncePerTurn: false,
      steps: [{ action: 'AURA_LOCK', mode: 'LOCK_DISCARD' }],
      aiMeta: { role: 'TERRAIN', priority: 82 },
    },
  },
  {
    label: 'Search Reserve (ER-21)',
    effect: {
      id: 'STRESS_SEARCH_RESERVE',
      name: 'Vanguard Muster',
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      steps: [
        {
          action: 'SEARCH_RESERVE',
          count: 1,
          unitOnly: true,
          maxLevel: 4,
          affinityIndices: [0],
          tagIndices: [0],
        },
      ],
      aiMeta: { role: 'DRAW', priority: 80 },
    },
  },
];

export function GlossaryTab({
  glossary,
  effects,
  universeCards,
  onChangeGlossary,
  onSaveGlossary,
  savingGlossary,
  dirtyGlossary,
}: GlossaryTabProps) {
  const updateAffinity = (
    idx: AffinityIndex,
    patch: Partial<UniverseGlossary['affinities'][number]>,
  ) => {
    const nextAffinities = glossary.affinities.map((a, i) =>
      i === idx ? { ...a, ...patch } : a,
    ) as UniverseGlossary['affinities'];
    onChangeGlossary({ ...glossary, affinities: nextAffinities });
  };

  const updateTag = (
    idx: TagIndex,
    patch: Partial<UniverseGlossary['tags'][number]>,
  ) => {
    const nextTags = glossary.tags.map((t, i) =>
      i === idx ? { ...t, ...patch } : t,
    ) as UniverseGlossary['tags'];
    onChangeGlossary({ ...glossary, tags: nextTags });
  };

  const updateCategory = (
    key: keyof UniverseGlossary['categories'],
    value: string,
  ) => {
    onChangeGlossary({
      ...glossary,
      categories: { ...glossary.categories, [key]: value },
    });
  };

  const updateSubtype = (
    key: keyof UniverseGlossary['subtypes'],
    value: string,
  ) => {
    onChangeGlossary({
      ...glossary,
      subtypes: { ...glossary.subtypes, [key]: value },
    });
  };

  const updateVerb = (key: keyof UniverseGlossaryVerbs, value: string) => {
    const nextVerbs: UniverseGlossaryVerbs = { ...(glossary.verbs ?? {}) };
    if (value.trim()) nextVerbs[key] = value;
    else delete nextVerbs[key];
    onChangeGlossary({ ...glossary, verbs: nextVerbs });
  };

  const stressTests = useMemo(() => {
    const cardLookup = new Map(universeCards.map((c) => [c.id, c]));
    const firstEvo = universeCards.find((c) => c.category === 'Evolved Unit');
    const resolveMaterialName = (id: string) => cardLookup.get(id)?.name ?? id;

    const findByAction = (
      predicate: (eff: EffectDefinition) => boolean,
    ): EffectDefinition | undefined => Object.values(effects).find(predicate);

    const rows: Array<{ label: string; effectId: string; text: string }> = [];

    const bounce =
      effects.TEMPEST_HERALD_DEPLOY ??
      findByAction((e) => e.steps.some((s) => s.action === 'RETURN_TO_HAND'));
    if (bounce) {
      rows.push({
        label: 'Bounce / Return to Hand',
        effectId: bounce.id,
        text: generateEffectText(bounce, undefined, glossary),
      });
    }

    const blindDiscard =
      findByAction((e) =>
        e.steps.some((s) => s.action === 'DISCARD' && s.discardMode === 'OPPONENT_BLIND'),
      ) ?? STRESS_FALLBACK_TEMPLATES[0].effect;
    rows.push({
      label: 'Blind Opponent Discard',
      effectId: blindDiscard.id,
      text: generateEffectText(blindDiscard, undefined, glossary),
    });

    const revealedDiscard =
      findByAction((e) =>
        e.steps.some((s) => s.action === 'DISCARD' && s.discardMode === 'OPPONENT_REVEALED'),
      ) ?? STRESS_FALLBACK_TEMPLATES[1].effect;
    rows.push({
      label: 'Revealed Opponent Discard',
      effectId: revealedDiscard.id,
      text: generateEffectText(revealedDiscard, undefined, glossary),
    });

    const exile =
      findByAction((e) => e.steps.some((s) => s.action === 'EXILE_TO_VOID')) ??
      STRESS_FALLBACK_TEMPLATES[2].effect;
    rows.push({
      label: 'Exile to Void',
      effectId: exile.id,
      text: generateEffectText(exile, undefined, glossary),
    });

    const onExit =
      effects.RIPTIDE_STALKER_FALLEN ??
      findByAction((e) => e.trigger === 'ON_FALLEN');
    if (onExit) {
      rows.push({
        label: 'On Exit Trigger',
        effectId: onExit.id,
        text: generateEffectText(onExit, undefined, glossary),
      });
    }

    const relic =
      effects.RUNED_TOWER_SHIELD ?? findByAction((e) => e.trigger === 'RELIC');
    if (relic) {
      rows.push({
        label: 'Relic / Equip Buff',
        effectId: relic.id,
        text: generateEffectText(relic, undefined, glossary),
      });
    }

    const counter =
      effects.AEGIS_REBUTTAL ?? findByAction((e) => e.trigger === 'COUNTER');
    if (counter) {
      rows.push({
        label: 'Counter Trap Negate',
        effectId: counter.id,
        text: generateEffectText(counter, undefined, glossary),
      });
    }

    const evolveSpell =
      effects.RITE_OF_CONVERGENCE ??
      findByAction((e) => e.steps.some((s) => s.action === 'EVOLVE_SUMMON'));
    if (evolveSpell) {
      rows.push({
        label: 'Evolution Summon',
        effectId: evolveSpell.id,
        text: generateEffectText(evolveSpell, undefined, glossary),
      });
    }

    const evoEffect =
      (firstEvo?.effectId ? effects[firstEvo.effectId] : undefined) ??
      effects.TIDEBREAKER_COLOSSUS_ONGOING;
    if (evoEffect) {
      rows.push({
        label: 'Evolved Unit Materials + Effect',
        effectId: evoEffect.id,
        text: generateEffectText(
          evoEffect,
          {
            category: 'Evolved Unit',
            materials:
              firstEvo && firstEvo.category === 'Evolved Unit'
                ? firstEvo.materials.map(resolveMaterialName)
                : ['Material A', 'Material B'],
          },
          glossary,
        ),
      });
    }

    // Backlog grammar templates (RETURN_TO_HAND, CHANGE_STANCE, FORCE_CONCEAL, AURA_LOCK, SEARCH_RESERVE)
    for (const tpl of STRESS_FALLBACK_TEMPLATES.slice(3)) {
      rows.push({
        label: tpl.label,
        effectId: tpl.effect.id,
        text: generateEffectText(tpl.effect, undefined, glossary),
      });
    }

    return rows;
  }, [effects, glossary, universeCards]);

  return (
    <div className="grid h-full grid-cols-[1.15fr_1fr] gap-4 overflow-hidden p-4">
      {/* Left Column: Glossary Editors */}
      <div className="flex flex-col gap-3.5 overflow-y-auto pr-1">
        {/* Header + Save */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-amber-300">
                4 Affinities (Combat Cycle: 0 &gt; 1 &gt; 2 &gt; 3 &gt; 0)
              </h2>
              <p className="text-xs text-slate-400">
                Stored in <code className="text-amber-200">glossary.json</code>. Rules text updates
                instantly in the Grammar Stress-Test panel, and these 4 Affinity hex colors directly
                drive <strong className="text-slate-200">Option 2 Unit outer borders</strong> in both
                live battle and Studio (synced with <code className="text-amber-200">ThemeTab</code>).
              </p>
            </div>
            <button
              type="button"
              onClick={onSaveGlossary}
              disabled={savingGlossary}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
                dirtyGlossary
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'border border-amber-500/35 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
              }`}
            >
              {savingGlossary
                ? 'Saving...'
                : dirtyGlossary
                  ? 'Save Glossary *'
                  : 'Save Glossary'}
            </button>
          </div>

          <div className="space-y-2">
            {ALL_AFFINITY_INDICES.map((idx) => {
              const entry = glossary.affinities[idx];
              return (
                <div
                  key={idx}
                  className="grid grid-cols-[36px_1fr_1fr_92px_92px] items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2"
                >
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black text-slate-950"
                    style={{ backgroundColor: entry.color }}
                  >
                    {idx}
                  </span>
                  <input
                    type="text"
                    value={entry.label}
                    onChange={(e) => updateAffinity(idx, { label: e.target.value })}
                    placeholder="Label"
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-100"
                  />
                  <input
                    type="text"
                    value={entry.key}
                    onChange={(e) => updateAffinity(idx, { key: e.target.value })}
                    placeholder="key"
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-300"
                  />
                  <input
                    type="text"
                    value={entry.iconKey}
                    onChange={(e) => updateAffinity(idx, { iconKey: e.target.value })}
                    placeholder="iconKey"
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300"
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(entry.color) ? entry.color : '#38bdf8'}
                      onChange={(e) => updateAffinity(idx, { color: e.target.value })}
                      className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-transparent"
                    />
                    <span className="font-mono text-[10px] text-slate-400">
                      {entry.color.slice(0, 7)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5 Faction Tags */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <h3 className="mb-2.5 text-xs font-black uppercase tracking-wider text-amber-300">
            5 Faction Tags (Indices 0–4)
          </h3>
          <div className="grid grid-cols-5 gap-2">
            {ALL_TAG_INDICES.map((idx) => {
              const tag = glossary.tags[idx];
              return (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-2"
                >
                  <div className="text-[10px] font-bold text-slate-500">Tag [{idx}]</div>
                  <input
                    type="text"
                    value={tag.label}
                    onChange={(e) => updateTag(idx, { label: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-100"
                  />
                  <input
                    type="text"
                    value={tag.key}
                    onChange={(e) => updateTag(idx, { key: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-800 bg-slate-900/70 px-2 py-0.5 font-mono text-[10px] text-slate-400"
                  />
                </div>
              );
            })}
          </div>
        </section>

        {/* Categories, Subtypes & Player Title */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <h3 className="mb-2.5 text-xs font-black uppercase tracking-wider text-amber-300">
            Category, Subtype &amp; Player Title Flavor
          </h3>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['normalUnit', 'Normal Unit'],
                ['specialUnit', 'Special Unit'],
                ['evolvedUnit', 'Evolved Unit'],
                ['spell', 'Spell'],
                ['field', 'Field (Locked Default)'],
                ['trap', 'Trap'],
              ] as Array<[keyof UniverseGlossary['categories'], string]>
            ).map(([key, label]) => (
              <label key={key} className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {label}
                </span>
                <input
                  type="text"
                  value={glossary.categories[key]}
                  onChange={(e) => updateCategory(key, e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                />
              </label>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-800/80 pt-3">
            {(
              [
                ['instant', 'Instant'],
                ['relic', 'Relic / Gear'],
                ['aura', 'Aura'],
                ['snare', 'Snare'],
                ['counter', 'Counter'],
              ] as Array<[keyof UniverseGlossary['subtypes'], string]>
            ).map(([key, label]) => (
              <label key={key} className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {label}
                </span>
                <input
                  type="text"
                  value={glossary.subtypes[key]}
                  onChange={(e) => updateSubtype(key, e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                />
              </label>
            ))}

            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Player Title (Optional)
              </span>
              <input
                type="text"
                value={glossary.playerTitle ?? ''}
                onChange={(e) =>
                  onChangeGlossary({
                    ...glossary,
                    playerTitle: e.target.value || undefined,
                  })
                }
                placeholder="Commander / Duelist"
                className="mt-0.5 w-full rounded border border-amber-500/40 bg-slate-950 px-2 py-1 text-xs text-amber-100"
              />
            </label>
          </div>
        </section>

        {/* Action Verb Overrides */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <h3 className="mb-2.5 text-xs font-black uppercase tracking-wider text-amber-300">
            Optional Action Verb Overrides
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {VERB_FIELDS.map(({ key, label, placeholder }) => (
              <label key={key} className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {label}
                </span>
                <input
                  type="text"
                  value={glossary.verbs?.[key] ?? ''}
                  onChange={(e) => updateVerb(key, e.target.value)}
                  placeholder={placeholder}
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                />
              </label>
            ))}
          </div>
        </section>
      </div>

      {/* Right Column: Locked Universal Vocabulary + Live Grammar Stress-Test */}
      <div className="flex flex-col gap-3.5 overflow-hidden">
        {/* Read-Only Universal Rules Reference */}
        <section className="rounded-xl border border-sky-500/30 bg-[#08101e] p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-sky-300">
              Locked Universal Vocabulary (Read-Only)
            </h3>
            <span className="rounded-full border border-sky-500/40 bg-sky-950/60 px-2 py-0.5 text-[10px] font-extrabold text-sky-200">
              Engine-Invariant
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            These zones, triggers, and combat terms stay identical across every Universe so players
            never relearn core YINY mechanics.
          </p>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {Object.values(UNIVERSAL_ZONE_LABELS).map((z) => (
              <span
                key={z}
                className="rounded border border-slate-700 bg-slate-900/90 px-2 py-0.5 text-[10px] font-bold text-slate-200"
              >
                {z}
              </span>
            ))}
            <span className="rounded border border-teal-500/40 bg-teal-950/50 px-2 py-0.5 text-[10px] font-bold text-teal-200">
              Category: {UNIVERSAL_CATEGORY_LABELS.field}
            </span>
            <span className="rounded border border-amber-500/40 bg-amber-950/50 px-2 py-0.5 text-[10px] font-bold text-amber-200">
              Trigger: {UNIVERSAL_TRIGGER_LABELS.ON_FALLEN}
            </span>
            <span className="rounded border border-slate-700 bg-slate-900/90 px-2 py-0.5 text-[10px] font-bold text-slate-300">
              HP / ATK / DEF • Break / Fortify / Open Flank
            </span>
          </div>
        </section>

        {/* Live Grammar Stress-Test Panel */}
        <section className="flex flex-1 flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-300">
                Live Grammar Stress-Test ({stressTests.length} Templates)
              </h3>
              <p className="text-[11px] text-slate-400">
                Renders real global <code className="text-amber-200">effects.json</code> templates
                through <code className="text-amber-200">generateEffectText()</code> as you type.
              </p>
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto pr-1">
            {stressTests.map((row) => (
              <div
                key={`${row.label}-${row.effectId}`}
                className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-amber-200">{row.label}</span>
                  <span className="font-mono text-[10px] text-slate-500">{row.effectId}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-100">{row.text}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

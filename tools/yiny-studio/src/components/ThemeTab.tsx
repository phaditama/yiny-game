import { useRef, useState } from 'react';
import {
  ALL_AFFINITY_INDICES,
  affinityIndexToElement,
  type AffinityIndex,
  type AmbientFxType,
  type CardCategory,
  type UniverseGlossary,
  type UniverseTheme,
} from '../../../../src/data/types';
import {
  CompassSigil,
  ElementIcon,
  LevelCrest,
  ShieldIcon,
  SubtypeIcon,
  SwordIcon,
} from '../../../../src/ui/components/CardIcons';
import { deleteUniverseArtOnDisk, uploadUniverseArtToDisk } from '../api';

interface ThemeTabProps {
  universeId: string;
  universeTitle: string;
  theme: UniverseTheme;
  glossary: UniverseGlossary;
  onChangeTheme: (next: UniverseTheme) => void;
  onChangeAffinityColor: (index: AffinityIndex, color: string) => void;
  onSaveTheme: () => void;
  savingTheme: boolean;
  dirtyTheme: boolean;
  onRefreshWorkspace: () => Promise<void>;
}

const AMBIENT_FX_OPTIONS: Array<{ value: AmbientFxType; label: string }> = [
  { value: 'NONE', label: 'None (Clean Nexus)' },
  { value: 'EMBERS', label: 'Embers (Warm Drift)' },
  { value: 'SNOW_DRIFT', label: 'Snow Drift' },
  { value: 'CHALK_DUST', label: 'Chalk Dust' },
  { value: 'STARFIELD', label: 'Starfield' },
];

const FRAME_ACCENT_KEYS: Array<{
  key: keyof UniverseTheme['frameAccents'];
  label: string;
}> = [
  { key: 'normalUnit', label: 'Normal Unit' },
  { key: 'specialUnit', label: 'Special Unit' },
  { key: 'evolvedUnit', label: 'Evolved Unit' },
  { key: 'spell', label: 'Spell' },
  { key: 'field', label: 'Field' },
  { key: 'trap', label: 'Trap' },
];

const PARTICLES = [
  { left: '12%', top: '76%', size: 4, dur: '6.5s', delay: '0s' },
  { left: '28%', top: '24%', size: 3, dur: '7.4s', delay: '-2.1s' },
  { left: '46%', top: '66%', size: 4, dur: '6.8s', delay: '-1.3s' },
  { left: '63%', top: '38%', size: 3, dur: '8.1s', delay: '-3.5s' },
  { left: '81%', top: '72%', size: 4, dur: '7.0s', delay: '-0.8s' },
  { left: '36%', top: '82%', size: 3, dur: '6.2s', delay: '-4.0s' },
  { left: '74%', top: '18%', size: 3, dur: '5.6s', delay: '-1.9s' },
  { left: '19%', top: '44%', size: 2.5, dur: '7.8s', delay: '-2.8s' },
];

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#0c1222';
  return (
    <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5">
      <span className="text-[11px] font-semibold text-slate-300">{label}</span>
      <div className="flex items-center gap-1.5">
        <input
          type="color"
          value={safeHex}
          onChange={(e) => onChange(e.target.value)}
          className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-transparent"
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-20 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
        />
      </div>
    </label>
  );
}

async function fileToEmblemWebp(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected image.'));
      el.src = url;
    });
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    const scale = Math.min(size / img.width, size / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    const dataUrl = canvas.toDataURL('image/webp', 0.85);
    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      throw new Error('Browser did not encode WebP emblem.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ThemeTab({
  universeId,
  universeTitle,
  theme,
  glossary,
  onChangeTheme,
  onChangeAffinityColor,
  onSaveTheme,
  savingTheme,
  dirtyTheme,
  onRefreshWorkspace,
}: ThemeTabProps) {
  const [previewFieldAura, setPreviewFieldAura] = useState<'NONE' | AffinityIndex>(0);
  const [uploadingEmblem, setUploadingEmblem] = useState(false);
  const [emblemError, setEmblemError] = useState<string | null>(null);
  const [emblemNonce, setEmblemNonce] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const patchTheme = (partial: Partial<UniverseTheme>) => {
    onChangeTheme({ ...theme, ...partial });
  };

  const handleEmblemFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadingEmblem(true);
    setEmblemError(null);
    try {
      const dataUrl = await fileToEmblemWebp(file);
      const res = await uploadUniverseArtToDisk(universeId, {
        kind: 'emblem',
        dataUrl,
      });
      patchTheme({ centerEmblemPath: res.imagePath });
      setEmblemNonce((n) => n + 1);
      await onRefreshWorkspace();
    } catch (err) {
      setEmblemError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingEmblem(false);
    }
  };

  const handleClearEmblem = async () => {
    setEmblemError(null);
    const next = { ...theme };
    delete next.centerEmblemPath;
    onChangeTheme(next);
    try {
      await deleteUniverseArtOnDisk(universeId, 'emblem.webp');
    } catch {
      // Ignore if already referenced until theme is saved or file does not exist
    }
  };

  const activeTerrainTint =
    previewFieldAura === 'NONE'
      ? null
      : theme.terrainTints[previewFieldAura] ?? 'rgba(14, 116, 144, 0.35)';

  return (
    <div className="grid h-full grid-cols-[1.15fr_1fr] gap-4 overflow-hidden p-4">
      {/* Left: Theme Controls */}
      <div className="flex flex-col gap-3.5 overflow-y-auto pr-1">
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-amber-300">
                Neutral Nexus Mat Palette
              </h2>
              <p className="text-xs text-slate-400">
                Atmosphere tokens injected into <code className="text-amber-200">--yiny-*</code> CSS
                variables from <code className="text-amber-200">theme.json</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={onSaveTheme}
              disabled={savingTheme}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
                dirtyTheme
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'border border-amber-500/35 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40'
              }`}
            >
              {savingTheme ? 'Saving...' : dirtyTheme ? 'Save Theme *' : 'Save Theme'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <ColorField
              label="Base Mat Tint"
              value={theme.baseMatTint}
              onChange={(v) => patchTheme({ baseMatTint: v })}
            />
            <ColorField
              label="Border Accent"
              value={theme.borderAccent}
              onChange={(v) => patchTheme({ borderAccent: v })}
            />
            <ColorField
              label="Midline Glow"
              value={theme.midlineGlow}
              onChange={(v) => patchTheme({ midlineGlow: v })}
            />
            <ColorField
              label="Card Back Crest"
              value={theme.cardBackCrestTint}
              onChange={(v) => patchTheme({ cardBackCrestTint: v })}
            />
          </div>

          {/* Ambient FX & Emblem */}
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-3">
            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Ambient FX Preset
              </span>
              <select
                value={theme.ambientFx}
                onChange={(e) => patchTheme({ ambientFx: e.target.value as AmbientFxType })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
              >
                {AMBIENT_FX_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Center Emblem (Optional WebP)
              </span>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,.jfif,.jpg,.jpeg"
                  className="hidden"
                  onChange={(e) => void handleEmblemFile(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploadingEmblem}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 rounded-lg border border-amber-500/40 bg-amber-950/40 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-900/40"
                >
                  {uploadingEmblem
                    ? 'Uploading...'
                    : theme.centerEmblemPath
                      ? 'Replace Emblem'
                      : 'Upload Emblem'}
                </button>
                {theme.centerEmblemPath && (
                  <button
                    type="button"
                    onClick={() => void handleClearEmblem()}
                    className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-900/40"
                  >
                    Clear
                  </button>
                )}
              </div>
              {theme.centerEmblemPath && (
                <div className="mt-1 truncate font-mono text-[10px] text-slate-400">
                  {theme.centerEmblemPath}
                </div>
              )}
              {emblemError && (
                <div className="mt-1 text-[11px] font-semibold text-rose-300">{emblemError}</div>
              )}
            </div>
          </div>
        </section>

        {/* 6 Card Frame Accents */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <div className="mb-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-amber-300">
              6 Card Frame Accents (Option 2 Framing)
            </h3>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
              Under <strong className="text-amber-200">Option 2</strong>, <strong className="text-slate-200">Spell</strong>,{' '}
              <strong className="text-slate-200">Field</strong> (Teal-Gold), and{' '}
              <strong className="text-slate-200">Trap</strong> (Rose-Pink) outer borders read from{' '}
              <code className="text-amber-200">theme.json</code> below, while Unit outer borders are driven live by the 4{' '}
              <code className="text-amber-200">glossary.json</code> Affinity colors + Normal / Special / Evolved ornamentation.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {FRAME_ACCENT_KEYS.map(({ key, label }) => (
              <ColorField
                key={key}
                label={label}
                value={theme.frameAccents[key]}
                onChange={(v) =>
                  patchTheme({
                    frameAccents: { ...theme.frameAccents, [key]: v },
                  })
                }
              />
            ))}
          </div>
        </section>

        {/* 4 Affinity Colors + Terrain Tints */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-4 shadow-lg">
          <h3 className="text-xs font-black uppercase tracking-wider text-amber-300">
            Affinity Colors &amp; Field Aura Terrain Tints
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Synced two-way with <code className="text-amber-200">glossary.json</code> — these 4 hex tokens drive{' '}
            <strong className="text-slate-200">Option 2 Unit outer borders</strong> in both live battle and Studio previews (remember to save Glossary too if modified). Terrain tints wash edge-to-edge when a Field card activates.
          </p>

          <div className="mt-3 space-y-2">
            {ALL_AFFINITY_INDICES.map((idx) => {
              const aff = glossary.affinities[idx];
              return (
                <div
                  key={idx}
                  className="grid grid-cols-[120px_130px_1fr] items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-3 w-3 rounded-full border border-white/30"
                      style={{ backgroundColor: aff.color }}
                    />
                    <span className="text-xs font-bold text-slate-100">
                      [{idx}] {aff.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(aff.color) ? aff.color : '#38bdf8'}
                      onChange={(e) => onChangeAffinityColor(idx, e.target.value)}
                      className="h-5 w-6 cursor-pointer rounded border border-slate-700 bg-transparent"
                    />
                    <span className="font-mono text-[10px] text-slate-400">{aff.color}</span>
                  </div>
                  <input
                    type="text"
                    value={theme.terrainTints[idx] ?? ''}
                    onChange={(e) =>
                      patchTheme({
                        terrainTints: {
                          ...theme.terrainTints,
                          [idx]: e.target.value,
                        },
                      })
                    }
                    placeholder="rgba(14, 116, 144, 0.42)"
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-200"
                  />
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right: Live Mini Flat 5x2 Nexus Mat Preview */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-amber-500/25 bg-[#070b15] p-4 shadow-lg">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-amber-300">
              Live Mini Flat 5×2 Nexus Mat Preview
            </h2>
            <p className="text-[11px] text-slate-400">
              Zero 3D tilt • Equal 5×2 slots per side • Dark-surface contrast guardrail active
            </p>
          </div>
          <div className="flex items-center gap-1">
            <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Field Aura:
            </span>
            <button
              type="button"
              onClick={() => setPreviewFieldAura('NONE')}
              className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                previewFieldAura === 'NONE'
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              Off
            </button>
            {ALL_AFFINITY_INDICES.map((idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setPreviewFieldAura(idx)}
                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                  previewFieldAura === idx
                    ? 'text-slate-950'
                    : 'border border-slate-700 bg-slate-900 text-slate-300'
                }`}
                style={
                  previewFieldAura === idx
                    ? { backgroundColor: glossary.affinities[idx].color }
                    : undefined
                }
              >
                {glossary.affinities[idx].label}
              </button>
            ))}
          </div>
        </div>

        {/* Blueprint v4 Hybrid 5×2 Mini Nexus Mat Preview */}
        <div className="flex flex-1 items-center justify-center overflow-y-auto py-1">
          <div
            data-studio-hybrid-mat="true"
            className="relative w-full max-w-[520px] overflow-hidden rounded-2xl border p-2.5 shadow-2xl"
            style={{
              backgroundColor: theme.baseMatTint,
              borderColor: `${theme.borderAccent}99`,
              boxShadow: `0 0 28px ${theme.midlineGlow}26, inset 0 0 42px rgba(2, 6, 23, 0.72)`,
            }}
          >
            {/* Dark-surface contrast guardrail radial vignette */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 50%, rgba(2,6,23,0.18) 0%, rgba(2,6,23,0.62) 100%)',
              }}
            />

            {/* Optional Field Aura wash */}
            {activeTerrainTint && (
              <div
                className="pointer-events-none absolute inset-0 transition-opacity duration-300"
                style={{
                  background: `radial-gradient(ellipse at center, ${activeTerrainTint} 0%, transparent 78%)`,
                }}
              />
            )}

            {/* Neutral geometric Nexus inlay lines */}
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
              viewBox="0 0 360 460"
              preserveAspectRatio="none"
            >
              <rect
                x="10"
                y="10"
                width="340"
                height="440"
                rx="12"
                fill="none"
                stroke={theme.borderAccent}
                strokeWidth="1"
              />
              <circle
                cx="180"
                cy="230"
                r="62"
                fill="none"
                stroke={theme.midlineGlow}
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <polygon
                points="180,184 226,230 180,276 134,230"
                fill="none"
                stroke={theme.borderAccent}
                strokeWidth="0.9"
              />
            </svg>

            {/* Optional Center Emblem (~18% opacity) */}
            {theme.centerEmblemPath && (
              <img
                src={`${theme.centerEmblemPath}?v=${emblemNonce}`}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 object-contain opacity-20"
              />
            )}

            {/* Ambient FX Layer */}
            {theme.ambientFx !== 'NONE' && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                {PARTICLES.map((p, i) => {
                  const cls =
                    theme.ambientFx === 'EMBERS'
                      ? 'uus-fx-ember rounded-full bg-amber-400/80 shadow-[0_0_6px_#f59e0b]'
                      : theme.ambientFx === 'SNOW_DRIFT'
                        ? 'uus-fx-snow rounded-full bg-sky-100/85'
                        : theme.ambientFx === 'CHALK_DUST'
                          ? 'uus-fx-chalk rounded-full bg-slate-200/45 blur-[0.5px]'
                          : 'uus-fx-star rounded-full bg-indigo-100/90';
                  return (
                    <span
                      key={i}
                      className={`absolute ${cls}`}
                      style={
                        {
                          left: p.left,
                          top: p.top,
                          width: `${p.size}px`,
                          height: `${p.size}px`,
                          '--dur': p.dur,
                          '--delay': p.delay,
                        } as React.CSSProperties
                      }
                    />
                  );
                })}
              </div>
            )}

            {/* Opponent Hybrid 5×2 Grid (0.685fr outer 59:86 cols | 1fr square center cols) */}
            <div className="relative z-10 grid grid-cols-[0.685fr_1fr_1fr_1fr_0.685fr] grid-rows-2 gap-1.5">
              {/* Row 1 (Back): Reserve, S1, S2, S3, Evolution */}
              <PreviewStackSlot
                zoneTitle="Reserve Zone"
                shortLabel="RSV"
                count={16}
                borderAccent={theme.borderAccent}
                cardBackTint={theme.cardBackCrestTint}
                baseMatTint={theme.baseMatTint}
              />
              <PreviewEmptySlot
                zoneTitle="Strategy Zone"
                shortLabel="STR"
                borderAccent={theme.borderAccent}
                square
              />
              <PreviewCardBackSlot
                zoneTitle="Strategy Zone (Set Card)"
                borderAccent={theme.borderAccent}
                cardBackTint={theme.cardBackCrestTint}
                baseMatTint={theme.baseMatTint}
                horizontal={false}
              />
              <PreviewEmptySlot
                zoneTitle="Strategy Zone"
                shortLabel="STR"
                borderAccent={theme.borderAccent}
                square
              />
              <PreviewStackSlot
                zoneTitle="Evolution Zone"
                shortLabel="EVO"
                count={2}
                borderAccent={theme.borderAccent}
                cardBackTint={theme.frameAccents.evolvedUnit}
                baseMatTint={theme.baseMatTint}
              />

              {/* Row 2 (Front): Discard, U1, U2, U3, Field */}
              <PreviewStackSlot
                zoneTitle="Discard Zone"
                shortLabel="DISC"
                count={3}
                borderAccent={theme.borderAccent}
                cardBackTint={theme.frameAccents.spell}
                baseMatTint={theme.baseMatTint}
                faceUpTop
              />
              <PreviewEmptySlot
                zoneTitle="Unit Zone"
                shortLabel="UNIT"
                borderAccent={theme.borderAccent}
                square
              />
              <PreviewMiniUnitSlot
                zoneTitle="Unit Zone (Special Attack Stance)"
                name="Pyre Tactician"
                level={5}
                tier="SPECIAL"
                affinityIndex={1}
                affinityColor={glossary.affinities[1].color}
                affinityLabel={glossary.affinities[1].label}
                borderAccent={theme.borderAccent}
                baseMatTint={theme.baseMatTint}
                atk={1700}
                def={1200}
                stance="ATTACK"
              />
              <PreviewEmptySlot
                zoneTitle="Unit Zone"
                shortLabel="UNIT"
                borderAccent={theme.borderAccent}
                square
              />
              <PreviewEmptySlot
                zoneTitle="Field Zone"
                shortLabel="FIELD"
                borderAccent={theme.borderAccent}
              />
            </div>

            {/* Thin Decorative Midline Seam */}
            <div className="relative z-10 my-1.5 flex items-center justify-between gap-2 px-1">
              <div
                className="h-[1px] flex-1"
                style={{
                  background: `linear-gradient(90deg, transparent, ${theme.midlineGlow}, transparent)`,
                }}
              />
              <span
                className="rounded-full border px-2 py-0 text-[8px] font-black uppercase tracking-widest text-slate-100"
                style={{
                  borderColor: `${theme.borderAccent}aa`,
                  backgroundColor: 'rgba(6, 10, 20, 0.85)',
                }}
              >
                {universeTitle} • NEXUS MAT
              </span>
              <div
                className="h-[1px] flex-1"
                style={{
                  background: `linear-gradient(90deg, transparent, ${theme.midlineGlow}, transparent)`,
                }}
              />
            </div>

            {/* Player Hybrid 5×2 Grid (0.685fr outer 59:86 cols | 1fr square center cols) */}
            <div className="relative z-10 grid grid-cols-[0.685fr_1fr_1fr_1fr_0.685fr] grid-rows-2 gap-1.5">
              {/* Row 1 (Front): Field, U1, U2, U3, Discard */}
              {previewFieldAura !== 'NONE' ? (
                <PreviewMiniStrategySlot
                  zoneTitle="Field Zone (Active Field Aura)"
                  name={`${glossary.affinities[previewFieldAura].label} Bastion`}
                  badge="FIELD"
                  category="Divine Intervention"
                  subtype="Field"
                  frameAccent={theme.frameAccents.field}
                  borderAccent={theme.borderAccent}
                  baseMatTint={theme.baseMatTint}
                  glowColor={glossary.affinities[previewFieldAura].color}
                />
              ) : (
                <PreviewEmptySlot
                  zoneTitle="Field Zone"
                  shortLabel="FIELD"
                  borderAccent={theme.borderAccent}
                />
              )}
              <PreviewMiniUnitSlot
                zoneTitle="Unit Zone (Evolved Attack Stance)"
                name="Tidebreaker"
                level={8}
                tier="EVOLVED"
                affinityIndex={0}
                affinityColor={glossary.affinities[0].color}
                affinityLabel={glossary.affinities[0].label}
                borderAccent={theme.borderAccent}
                baseMatTint={theme.baseMatTint}
                atk={2500}
                def={1900}
                stance="ATTACK"
                buffed
                hasRelic
              />
              <PreviewMiniUnitSlot
                zoneTitle="Unit Zone (Normal Defense Stance)"
                name="Stoneguard"
                level={4}
                tier="NORMAL"
                affinityIndex={3}
                affinityColor={glossary.affinities[3].color}
                affinityLabel={glossary.affinities[3].label}
                borderAccent={theme.borderAccent}
                baseMatTint={theme.baseMatTint}
                atk={1100}
                def={1800}
                stance="DEFENSE"
              />
              <PreviewCardBackSlot
                zoneTitle="Unit Zone (Concealed Defense)"
                borderAccent={theme.borderAccent}
                cardBackTint={theme.cardBackCrestTint}
                baseMatTint={theme.baseMatTint}
                horizontal
              />
              <PreviewStackSlot
                zoneTitle="Discard Zone"
                shortLabel="DISC"
                count={2}
                borderAccent={theme.borderAccent}
                cardBackTint={theme.frameAccents.normalUnit}
                baseMatTint={theme.baseMatTint}
                faceUpTop
              />

              {/* Row 2 (Back): Evolution, S1, S2, S3, Reserve */}
              <PreviewStackSlot
                zoneTitle="Evolution Zone"
                shortLabel="EVO"
                count={1}
                borderAccent={theme.borderAccent}
                cardBackTint={theme.frameAccents.evolvedUnit}
                baseMatTint={theme.baseMatTint}
              />
              <PreviewMiniStrategySlot
                zoneTitle="Strategy Zone (Equipped Relic)"
                name="Tower Shield"
                badge={glossary.subtypes.relic.toUpperCase()}
                category="Spell Card"
                subtype="Relic / Gear"
                frameAccent={theme.frameAccents.spell}
                borderAccent={theme.borderAccent}
                baseMatTint={theme.baseMatTint}
                square
              />
              <PreviewEmptySlot
                zoneTitle="Strategy Zone"
                shortLabel="STR"
                borderAccent={theme.borderAccent}
                square
              />
              <PreviewMiniStrategySlot
                zoneTitle="Strategy Zone (Active Trap)"
                name="Aegis Rebuttal"
                badge={glossary.subtypes.counter.toUpperCase()}
                category="Trap Card"
                subtype="Counter"
                frameAccent={theme.frameAccents.trap}
                borderAccent={theme.borderAccent}
                baseMatTint={theme.baseMatTint}
                square
              />
              <PreviewStackSlot
                zoneTitle="Reserve Zone"
                shortLabel="RSV"
                count={15}
                borderAccent={theme.borderAccent}
                cardBackTint={theme.cardBackCrestTint}
                baseMatTint={theme.baseMatTint}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PreviewEmptySlot({
  zoneTitle,
  shortLabel,
  borderAccent,
  square = false,
}: {
  zoneTitle: string;
  shortLabel: string;
  borderAccent: string;
  square?: boolean;
}) {
  return (
    <div
      title={zoneTitle}
      className={`relative flex items-center justify-center rounded-md border bg-slate-950/60 shadow-[inset_0_1px_8px_rgba(0,0,0,0.65)] ${
        square ? 'aspect-square' : 'aspect-[59/86]'
      }`}
      style={{ borderColor: `${borderAccent}44` }}
    >
      <div
        className="pointer-events-none absolute inset-1 rounded-[4px] border border-dashed opacity-30"
        style={{ borderColor: borderAccent }}
      />
      <span className="text-[7.5px] font-extrabold uppercase tracking-wider text-slate-500">
        {shortLabel}
      </span>
    </div>
  );
}

function PreviewStackSlot({
  zoneTitle,
  shortLabel,
  count,
  borderAccent,
  cardBackTint,
  baseMatTint,
  faceUpTop,
}: {
  zoneTitle: string;
  shortLabel: string;
  count: number;
  borderAccent: string;
  cardBackTint: string;
  baseMatTint: string;
  faceUpTop?: boolean;
}) {
  const depthShadow =
    count >= 8
      ? '0 2px 0 rgba(15,23,42,0.95), 0 4px 0 rgba(30,41,59,0.85), 0 6px 8px rgba(0,0,0,0.75)'
      : '0 2px 0 rgba(15,23,42,0.9), 0 4px 6px rgba(0,0,0,0.7)';

  return (
    <div
      title={`${zoneTitle} (${count})`}
      className="relative flex aspect-[59/86] items-center justify-center rounded-md border bg-slate-950/55"
      style={{ borderColor: `${borderAccent}4d` }}
    >
      <div
        className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[5px] border"
        style={{
          borderColor: `${cardBackTint}b8`,
          background: faceUpTop
            ? `linear-gradient(180deg, ${cardBackTint}38 0%, ${baseMatTint} 48%, #060913 100%)`
            : `linear-gradient(155deg, ${baseMatTint}, #080b15 65%, #04060c)`,
          boxShadow: depthShadow,
        }}
      >
        <div
          className="pointer-events-none absolute inset-[3px] rounded-[3px] border opacity-35"
          style={{ borderColor: cardBackTint }}
        />
        {faceUpTop ? (
          <div className="flex h-full w-full flex-col justify-between p-1">
            <div className="h-1.5 w-full rounded-[2px] bg-slate-950/85" />
            <div
              className="flex-1 my-0.5 rounded-[2px] border opacity-75"
              style={{
                borderColor: `${cardBackTint}66`,
                background: `radial-gradient(circle, ${cardBackTint}38, #070a14)`,
              }}
            />
            <span className="text-center text-[6px] font-black uppercase tracking-wider text-slate-300">
              {shortLabel}
            </span>
          </div>
        ) : (
          <div style={{ color: cardBackTint }}>
            <CompassSigil className="h-5 w-5 opacity-85" />
          </div>
        )}
      </div>

      <span className="absolute -bottom-1 -right-0.5 z-20 rounded-full border border-amber-400/50 bg-slate-950/95 px-1.5 py-[1px] font-mono text-[7.5px] font-black leading-tight text-amber-200 shadow">
        {count}
      </span>
    </div>
  );
}

function PreviewCardBackSlot({
  zoneTitle,
  borderAccent,
  cardBackTint,
  baseMatTint,
  horizontal,
}: {
  zoneTitle: string;
  borderAccent: string;
  cardBackTint: string;
  baseMatTint: string;
  horizontal: boolean;
}) {
  return (
    <div
      title={zoneTitle}
      className="relative flex aspect-square items-center justify-center rounded-md border bg-slate-950/55"
      style={{ borderColor: `${borderAccent}4d` }}
    >
      <div
        className={`relative flex items-center justify-center rounded-[5px] border shadow-[0_4px_10px_rgba(0,0,0,0.75)] ${
          horizontal ? 'h-[68.5%] w-full' : 'h-full w-[68.5%]'
        }`}
        style={{
          borderColor: `${cardBackTint}cc`,
          background: `linear-gradient(145deg, ${baseMatTint}, #0a0d17 60%, #04060c)`,
        }}
      >
        <div
          className="pointer-events-none absolute inset-[3px] rounded-[3px] border opacity-35"
          style={{ borderColor: cardBackTint }}
        />
        <div style={{ color: cardBackTint }}>
          <CompassSigil
            className={`h-5 w-5 opacity-90 ${horizontal ? 'rotate-90' : ''}`}
          />
        </div>
      </div>
    </div>
  );
}

function PreviewMiniStrategySlot({
  zoneTitle,
  name,
  badge,
  category,
  subtype,
  frameAccent,
  borderAccent,
  baseMatTint,
  glowColor,
  square = false,
}: {
  zoneTitle: string;
  name: string;
  badge: string;
  category: CardCategory;
  subtype: string;
  frameAccent: string;
  borderAccent: string;
  baseMatTint: string;
  glowColor?: string;
  square?: boolean;
}) {
  const isField = category === 'Divine Intervention';
  return (
    <div
      title={`${zoneTitle}: ${name}`}
      className={`relative flex items-center justify-center rounded-md border bg-slate-950/55 ${
        square ? 'aspect-square' : 'aspect-[59/86]'
      }`}
      style={{ borderColor: `${borderAccent}55` }}
    >
      <div
        data-studio-mat-tier={isField ? 'FIELD' : category === 'Trap Card' ? 'TRAP' : 'SPELL'}
        className={`relative flex flex-col justify-between overflow-hidden rounded-[5px] border-[1.5px] p-1 shadow-[0_4px_10px_rgba(0,0,0,0.75)] ${
          square ? 'h-full w-[68.5%]' : 'h-full w-full'
        }`}
        style={{
          borderColor: frameAccent,
          background: isField
            ? `linear-gradient(165deg, ${frameAccent}52 0%, rgba(229,192,123,0.18) 38%, ${baseMatTint} 60%, #050a0d 100%)`
            : `linear-gradient(180deg, ${frameAccent}48 0%, ${baseMatTint} 44%, #060913 100%)`,
          boxShadow: isField
            ? `inset 0 0 0 1px rgba(229,192,123,0.6), 0 0 12px ${glowColor ?? frameAccent}55, 0 4px 10px rgba(0,0,0,0.75)`
            : glowColor
              ? `0 0 12px ${glowColor}55, 0 4px 10px rgba(0,0,0,0.75)`
              : undefined,
        }}
      >
        {isField && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3px] border"
            style={{ borderColor: 'rgba(229,192,123,0.72)' }}
          />
        )}
        {/* Top strip */}
        <div className="relative z-10 flex items-center justify-between gap-0.5 rounded-[2px] bg-slate-950/85 px-1 py-[1px]">
          <span className="truncate text-[6px] font-extrabold text-slate-100">{name}</span>
        </div>

        {/* Art window */}
        <div
          className="relative z-10 my-0.5 flex flex-1 items-center justify-center rounded-[3px] border"
          style={{
            borderColor: isField ? 'rgba(229,192,123,0.7)' : `${frameAccent}88`,
            background: `radial-gradient(circle at center, ${glowColor ?? frameAccent}38, #060913 92%)`,
          }}
        >
          <div style={{ color: glowColor ?? frameAccent }}>
            <SubtypeIcon category={category} subtype={subtype} className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Bottom subtype badge */}
        <div
          className="relative z-10 truncate rounded-[2px] bg-slate-950/90 px-1 py-[1px] text-center text-[5.5px] font-black uppercase tracking-wider"
          style={{ color: frameAccent }}
        >
          {badge}
        </div>
      </div>
    </div>
  );
}

function PreviewMiniUnitSlot({
  zoneTitle,
  name,
  level,
  tier,
  affinityIndex,
  affinityColor,
  affinityLabel,
  borderAccent,
  baseMatTint,
  atk,
  def,
  stance,
  buffed,
  hasRelic,
}: {
  zoneTitle: string;
  name: string;
  level: number;
  tier: 'NORMAL' | 'SPECIAL' | 'EVOLVED';
  affinityIndex: AffinityIndex;
  affinityColor: string;
  affinityLabel: string;
  borderAccent: string;
  baseMatTint: string;
  atk: number;
  def: number;
  stance: 'ATTACK' | 'DEFENSE';
  buffed?: boolean;
  hasRelic?: boolean;
}) {
  const legacyEl = affinityIndexToElement(affinityIndex);
  const isDef = stance === 'DEFENSE';
  const fireWarmAccent = affinityIndex === 1 ? '#f59e0b' : affinityColor;
  const innerAccent =
    tier === 'EVOLVED'
      ? '#e5c07b'
      : tier === 'SPECIAL'
        ? fireWarmAccent
        : `${affinityColor}90`;

  return (
    <div
      title={`${zoneTitle}: ${name} (${affinityLabel} Lv ${level} • ${atk}/${def})`}
      className="relative flex aspect-square items-center justify-center rounded-md border bg-slate-950/55"
      style={{ borderColor: `${borderAccent}55` }}
    >
      <div
        data-studio-mat-tier={tier}
        data-studio-unit-stance={stance}
        className={`relative flex flex-col justify-between overflow-visible rounded-[5px] border-[1.5px] shadow-[0_4px_10px_rgba(0,0,0,0.8)] ${
          isDef ? 'h-[68.5%] w-full px-1 pb-2 pt-0.5' : 'h-full w-[68.5%] px-1 pb-2 pt-0.5'
        }`}
        style={{
          borderColor: affinityColor,
          background:
            tier === 'EVOLVED'
              ? `linear-gradient(165deg, ${affinityColor}52 0%, rgba(229,192,123,0.18) 30%, ${baseMatTint} 54%, #060913 100%)`
              : tier === 'SPECIAL'
                ? `linear-gradient(180deg, ${affinityColor}4c 0%, ${fireWarmAccent}1c 34%, ${baseMatTint} 54%, #060913 100%)`
                : isDef
                  ? `linear-gradient(90deg, ${affinityColor}30 0%, #101522 48%, #060913 100%)`
                  : `linear-gradient(180deg, ${affinityColor}30 0%, #101522 44%, #060913 100%)`,
          boxShadow:
            tier === 'EVOLVED'
              ? `0 0 0 1px rgba(226,232,240,0.45), 0 0 12px ${affinityColor}48, 0 4px 10px rgba(0,0,0,0.85)`
              : tier === 'SPECIAL'
                ? `inset 0 0 0 1px ${fireWarmAccent}66, 0 0 10px ${affinityColor}38, 0 4px 10px rgba(0,0,0,0.82)`
                : `0 4px 10px rgba(0,0,0,0.8)`,
        }}
      >
        {/* Option 2 Tier Ornamentation */}
        {tier === 'SPECIAL' && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3px] border"
              style={{ borderColor: `${innerAccent}88` }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-[2px] top-[2px] z-[6] h-1.5 w-1.5 border-l-2 border-t-2"
              style={{ borderColor: innerAccent }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-[2px] top-[2px] z-[6] h-1.5 w-1.5 border-r-2 border-t-2"
              style={{ borderColor: innerAccent }}
            />
          </>
        )}
        {tier === 'EVOLVED' && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-[2px] z-[5] rounded-[3px] border"
              style={{
                borderColor: '#e5c07b',
                boxShadow: 'inset 0 0 0 1px rgba(226,232,240,0.45)',
              }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-0.5 -top-0.5 z-20 flex h-2.5 w-2.5 items-center justify-center rounded-sm border border-amber-200/80 bg-slate-950/90 text-[6px] font-black leading-none text-amber-200 shadow"
            >
              ♛
            </span>
          </>
        )}

        {/* Top strip: Level Crest + Name + Affinity Medallion */}
        <div className="relative z-10 flex items-center justify-between gap-0.5">
          <LevelCrest level={level} compact />
          <span className="min-w-0 flex-1 truncate text-[6px] font-extrabold leading-none text-slate-50">
            {name}
          </span>
          <span
            className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full border"
            style={{
              borderColor: affinityColor,
              backgroundColor: `${affinityColor}2b`,
              color: affinityColor,
            }}
            title={affinityLabel}
          >
            <ElementIcon element={legacyEl} className="h-2 w-2" />
          </span>
        </div>

        {/* Clean miniature art window */}
        <div
          className="relative z-10 my-0.5 flex flex-1 items-center justify-center overflow-hidden rounded-[3px] border"
          style={{
            borderColor: `${innerAccent}88`,
            background: `radial-gradient(circle at center, ${affinityColor}30 0%, #050812 90%)`,
          }}
        >
          <div style={{ color: affinityColor }}>
            <ElementIcon
              element={legacyEl}
              className={isDef ? 'h-3 w-3 opacity-80' : 'h-4 w-4 opacity-80'}
            />
          </div>
          {hasRelic && (
            <span className="absolute right-0.5 top-0.5 rounded bg-emerald-950/90 px-0.5 text-[5px] font-black text-emerald-300 ring-1 ring-emerald-400/60">
              RLC
            </span>
          )}
        </div>

        {/* High-Contrast Floating ATK/DEF Stat Pill */}
        <div
          className={`pointer-events-none absolute -bottom-1.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border bg-slate-950/95 px-1 py-[1px] font-mono shadow-[0_2px_8px_rgba(0,0,0,0.95)] ${
            isDef ? 'border-cyan-300/70' : 'border-amber-300/60'
          }`}
        >
          {isDef ? (
            <>
              <ShieldIcon className="h-2 w-2 text-cyan-300" />
              <span className="text-[7.5px] font-black leading-none text-white">{def}</span>
              <span className="text-[6px] font-bold leading-none text-slate-400">/{atk}</span>
            </>
          ) : (
            <>
              <SwordIcon className="h-2 w-2 text-amber-300" />
              <span
                className={`text-[7.5px] font-black leading-none ${
                  buffed ? 'text-emerald-300' : 'text-white'
                }`}
              >
                {atk}
              </span>
              <span className="text-[6px] font-bold leading-none text-slate-400">/{def}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

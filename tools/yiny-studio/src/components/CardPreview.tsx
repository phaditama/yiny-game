import { useEffect, useState } from 'react';
import {
  affinityIndexToElement,
  isUnitCard,
  type AffinityIndex,
  type CardDefinition,
  type EffectDefinition,
  type UniverseGlossary,
  type UniverseTheme,
} from '../../../../src/data/types';
import {
  UNIVERSAL_CATEGORY_LABELS,
  UNIVERSAL_TRIGGER_LABELS,
  generateEffectText,
} from '../../../../src/engine/effectText';
import {
  CompassSigil,
  ElementIcon,
  LevelCrest,
  ShieldIcon,
  SubtypeIcon,
  SwordIcon,
} from '../../../../src/ui/components/CardIcons';
import { resolveOption2CardFrame } from '../../../../src/ui/styles';

interface CardPreviewProps {
  card: CardDefinition;
  effect?: EffectDefinition;
  glossary: UniverseGlossary;
  theme: UniverseTheme;
  universeTitle: string;
  cardNameById?: ReadonlyMap<string, string>;
  artVersion?: number;
}

function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'yiny-card'
  );
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function getCategoryDisplayLabel(
  card: CardDefinition,
  glossary: UniverseGlossary,
): string {
  switch (card.category) {
    case 'Normal Unit':
      return glossary.categories.normalUnit;
    case 'Special Unit':
      return glossary.categories.specialUnit;
    case 'Evolved Unit':
      return glossary.categories.evolvedUnit;
    case 'Spell Card':
      return glossary.categories.spell;
    case 'Divine Intervention':
      return UNIVERSAL_CATEGORY_LABELS.field;
    case 'Trap Card':
      return glossary.categories.trap;
  }
}

function getSubtypeDisplayLabel(
  card: CardDefinition,
  glossary: UniverseGlossary,
): string | null {
  if (!card.subtype) return null;
  switch (card.subtype) {
    case 'On Fallen':
      return UNIVERSAL_TRIGGER_LABELS.ON_FALLEN;
    case 'Active (Once per turn)':
      return 'Active OPT';
    case 'Instant':
      return glossary.subtypes.instant;
    case 'Relic / Gear':
      return glossary.subtypes.relic;
    case 'Aura':
      return glossary.subtypes.aura;
    case 'Snare':
      return glossary.subtypes.snare;
    case 'Counter':
      return glossary.subtypes.counter;
    case 'Field':
      return UNIVERSAL_CATEGORY_LABELS.field;
    default:
      return card.subtype;
  }
}

export function CardPreview({
  card,
  effect,
  glossary,
  theme,
  universeTitle,
  cardNameById,
  artVersion = 0,
}: CardPreviewProps) {
  const [showBack, setShowBack] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [exporting, setExporting] = useState(false);

  const artSrc = card.imagePath
    ? `${card.imagePath}${artVersion ? `?t=${artVersion}` : ''}`
    : null;

  useEffect(() => {
    setImgError(false);
  }, [artSrc]);

  const frame = resolveOption2CardFrame(
    card,
    theme,
    (idx: AffinityIndex) => glossary.affinities[idx]?.color ?? '#3b82f6',
  );
  const frameAccent = frame.outerBorder;
  const affinityEntry = isUnitCard(card) ? glossary.affinities[card.affinityIndex] : null;
  const tagEntry = isUnitCard(card) ? glossary.tags[card.tagIndex] : null;
  const legacyEl = isUnitCard(card) ? affinityIndexToElement(card.affinityIndex) : null;
  const catLabel = getCategoryDisplayLabel(card, glossary);
  const subtypeLabel = getSubtypeDisplayLabel(card, glossary);

  const isCustomUnimplemented = Boolean(
    card.category !== 'Normal Unit' && (!effect || effect.mode === 'CUSTOM_CODE'),
  );

  const resolvedMaterials =
    card.category === 'Evolved Unit'
      ? card.materials.map((m) => cardNameById?.get(m) ?? m)
      : undefined;

  const displayText =
    card.category === 'Normal Unit'
      ? card.lore ?? card.text
      : effect
        ? generateEffectText(
            effect,
            {
              category: card.category,
              materials: resolvedMaterials,
            },
            glossary,
          )
        : card.text;

  const handleDownloadPng = async () => {
    setExporting(true);
    try {
      // Blueprint v4 Official 59×86 mm export ratio (590×860 @ 10 px/mm) with 16:11 art window
      const W = 590;
      const H = 860;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, frameAccent);
      bgGrad.addColorStop(0.28, theme.baseMatTint);
      bgGrad.addColorStop(1, '#060912');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = frameAccent;
      ctx.lineWidth = 10;
      ctx.strokeRect(14, 14, W - 28, H - 28);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(26, 26, W - 52, H - 52);

      // Header bar
      ctx.fillStyle = 'rgba(6, 9, 18, 0.82)';
      ctx.fillRect(36, 38, W - 72, 68);
      ctx.strokeStyle = frameAccent;
      ctx.lineWidth = 2;
      ctx.strokeRect(36, 38, W - 72, 68);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 28px system-ui, -apple-system, sans-serif';
      ctx.fillText(card.name, 52, 82, W - 210);

      ctx.fillStyle = affinityEntry ? affinityEntry.color : frameAccent;
      ctx.font = '800 18px system-ui, sans-serif';
      const rightTag = affinityEntry
        ? affinityEntry.label.toUpperCase()
        : catLabel.toUpperCase();
      const tagWidth = ctx.measureText(rightTag).width;
      ctx.fillText(rightTag, W - 52 - tagWidth, 79);

      // Level / Subtype row
      ctx.fillStyle = '#fde68a';
      ctx.font = '700 18px system-ui, sans-serif';
      const subRow = isUnitCard(card)
        ? `◆ Lv ${card.level}  •  ${tagEntry?.label ?? ''}  •  ${catLabel}${subtypeLabel ? ` (${subtypeLabel})` : ''}`
        : `${catLabel}${subtypeLabel ? `  •  ${subtypeLabel}` : ''}`;
      ctx.fillText(subRow, 44, 136, W - 88);

      // Exact 16:11 Art window (502×345 px -> 502/345 = 1.455 ≈ 16/11)
      const artX = 44;
      const artY = 152;
      const artW = W - 88;
      const artH = 345;
      ctx.fillStyle = '#090d1a';
      ctx.fillRect(artX, artY, artW, artH);

      if (artSrc && !imgError) {
        const loadedImg = await new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = artSrc;
        });
        if (loadedImg) {
          const scale = Math.max(artW / loadedImg.width, artH / loadedImg.height);
          const sw = artW / scale;
          const sh = artH / scale;
          const sx = (loadedImg.width - sw) / 2;
          const sy = (loadedImg.height - sh) / 2;
          ctx.drawImage(loadedImg, sx, sy, sw, sh, artX, artY, artW, artH);
        }
      } else {
        const rad = ctx.createRadialGradient(
          artX + artW / 2,
          artY + artH / 2,
          20,
          artX + artW / 2,
          artY + artH / 2,
          240,
        );
        rad.addColorStop(0, `${frameAccent}44`);
        rad.addColorStop(1, 'rgba(7, 10, 19, 0.95)');
        ctx.fillStyle = rad;
        ctx.fillRect(artX, artY, artW, artH);
        ctx.fillStyle = `${frameAccent}99`;
        ctx.font = '800 50px system-ui, sans-serif';
        const emblem = affinityEntry ? affinityEntry.label.toUpperCase() : 'YINY';
        const ew = ctx.measureText(emblem).width;
        ctx.fillText(emblem, artX + (artW - ew) / 2, artY + artH / 2 + 18);
      }
      ctx.strokeStyle = frameAccent;
      ctx.lineWidth = 3;
      ctx.strokeRect(artX, artY, artW, artH);

      // Rules text box
      const boxX = 44;
      const boxY = 514;
      const boxW = W - 88;
      const boxH = 234;
      ctx.fillStyle = 'rgba(6, 10, 20, 0.9)';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = `${frameAccent}88`;
      ctx.lineWidth = 2;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '500 20px system-ui, sans-serif';
      const lines = wrapCanvasText(ctx, displayText, boxW - 32);
      lines.slice(0, 7).forEach((line, idx) => {
        ctx.fillText(line, boxX + 16, boxY + 36 + idx * 28);
      });

      // Footer
      ctx.fillStyle = 'rgba(4, 7, 15, 0.92)';
      ctx.fillRect(44, 762, W - 88, 62);
      ctx.strokeStyle = `${frameAccent}99`;
      ctx.strokeRect(44, 762, W - 88, 62);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 16px ui-monospace, monospace';
      ctx.fillText(`${card.id} • ${universeTitle}`, 60, 800);

      if (isUnitCard(card)) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 25px ui-monospace, monospace';
        const statText = `ATK ${card.atk}  /  DEF ${card.def}`;
        const sw = ctx.measureText(statText).width;
        ctx.fillText(statText, W - 60 - sw, 803);
      } else if (subtypeLabel) {
        ctx.fillStyle = '#fcd34d';
        ctx.font = '800 20px system-ui, sans-serif';
        const lw = ctx.measureText(subtypeLabel).width;
        ctx.fillText(subtypeLabel, W - 60 - lw, 801);
      }

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slugifyName(card.name)}-2x.png`;
      a.click();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-3.5 shadow-lg">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-amber-300/90">
          Live Card Preview
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowBack((v) => !v)}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-amber-400/60 hover:text-amber-200"
          >
            {showBack ? 'Show Front' : 'Card Back'}
          </button>
          <button
            type="button"
            disabled={exporting || showBack}
            onClick={() => void handleDownloadPng()}
            className="rounded-md border border-amber-400/50 bg-amber-950/60 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-900/70 disabled:opacity-40"
          >
            {exporting ? 'Rendering…' : '2× PNG'}
          </button>
        </div>
      </div>

      <div className="flex justify-center">
        {showBack ? (
          <div
            data-studio-card-back="true"
            className="relative flex h-[400px] w-[274px] aspect-[59/86] flex-col items-center justify-center rounded-2xl border-2 shadow-[0_14px_40px_rgba(0,0,0,0.85)]"
            style={{
              borderColor: `${theme.cardBackCrestTint}aa`,
              background: `linear-gradient(155deg, ${theme.baseMatTint}, #070a14 70%, #03050a)`,
            }}
          >
            <div
              className="pointer-events-none absolute inset-2.5 rounded-xl border"
              style={{ borderColor: `${theme.cardBackCrestTint}4d` }}
            />
            <div
              className="pointer-events-none absolute inset-4 rounded-lg border"
              style={{ borderColor: `${theme.cardBackCrestTint}26` }}
            />
            <div style={{ color: theme.cardBackCrestTint }}>
              <CompassSigil className="h-28 w-28 opacity-90" />
            </div>
            <span className="mt-4 font-serif text-lg font-black tracking-[0.35em] text-amber-100/90">
              YINY
            </span>
            <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.2em] text-slate-400">
              {universeTitle}
            </span>
          </div>
        ) : (
          <div
            data-studio-card-tier={frame.tier}
            className="relative flex h-[400px] w-[274px] aspect-[59/86] flex-col justify-between overflow-hidden rounded-2xl border-2 p-2.5 shadow-[0_14px_40px_rgba(0,0,0,0.85)]"
            style={{
              borderColor: frame.outerBorder,
              background: frame.background,
              boxShadow: `${frame.boxShadow}, 0 14px 36px rgba(0,0,0,0.8)`,
            }}
          >
            {/* Option 2 Ornamental Tier Inner Rim */}
            {frame.tier === 'SPECIAL' && (
              <>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[4px] z-[5] rounded-[11px] border"
                  style={{ borderColor: `${frame.innerAccent}88` }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-[4px] top-[4px] z-[6] h-2.5 w-2.5 border-l-2 border-t-2"
                  style={{ borderColor: frame.innerAccent }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-[4px] top-[4px] z-[6] h-2.5 w-2.5 border-r-2 border-t-2"
                  style={{ borderColor: frame.innerAccent }}
                />
              </>
            )}
            {frame.tier === 'EVOLVED' && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-[4px] z-[5] rounded-[11px] border"
                style={{
                  borderColor: '#e5c07b',
                  boxShadow: 'inset 0 0 0 1px rgba(226,232,240,0.45)',
                }}
              />
            )}
            {frame.tier === 'FIELD' && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-[4px] z-[5] rounded-[11px] border"
                style={{ borderColor: 'rgba(229,192,123,0.72)' }}
              />
            )}

            {/* Header Bar */}
            <div
              className="relative z-10 flex items-center justify-between gap-1.5 rounded-lg border bg-slate-950/85 px-2 py-1.5"
              style={{ borderColor: `${frame.outerBorder}66` }}
            >
              <span className="min-w-0 flex-1 truncate text-xs font-extrabold text-slate-50">
                {card.name || 'Untitled Card'}
              </span>
              {frame.tier === 'EVOLVED' && (
                <span className="shrink-0 rounded border border-amber-200/75 bg-amber-500/20 px-1 py-0 text-[7.5px] font-black uppercase text-amber-100">
                  ♛ EVO
                </span>
              )}
              {affinityEntry && legacyEl ? (
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                  style={{
                    borderColor: affinityEntry.color,
                    backgroundColor: `${affinityEntry.color}28`,
                    color: affinityEntry.color,
                  }}
                  title={affinityEntry.label}
                >
                  <ElementIcon element={legacyEl} className="h-3 w-3" />
                </span>
              ) : (
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border bg-slate-900"
                  style={{ borderColor: `${frame.outerBorder}99`, color: frame.outerBorder }}
                >
                  <SubtypeIcon
                    category={card.category}
                    subtype={card.subtype}
                    className="h-3 w-3"
                  />
                </span>
              )}
            </div>

            {/* Level / Tag / Category Row */}
            <div className="relative z-10 mt-1.5 flex items-center justify-between gap-1 px-0.5 text-[10px]">
              <div className="flex items-center gap-1.5">
                {isUnitCard(card) ? (
                  <>
                    <LevelCrest level={card.level} />
                    <span className="rounded border border-white/15 bg-slate-950/80 px-1.5 py-0.5 text-[9px] font-bold text-slate-200">
                      {tagEntry?.label}
                    </span>
                  </>
                ) : (
                  <span
                    className="rounded border bg-slate-950/85 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider"
                    style={{ borderColor: `${frame.outerBorder}80`, color: frame.outerBorder }}
                  >
                    {catLabel}
                  </span>
                )}
              </div>

              {subtypeLabel && (
                <span
                  className="truncate rounded border bg-slate-950/85 px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-wider"
                  style={{ borderColor: `${frame.innerAccent}88`, color: frame.innerAccent }}
                >
                  {subtypeLabel}
                </span>
              )}
            </div>

            {/* Art Window */}
            <div
              className="relative z-10 mt-1.5 aspect-[16/11] w-full overflow-hidden rounded-lg border bg-slate-950 shadow-inner"
              style={{ borderColor: `${frame.innerAccent}88` }}
            >
              {artSrc && !imgError ? (
                <img
                  src={artSrc}
                  alt={card.name}
                  onError={() => setImgError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  className="flex h-full w-full flex-col items-center justify-center"
                  style={{
                    background: `radial-gradient(circle at center, ${frameAccent}2b, rgba(5,8,17,0.96))`,
                  }}
                >
                  {legacyEl && affinityEntry ? (
                    <div style={{ color: affinityEntry.color }}>
                      <ElementIcon element={legacyEl} className="h-12 w-12 opacity-70" />
                    </div>
                  ) : (
                    <div style={{ color: frameAccent }}>
                      <SubtypeIcon
                        category={card.category}
                        subtype={card.subtype}
                        className="h-12 w-12 opacity-75"
                      />
                    </div>
                  )}
                  <span className="mt-1.5 text-[9px] font-bold uppercase tracking-widest text-slate-400">
                    Placeholder Frame Art
                  </span>
                </div>
              )}

              <span
                className={`absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider ${
                  card.scope === 'SHARED'
                    ? 'border border-sky-400/70 bg-sky-950/90 text-sky-200'
                    : 'border border-slate-600/70 bg-slate-950/85 text-slate-300'
                }`}
              >
                {card.scope}
              </span>

              {isCustomUnimplemented && (
                <span className="absolute right-1.5 top-1.5 rounded border border-amber-300 bg-amber-950/90 px-1.5 py-0.5 text-[8.5px] font-black uppercase tracking-wider text-amber-200 shadow">
                  Needs Engine Code
                </span>
              )}
            </div>

            {/* Rules Text Box */}
            <div className="mt-1.5 flex-1 overflow-y-auto rounded-lg border border-white/15 bg-slate-950/85 p-2 text-[10.5px] leading-snug text-slate-100">
              {displayText || (
                <span className="italic text-slate-500">No rules text yet…</span>
              )}
            </div>

            {/* Bottom Stat / ID Bar */}
            <div className="mt-1.5 flex items-center justify-between rounded-lg border border-white/15 bg-slate-950/90 px-2 py-1 font-mono">
              <span className="text-[9px] font-bold text-slate-400">{card.id}</span>
              {isUnitCard(card) ? (
                <div className="flex items-center gap-2 text-xs font-black">
                  <span className="inline-flex items-center gap-0.5 text-white">
                    <SwordIcon className="h-3 w-3 text-amber-300" />
                    {card.atk}
                  </span>
                  <span className="text-slate-600">/</span>
                  <span className="inline-flex items-center gap-0.5 text-sky-200">
                    <ShieldIcon className="h-3 w-3 text-cyan-300" />
                    {card.def}
                  </span>
                </div>
              ) : (
                <span className="font-sans text-[10px] font-extrabold text-amber-200">
                  {subtypeLabel ?? catLabel}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

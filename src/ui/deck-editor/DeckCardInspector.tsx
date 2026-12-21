import { useEffect } from 'react';
import {
  affinityIndexToElement,
  isUnimplementedCustomEffect,
  isUnitCard,
} from '../../data';
import type { CardDefinition } from '../../data/types';
import {
  canAddCardToDeck,
  getCardCopyCountById,
  type CustomDeck,
} from '../../decks';
import { MAX_COPIES_PER_CARD_NAME } from '../../engine';
import { CardArtImage } from '../components/CardArtImage';
import { ElementIcon, LevelCrest, ShieldIcon, SwordIcon } from '../components/CardIcons';
import { useUniverse } from '../context/UniverseContext';
import { resolveOption2CardFrame } from '../styles';

interface DeckCardInspectorProps {
  card: CardDefinition | null;
  deck: CustomDeck;
  onClose: () => void;
  onAdd: (cardId: string) => void;
  onRemove: (cardId: string, zone: 'reserve' | 'evolution') => void;
}

export function DeckCardInspector({
  card,
  deck,
  onClose,
  onAdd,
  onRemove,
}: DeckCardInspectorProps) {
  const { activeUniverse } = useUniverse();

  useEffect(() => {
    if (!card) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, onClose]);

  if (!card) return null;

  const frame = resolveOption2CardFrame(
    card,
    activeUniverse.theme,
    activeUniverse.getAffinityColor,
  );
  const elLabel = isUnitCard(card) ? affinityIndexToElement(card.affinityIndex) : null;
  const displayAffinity = isUnitCard(card)
    ? activeUniverse.getAffinityLabel(card.affinityIndex)
    : null;
  const displayTag = isUnitCard(card)
    ? activeUniverse.getTagLabel(card.tagIndex)
    : null;
  const displayCategory = activeUniverse.formatCategory(card.category);
  const displaySubtype = activeUniverse.formatSubtype(card.category, card.subtype);
  const copies = getCardCopyCountById(deck, card.id);
  const addCheck = canAddCardToDeck(deck, card.id);
  const zone: 'reserve' | 'evolution' =
    card.category === 'Evolved Unit' ? 'evolution' : 'reserve';

  return (
    <div
      data-deck-card-inspector="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          borderColor: frame.outerBorder,
          background: frame.background,
          boxShadow: `${frame.boxShadow}, 0 20px 50px rgba(0,0,0,0.9)`,
        }}
        className="hand-scroll relative max-h-[88dvh] w-full max-w-[min(92vw,600px)] overflow-y-auto rounded-2xl border-2 p-4 [@media(max-height:480px)]:p-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/85">
              {card.deckZone} • In Deck: {copies}/{MAX_COPIES_PER_CARD_NAME}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <h3 className="truncate text-base font-extrabold text-slate-50">
                {card.name}
              </h3>
              {frame.tier === 'EVOLVED' && (
                <span className="rounded border border-amber-200/75 bg-amber-500/20 px-1.5 py-0.5 text-[8px] font-black uppercase text-amber-100">
                  ♛ EVO
                </span>
              )}
              {isUnitCard(card) && <LevelCrest level={card.level} />}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[30px] shrink-0 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-300 hover:border-slate-500 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* Landscape 2-Column Details Body */}
        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr]">
          {/* Left: Art + Stats */}
          <div className="space-y-2">
            <div
              className="relative aspect-[16/11] w-full overflow-hidden rounded-lg border bg-slate-950"
              style={{ borderColor: `${frame.outerBorder}88` }}
            >
              <CardArtImage imagePath={card.imagePath} alt={card.name} />
            </div>

            {isUnitCard(card) && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/90 px-3 py-1.5 font-mono text-xs">
                <div className="inline-flex items-center gap-1">
                  <SwordIcon className="h-3 w-3 text-amber-300" />
                  <span className="text-[10px] text-slate-400">ATK</span>
                  <span className="font-extrabold text-white">{card.atk}</span>
                </div>
                <div className="inline-flex items-center gap-1">
                  <ShieldIcon className="h-3 w-3 text-cyan-300" />
                  <span className="text-[10px] text-slate-400">DEF</span>
                  <span className="font-extrabold text-sky-200">{card.def}</span>
                </div>
              </div>
            )}
          </div>

          {/* Right: Meta + Rules + Add/Remove */}
          <div className="flex min-w-0 flex-col justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span
                  className="rounded border bg-slate-950/85 px-1.5 py-0.5 font-bold"
                  style={{ borderColor: `${frame.outerBorder}88`, color: frame.outerBorder }}
                >
                  {displayCategory}
                  {displaySubtype && displaySubtype !== displayCategory
                    ? ` • ${displaySubtype}`
                    : ''}
                </span>
                {elLabel && displayAffinity && (
                  <span
                    className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-bold"
                    style={{
                      borderColor: `${frame.outerBorder}78`,
                      backgroundColor: `${frame.outerBorder}20`,
                      color: frame.outerBorder,
                    }}
                  >
                    <ElementIcon element={elLabel} className="h-3 w-3" />
                    {displayAffinity}
                  </span>
                )}
                {displayTag && (
                  <span className="rounded border border-slate-700 bg-slate-900/90 px-1.5 py-0.5 font-semibold text-slate-300">
                    {displayTag}
                  </span>
                )}
                {isUnimplementedCustomEffect(card) && (
                  <span className="rounded border border-amber-400/70 bg-amber-950/70 px-1.5 py-0.5 font-bold text-amber-200">
                    ⚠ Needs Engine Code
                  </span>
                )}
              </div>

              {card.category === 'Evolved Unit' && (
                <div className="mt-1.5 rounded-md border border-amber-300/45 bg-amber-950/30 px-2.5 py-1 text-[11px] font-semibold text-amber-100">
                  ✦ Materials:{' '}
                  {card.materials
                    .map((m) => activeUniverse.getCardById(m)?.name ?? m)
                    .join(' + ')}
                </div>
              )}

              <p className="mt-2 rounded-lg border border-slate-800/90 bg-slate-950/90 p-2.5 text-xs leading-relaxed text-slate-200">
                {activeUniverse.formatCardText(card)}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={copies === 0}
                onClick={() => onRemove(card.id, zone)}
                className="min-h-[36px] rounded-lg border border-rose-500/60 bg-rose-950/70 py-2 text-xs font-extrabold text-rose-200 transition hover:bg-rose-900/80 disabled:cursor-not-allowed disabled:opacity-40"
              >
                − Remove Copy
              </button>
              <button
                type="button"
                disabled={!addCheck.allowed}
                onClick={() => onAdd(card.id)}
                className="min-h-[36px] rounded-lg border border-emerald-400/70 bg-emerald-700/80 py-2 text-xs font-extrabold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {addCheck.allowed ? '+ Add Copy' : addCheck.reason ?? 'Cannot Add'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

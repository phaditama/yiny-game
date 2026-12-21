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
import { CATEGORY_THEMES, ELEMENT_THEMES } from '../styles';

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
  if (!card) return null;

  const elLabel = isUnitCard(card) ? affinityIndexToElement(card.affinityIndex) : null;
  const displayAffinity = isUnitCard(card)
    ? activeUniverse.getAffinityLabel(card.affinityIndex)
    : null;
  const displayTag = isUnitCard(card)
    ? activeUniverse.getTagLabel(card.tagIndex)
    : null;
  const displayCategory = activeUniverse.formatCategory(card.category);
  const displaySubtype = activeUniverse.formatSubtype(card.category, card.subtype);
  const elTheme = elLabel ? ELEMENT_THEMES[elLabel] : null;
  const catTheme = CATEGORY_THEMES[card.category];
  const copies = getCardCopyCountById(deck, card.id);
  const addCheck = canAddCardToDeck(deck, card.id);
  const zone: 'reserve' | 'evolution' =
    card.category === 'Evolved Unit' ? 'evolution' : 'reserve';

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-[430px]">
      <div className="rounded-t-2xl border-t border-amber-400/50 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-3.5 shadow-[0_-10px_35px_rgba(0,0,0,0.85)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">
              {card.deckZone} • In Deck: {copies}/{MAX_COPIES_PER_CARD_NAME}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <h3 className="truncate text-base font-extrabold text-slate-50">
                {card.name}
              </h3>
              {isUnitCard(card) && <LevelCrest level={card.level} />}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className={`rounded border px-1.5 py-0.5 font-bold ${catTheme.badge}`}>
                {displayCategory}
                {displaySubtype && displaySubtype !== displayCategory
                  ? ` • ${displaySubtype}`
                  : ''}
              </span>
              {elTheme && elLabel && displayAffinity && (
                <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-bold ${elTheme.badge}`}>
                  <ElementIcon element={elLabel} className="h-3 w-3" />
                  {displayAffinity}
                </span>
              )}
              {displayTag && (
                <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-semibold text-slate-300">
                  {displayTag}
                </span>
              )}
              {isUnimplementedCustomEffect(card) && (
                <span className="rounded border border-amber-400/70 bg-amber-950/70 px-1.5 py-0.5 font-bold text-amber-200">
                  ⚠ Needs Engine Code
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-300 hover:border-slate-500 hover:text-white"
          >
            ✕
          </button>
        </div>

        {card.imagePath && (
          <div className="relative mt-2 h-28 w-full overflow-hidden rounded-lg border border-amber-400/35 bg-slate-950">
            <CardArtImage imagePath={card.imagePath} alt={card.name} />
          </div>
        )}

        {isUnitCard(card) && (
          <div className="mt-2.5 flex items-center gap-4 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 font-mono text-xs">
            <div className="inline-flex items-center gap-1">
              <SwordIcon className="h-3 w-3 text-amber-300" />
              <span className="text-[10px] text-slate-400">ATK </span>
              <span className="font-extrabold text-white">{card.atk}</span>
            </div>
            <div className="inline-flex items-center gap-1">
              <ShieldIcon className="h-3 w-3 text-cyan-300" />
              <span className="text-[10px] text-slate-400">DEF </span>
              <span className="font-extrabold text-sky-200">{card.def}</span>
            </div>
          </div>
        )}

        {card.category === 'Evolved Unit' && (
          <div className="mt-1.5 rounded-md border border-violet-400/40 bg-violet-950/30 px-2.5 py-1 text-[11px] font-semibold text-violet-200">
            ✦ Materials:{' '}
            {card.materials
              .map((m) => activeUniverse.getCardById(m)?.name ?? m)
              .join(' + ')}
          </div>
        )}

        <p className="mt-2 rounded-lg border border-slate-800/90 bg-slate-950/80 p-2.5 text-xs leading-relaxed text-slate-200">
          {activeUniverse.formatCardText(card)}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={copies === 0}
            onClick={() => onRemove(card.id, zone)}
            className="rounded-lg border border-rose-500/60 bg-rose-950/70 py-2 text-xs font-extrabold text-rose-200 transition hover:bg-rose-900/80 disabled:cursor-not-allowed disabled:opacity-40"
          >
            − Remove Copy
          </button>
          <button
            type="button"
            disabled={!addCheck.allowed}
            onClick={() => onAdd(card.id)}
            className="rounded-lg border border-emerald-400/70 bg-emerald-700/80 py-2 text-xs font-extrabold text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {addCheck.allowed ? '+ Add Copy' : addCheck.reason ?? 'Cannot Add'}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { affinityIndexToElement, isUnitCard, requireCardById } from '../../data';
import {
  getDiscardPromptView,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '../../engine';
import { getEmptyDeploymentSlots, getLegalEvolutionOptions, opponentId } from '../helpers';
import { ELEMENT_THEMES } from '../styles';

interface PromptModalProps {
  state: GameState;
  onResolveSelection: (payload: {
    selectedInstanceIds?: string[];
    selectedSlot?: ZoneSlotIndex;
  }) => void;
}

export function PromptModal({ state, onResolveSelection }: PromptModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const prompt = state.pendingPrompt;

  const promptSignature =
    prompt && prompt.type === 'SELECT_DISCARD'
      ? `${prompt.playerId}-${prompt.target}-${prompt.targetPlayerId}-${prompt.count}-${prompt.reason}-${state.turnNumber}-${state.log.length}`
      : 'none';

  useEffect(() => {
    setSelectedIds([]);
  }, [promptSignature]);

  if (!prompt || prompt.type === 'CLASH_RESPONSE') return null;

  const player = state.players[prompt.playerId];
  const opp = state.players[opponentId(prompt.playerId)];

  if (prompt.type === 'SELECT_DISCARD') {
    const cardViews = getDiscardPromptView(state) ?? [];
    const targetPlayer = state.players[prompt.targetPlayerId];
    const isOpponentBlind =
      prompt.target === 'opponent' && !prompt.revealHandBeforePick;
    const isOpponentRevealed =
      prompt.target === 'opponent' && prompt.revealHandBeforePick;

    const toggle = (id: string) => {
      setSelectedIds((prev) => {
        if (prev.includes(id)) return prev.filter((x) => x !== id);
        if (prev.length >= prompt.count) {
          return [...prev.slice(1), id];
        }
        return [...prev, id];
      });
    };

    const submit = () => {
      if (selectedIds.length !== prompt.count) return;
      const chosen = [...selectedIds];
      setSelectedIds([]);
      onResolveSelection({ selectedInstanceIds: chosen });
    };

    const eyebrow =
      prompt.reason === 'END_PHASE_HAND_LIMIT'
        ? 'End Phase Hand Limit (Max 6)'
        : prompt.reason === 'SUNKEN_ORACLE_REVEAL'
          ? state.combat?.step === 'ON_REVEAL'
            ? '✦ Step 4 • Sunken Oracle On Reveal (Before Damage)'
            : 'Sunken Oracle — On Reveal'
          : isOpponentBlind
            ? `${prompt.sourceCardName ?? 'Discard Effect'} • Blind Opponent Discard`
            : isOpponentRevealed
              ? `${prompt.sourceCardName ?? 'Discard Effect'} • Revealed Opponent Hand`
              : `${prompt.sourceCardName ?? 'Discard Effect'} • Own Hand Discard`;

    const heading =
      prompt.target === 'self'
        ? `${player.name}: Discard ${prompt.count} Card${prompt.count > 1 ? 's' : ''}`
        : isOpponentBlind
          ? `${player.name}: Pick ${prompt.count} Hidden Card${prompt.count > 1 ? 's' : ''} from ${targetPlayer.name}`
          : `${player.name}: Discard ${prompt.count} Card${prompt.count > 1 ? 's' : ''} from ${targetPlayer.name}'s Hand`;

    return (
      <div
        data-prompt-modal="SELECT_DISCARD"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      >
        <div
          className={`hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,620px)] overflow-y-auto rounded-2xl border bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3 ${
            isOpponentBlind
              ? 'border-pink-400/70'
              : isOpponentRevealed
                ? 'border-cyan-400/70'
                : 'border-amber-400/60'
          }`}
        >
          <p
            className={`text-[10px] font-bold uppercase tracking-wider ${
              isOpponentBlind
                ? 'text-fuchsia-300'
                : isOpponentRevealed
                  ? 'text-cyan-300'
                  : 'text-amber-300'
            }`}
          >
            {eyebrow}
          </p>
          <h3 className="mt-1 text-base font-extrabold text-white">{heading}</h3>

          {isOpponentBlind ? (
            <>
              <p className="mt-1 text-[11px] text-slate-400">
                Cards are face-down. Your blind selection will be revealed to both players and sent to {targetPlayer.name}&apos;s Discard Zone.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {cardViews.map((view, idx) => {
                  const active = selectedIds.includes(view.instanceId);
                  return (
                    <button
                      key={view.instanceId}
                      type="button"
                      onClick={() => toggle(view.instanceId)}
                      className={`flex h-24 flex-col items-center justify-center rounded-xl border bg-gradient-to-b transition active:scale-95 ${
                        active
                          ? 'border-fuchsia-300 from-fuchsia-950 via-purple-950 to-slate-950 ring-2 ring-fuchsia-400 shadow-[0_0_14px_rgba(232,121,249,0.5)]'
                          : 'border-indigo-500/40 from-slate-900 via-indigo-950/70 to-slate-950 hover:border-fuchsia-400/60'
                      }`}
                    >
                      <span className="text-lg text-fuchsia-300">❖</span>
                      <span className="mt-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-200">
                        Card #{idx + 1}
                      </span>
                      <span className="mt-0.5 text-[9px] font-semibold text-fuchsia-300/80">
                        {active ? 'Selected' : 'Hidden'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="hand-scroll mt-3 grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 [@media(max-height:480px)]:max-h-40">
              {cardViews.map((view) => {
                if (!view.cardId) return null;
                const card = requireCardById(view.cardId);
                const el = isUnitCard(card)
                  ? ELEMENT_THEMES[affinityIndexToElement(card.affinityIndex)]
                  : null;
                const active = selectedIds.includes(view.instanceId);
                return (
                  <button
                    key={view.instanceId}
                    type="button"
                    onClick={() => toggle(view.instanceId)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                      active
                        ? 'border-rose-400 bg-rose-950/60 text-white'
                        : 'border-slate-800 bg-slate-900/80 text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="font-bold">
                        {el?.symbol ? `${el.symbol} ` : ''}
                        {card.name}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {card.category}
                        {isUnitCard(card)
                          ? ` • ◆${card.level} • ATK ${card.atk} / DEF ${card.def}`
                          : card.subtype
                            ? ` • ${card.subtype}`
                            : ''}
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-bold">
                      {active ? '✕ Discard' : 'Select'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={selectedIds.length !== prompt.count}
            onClick={submit}
            className={`mt-3 w-full rounded-xl py-2 text-xs font-extrabold text-white transition disabled:opacity-40 ${
              isOpponentBlind
                ? 'bg-fuchsia-600 hover:bg-fuchsia-500'
                : 'bg-amber-600 hover:bg-amber-500'
            }`}
          >
            {isOpponentBlind
              ? `Reveal & Discard (${selectedIds.length}/${prompt.count})`
              : `Confirm Discard (${selectedIds.length}/${prompt.count})`}
          </button>
        </div>
      </div>
    );
  }

  if (prompt.type === 'SELECT_RESERVE_CARD') {
    const eligible = player.reserveZone.filter((c) =>
      prompt.eligibleInstanceIds.includes(c.instanceId),
    );
    return (
      <div
        data-prompt-modal="SELECT_RESERVE_CARD"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      >
        <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,620px)] overflow-y-auto rounded-2xl border border-cyan-400/60 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
            {prompt.sourceCardName ?? 'Riptide Stalker'} — Search Reserve
          </p>
          <h3 className="mt-1 text-base font-extrabold text-white">
            {player.name}: Add 1 Matching Card to Hand
          </h3>
          <div className="hand-scroll mt-3 grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 [@media(max-height:480px)]:max-h-40">
            {eligible.map((inst) => {
              const card = requireCardById(inst.cardId);
              return (
                <button
                  key={inst.instanceId}
                  type="button"
                  onClick={() =>
                    onResolveSelection({ selectedInstanceIds: [inst.instanceId] })
                  }
                  className="flex w-full items-center justify-between rounded-lg border border-cyan-500/40 bg-cyan-950/40 px-3 py-2 text-left text-xs text-white transition hover:bg-cyan-900/50"
                >
                  <div>
                    <div className="font-bold">{card.name}</div>
                    {isUnitCard(card) && (
                      <div className="text-[10px] text-cyan-200/80">
                        ◆{card.level} • ATK {card.atk} / DEF {card.def}
                      </div>
                    )}
                  </div>
                  <span className="font-bold text-cyan-300">Add ▸</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (prompt.type === 'SELECT_ENEMY_UNIT') {
    const actionKind = prompt.actionKind ?? 'SWITCH_STANCE';
    const heading =
      actionKind === 'DESTROY_UNIT'
        ? 'Destroy 1 Enemy Unit'
        : actionKind === 'RETURN_TO_HAND'
          ? 'Return 1 Enemy Unit to Hand'
          : actionKind === 'EXILE_TO_VOID'
            ? 'Exile 1 Enemy Unit to Void Zone'
            : actionKind === 'MODIFY_STATS'
              ? 'Modify 1 Enemy Unit Until End of Turn'
              : `Switch 1 Enemy Unit to ${prompt.toStance === 'ATTACK' ? 'Attack' : 'Defense'} Stance`;
    const btnTag =
      actionKind === 'DESTROY_UNIT'
        ? 'Destroy ▸'
        : actionKind === 'RETURN_TO_HAND'
          ? 'Bounce ▸'
          : actionKind === 'EXILE_TO_VOID'
            ? 'Exile ▸'
            : actionKind === 'MODIFY_STATS'
              ? 'Apply ▸'
              : prompt.toStance === 'ATTACK'
                ? '→ ATK'
                : '→ DEF';

    return (
      <div
        data-prompt-modal="SELECT_ENEMY_UNIT"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      >
        <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,600px)] overflow-y-auto rounded-2xl border border-amber-400/60 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
            {prompt.sourceCardName ?? 'Stonecall Shaman'} — Select Target
          </p>
          <h3 className="mt-1 text-base font-extrabold text-white">{heading}</h3>
          <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {prompt.eligibleSlots.map((slot) => {
              const u = opp.deploymentZones[slot]!;
              const card = requireCardById(u.instance.cardId);
              const el = isUnitCard(card)
                ? ELEMENT_THEMES[affinityIndexToElement(card.affinityIndex)]
                : null;
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => onResolveSelection({ selectedSlot: slot })}
                  className="flex w-full items-center justify-between rounded-lg border border-amber-500/40 bg-slate-900 px-3 py-2 text-left text-xs text-white hover:bg-amber-950/50"
                >
                  <div>
                    <div className="font-bold">
                      {el?.symbol} {card.name} (Zone {slot + 1})
                    </div>
                    {isUnitCard(card) && (
                      <div className="text-[10px] text-slate-400">
                        ATK {card.atk} / DEF {card.def}
                      </div>
                    )}
                  </div>
                  <span className="font-bold text-amber-300">{btnTag}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (prompt.type === 'SELECT_ENEMY_SET_STRATEGY') {
    const isDestroy = prompt.actionKind === 'DESTROY_BACKROW';
    return (
      <div
        data-prompt-modal="SELECT_ENEMY_SET_STRATEGY"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      >
        <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,600px)] overflow-y-auto rounded-2xl border border-emerald-400/60 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            {prompt.sourceCardName ?? 'Tempest Herald'} — Backrow Target
          </p>
          <h3 className="mt-1 text-base font-extrabold text-white">
            {isDestroy
              ? 'Destroy 1 Set Enemy Strategy Card'
              : 'Return 1 Set Enemy Strategy Card to Hand'}
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {prompt.eligibleSlots.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => onResolveSelection({ selectedSlot: slot })}
                className="flex w-full items-center justify-between rounded-lg border border-emerald-500/40 bg-slate-900 px-3 py-2.5 text-left text-xs text-white hover:bg-emerald-950/50"
              >
                <span className="font-bold">
                  ❖ {opp.name}&apos;s Set Card (Strategy Zone {slot + 1})
                </span>
                <span className="font-bold text-emerald-300">
                  {isDestroy ? 'Destroy ▸' : 'Bounce ▸'}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (prompt.type === 'SELECT_FALLEN_CARD') {
    const targetOwner = state.players[prompt.targetPlayerId];
    const eligible = targetOwner.fallenZone.filter((c) =>
      prompt.eligibleInstanceIds.includes(c.instanceId),
    );
    const isExile = prompt.actionKind === 'EXILE_TO_VOID';
    return (
      <div
        data-prompt-modal="SELECT_FALLEN_CARD"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
      >
        <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,620px)] overflow-y-auto rounded-2xl border border-violet-400/60 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-violet-300">
            {prompt.sourceCardName ?? 'Effect'} — Discard Zone
          </p>
          <h3 className="mt-1 text-base font-extrabold text-white">
            {isExile
              ? `${player.name}: Exile 1 Card from ${targetOwner.name}'s Discard Zone`
              : `${player.name}: Recover 1 Card from Discard Zone to Hand`}
          </h3>
          <div className="hand-scroll mt-3 grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 [@media(max-height:480px)]:max-h-40">
            {eligible.map((inst) => {
              const card = requireCardById(inst.cardId);
              return (
                <button
                  key={inst.instanceId}
                  type="button"
                  onClick={() =>
                    onResolveSelection({ selectedInstanceIds: [inst.instanceId] })
                  }
                  className="flex w-full items-center justify-between rounded-lg border border-violet-500/40 bg-violet-950/40 px-3 py-2 text-left text-xs text-white transition hover:bg-violet-900/50"
                >
                  <div>
                    <div className="font-bold">{card.name}</div>
                    {isUnitCard(card) && (
                      <div className="text-[10px] text-violet-200/80">
                        ◆{card.level} • ATK {card.atk} / DEF {card.def}
                      </div>
                    )}
                  </div>
                  <span className="font-bold text-violet-300">
                    {isExile ? 'Exile ▸' : 'Recover ▸'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return null;
}

interface EvolutionModalProps {
  state: GameState;
  playerId: PlayerId;
  onConfirm: (payload: {
    evolutionInstanceId: string;
    materialInstanceIds: string[];
    targetDeploymentSlot: ZoneSlotIndex;
  }) => void;
  onCancel: () => void;
}

function buildDefaultMaterials(
  opt: ReturnType<typeof getLegalEvolutionOptions>[number] | undefined,
): Record<number, string> {
  const init: Record<number, string> = {};
  if (!opt) return init;
  const used = new Set<string>();
  opt.materialChoices.forEach((m, idx) => {
    const firstUnused =
      m.candidates.find((c) => !used.has(c.instance.instanceId)) ??
      m.candidates[0];
    if (firstUnused) {
      init[idx] = firstUnused.instance.instanceId;
      used.add(firstUnused.instance.instanceId);
    }
  });
  return init;
}

export function EvolutionModal({
  state,
  playerId,
  onConfirm,
  onCancel,
}: EvolutionModalProps) {
  const options = getLegalEvolutionOptions(state, playerId).filter(
    (o) => o.canEvolve,
  );
  const [selectedEvoId, setSelectedEvoId] = useState<string>(
    options[0]?.evoInstance.instanceId ?? '',
  );
  const currentOpt =
    options.find((o) => o.evoInstance.instanceId === selectedEvoId) ?? options[0];

  const [chosenMaterials, setChosenMaterials] = useState<Record<number, string>>(
    () => buildDefaultMaterials(currentOpt),
  );
  const [targetSlot, setTargetSlot] = useState<ZoneSlotIndex>(0);

  if (!currentOpt) return null;

  const handleSelectEvo = (evoId: string) => {
    setSelectedEvoId(evoId);
    const nextOpt = options.find((o) => o.evoInstance.instanceId === evoId);
    setChosenMaterials(buildDefaultMaterials(nextOpt));
  };

  // Compute valid Deployment Zone slots (empty slots OR slots vacated by selected field materials)
  const selectedMatIds = currentOpt.materialChoices.map(
    (m, idx) => chosenMaterials[idx] ?? m.candidates[0]?.instance.instanceId,
  );
  const vacatedSlots = new Set<ZoneSlotIndex>();
  currentOpt.materialChoices.forEach((m, idx) => {
    const picked = m.candidates.find(
      (c) => c.instance.instanceId === selectedMatIds[idx],
    );
    if (picked?.source === 'FIELD' && picked.slot !== undefined) {
      vacatedSlots.add(picked.slot);
    }
  });
  const emptySlots = getEmptyDeploymentSlots(state, playerId);
  const validDeploySlots: ZoneSlotIndex[] = ([0, 1, 2] as const).filter(
    (s) => emptySlots.includes(s) || vacatedSlots.has(s),
  );

  const effectiveSlot = validDeploySlots.includes(targetSlot)
    ? targetSlot
    : validDeploySlots[0];

  return (
    <div
      data-prompt-modal="EVOLUTION"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
    >
      <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,600px)] overflow-y-auto rounded-2xl border border-violet-400/70 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-violet-300">
          Rite of Convergence — Evolve
        </p>
        <h3 className="mt-1 text-base font-extrabold text-white">
          Summon {currentOpt.evoName}
        </h3>

        {options.length > 1 && (
          <div className="mt-2 flex gap-1.5">
            {options.map((o) => (
              <button
                key={o.evoInstance.instanceId}
                type="button"
                onClick={() => handleSelectEvo(o.evoInstance.instanceId)}
                className={`rounded-md border px-2 py-1 text-xs font-bold ${
                  o.evoInstance.instanceId === currentOpt.evoInstance.instanceId
                    ? 'border-violet-400 bg-violet-900/60 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                {o.evoName}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 space-y-2.5">
          {currentOpt.materialChoices.map((mat, idx) => (
            <div key={mat.materialName}>
              <div className="text-[10px] font-bold uppercase text-slate-400">
                Material {idx + 1}: {mat.materialName}
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {mat.candidates.map((cand) => {
                  const picked = selectedMatIds[idx] === cand.instance.instanceId;
                  return (
                    <button
                      key={cand.instance.instanceId}
                      type="button"
                      onClick={() =>
                        setChosenMaterials((prev) => ({
                          ...prev,
                          [idx]: cand.instance.instanceId,
                        }))
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                        picked
                          ? 'border-violet-400 bg-violet-900/70 text-white'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      {cand.source === 'HAND'
                        ? 'From Hand'
                        : `Unit Zone ${(cand.slot ?? 0) + 1}`}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          <div>
            <div className="text-[10px] font-bold uppercase text-slate-400">
              Target Unit Zone
            </div>
            <div className="mt-1 flex gap-2">
              {validDeploySlots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setTargetSlot(slot)}
                  className={`flex-1 rounded-lg border py-1.5 text-xs font-bold ${
                    effectiveSlot === slot
                      ? 'border-amber-400 bg-amber-900/50 text-amber-100'
                      : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                >
                  Zone {slot + 1}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-bold text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={effectiveSlot === undefined}
            onClick={() =>
              onConfirm({
                evolutionInstanceId: currentOpt.evoInstance.instanceId,
                materialInstanceIds: selectedMatIds,
                targetDeploymentSlot: effectiveSlot,
              })
            }
            className="flex-1 rounded-xl bg-violet-600 py-2 text-xs font-extrabold text-white hover:bg-violet-500"
          >
            Evolve!
          </button>
        </div>
      </div>
    </div>
  );
}

import { requireCardById } from '../../data';
import {
  getEffectiveStats,
  previewCombat,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '../../engine';
import { opponentId } from '../helpers';
import { ShieldIcon, SwordIcon } from './CardIcons';

interface CombatPreviewModalProps {
  state: GameState;
  playerId: PlayerId;
  attackerSlot: ZoneSlotIndex;
  targetSlot: ZoneSlotIndex | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function CombatPreviewModal({
  state,
  playerId,
  attackerSlot,
  targetSlot,
  onConfirm,
  onCancel,
}: CombatPreviewModalProps) {
  const defenderPlayer = opponentId(playerId);
  const attackerUnit = state.players[playerId].deploymentZones[attackerSlot];
  if (!attackerUnit) return null;

  const attackerCard = requireCardById(attackerUnit.instance.cardId);
  const defenderUnit =
    targetSlot !== null
      ? state.players[defenderPlayer].deploymentZones[targetSlot]
      : null;

  const isConcealedTarget = defenderUnit !== null && !defenderUnit.faceUp;
  const attackerStats = getEffectiveStats(state, playerId, attackerSlot);
  const preview = isConcealedTarget
    ? null
    : previewCombat(state, playerId, attackerSlot, defenderPlayer, targetSlot);

  const badgeMap = {
    BREAK: {
      label: 'BREAK +300 • PIERCE',
      cls: 'border-amber-300 bg-gradient-to-r from-rose-700 via-orange-600 to-amber-600 text-white shadow-[0_0_14px_rgba(249,115,22,0.55)]',
    },
    FORTIFY: {
      label: 'FORTIFY +500 DEF',
      cls: 'border-cyan-200 bg-gradient-to-r from-cyan-800 to-slate-800 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.45)]',
    },
    OPEN_FLANK: {
      label: 'OPEN FLANK',
      cls: 'border-amber-300 bg-gradient-to-r from-amber-700 to-yellow-700 text-amber-50 shadow-[0_0_12px_rgba(245,158,11,0.45)]',
    },
    NEUTRAL: {
      label: targetSlot === null ? 'DIRECT ATTACK' : 'NEUTRAL CLASH',
      cls: 'border-slate-600 bg-slate-900 text-slate-200',
    },
  };

  return (
    <div
      data-combat-preview-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
    >
      <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(90vw,540px)] overflow-y-auto rounded-2xl border border-amber-400/55 bg-gradient-to-b from-[#111727] via-[#090d17] to-[#05070e] p-4 shadow-[0_0_45px_rgba(0,0,0,0.9)] [@media(max-height:480px)]:p-3">
        <div className="text-center">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-[10px] font-black uppercase tracking-wider ${
              preview
                ? badgeMap[preview.outcome].cls
                : 'border-indigo-400/60 bg-indigo-950/70 text-indigo-200'
            }`}
          >
            {preview
              ? badgeMap[preview.outcome].label
              : '◈ ATTACK CONCEALED UNIT'}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl border border-amber-500/20 bg-slate-950/80 p-3 text-center">
          <div>
            <div className="truncate text-xs font-extrabold text-amber-200">
              {attackerCard.name}
            </div>
            <div className="mt-1 inline-flex items-center justify-center gap-1 font-mono text-sm font-black text-white">
              <SwordIcon className="h-3.5 w-3.5 text-amber-300" />
              <span>{preview ? preview.attackerEffectiveAtk : attackerStats?.atk}</span>
            </div>
            {preview && preview.attackerBreakBonus > 0 && (
              <div className="text-[10px] font-extrabold text-amber-300">
                +{preview.attackerBreakBonus} Break
              </div>
            )}
          </div>

          <div className="text-sm font-black text-rose-400">VS</div>

          <div>
            {targetSlot === null ? (
              <>
                <div className="truncate text-xs font-extrabold text-rose-200">
                  {state.players[defenderPlayer].name}
                </div>
                <div className="mt-1 font-mono text-sm font-black text-rose-300">
                  {state.players[defenderPlayer].hp.toLocaleString()} HP
                </div>
              </>
            ) : isConcealedTarget ? (
              <>
                <div className="text-xs font-extrabold text-indigo-200">
                  Concealed Unit
                </div>
                <div className="mt-1 inline-flex items-center justify-center gap-1 font-mono text-sm font-bold text-indigo-300">
                  <ShieldIcon className="h-3.5 w-3.5 text-indigo-300" />
                  <span>???</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Flips Step 3 • Special Units resolve before Damage
                </div>
              </>
            ) : (
              <>
                <div className="truncate text-xs font-extrabold text-sky-200">
                  {requireCardById(defenderUnit!.instance.cardId).name}
                </div>
                <div className="mt-1 inline-flex items-center justify-center gap-1 font-mono text-sm font-black text-white">
                  {defenderUnit!.stance === 'ATTACK' ? (
                    <SwordIcon className="h-3.5 w-3.5 text-amber-300" />
                  ) : (
                    <ShieldIcon className="h-3.5 w-3.5 text-cyan-300" />
                  )}
                  <span>{preview?.defenderEffectiveStat}</span>
                </div>
                {preview && preview.defenderFortifyBonus > 0 && (
                  <div className="text-[10px] font-extrabold text-cyan-300">
                    +{preview.defenderFortifyBonus} Fortify
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {preview && (
          <div className="mt-2.5 space-y-1 text-center text-xs text-slate-300">
            {preview.defenderDamage > 0 && (
              <p className="font-bold text-emerald-300">
                Projected: Deal {preview.defenderDamage} Combat Damage
                {preview.hasPiercing && defenderUnit?.stance === 'DEFENSE'
                  ? ' (Piercing!)'
                  : ''}
              </p>
            )}
            {preview.attackerDamage > 0 && (
              <p className="font-bold text-rose-400">
                Warning: Take {preview.attackerDamage} Recoil Combat Damage!
              </p>
            )}
            {preview.attackerDamage === 0 && preview.defenderDamage === 0 && (
              <p className="text-slate-400">
                {preview.defenderDefeated && preview.attackerDefeated
                  ? 'Projected: Mutual Destruction (0 HP Damage)'
                  : preview.defenderDefeated
                    ? 'Projected: Enemy Defeated (0 HP Damage)'
                    : 'Projected: No Unit Destroyed (0 HP Damage)'}
              </p>
            )}
          </div>
        )}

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
            onClick={onConfirm}
            className="flex-1 rounded-xl bg-gradient-to-r from-rose-600 to-orange-600 py-2 text-xs font-extrabold text-white shadow hover:from-rose-500 hover:to-orange-500"
          >
            Declare Attack!
          </button>
        </div>
      </div>
    </div>
  );
}

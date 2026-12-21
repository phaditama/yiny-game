import { useMemo, useState } from 'react';
import {
  ALL_AFFINITY_INDICES,
  ALL_TAG_INDICES,
  type AuraLockMode,
  type CardDefinition,
  type DiscardMode,
  type EffectAiRole,
  type EffectCondition,
  type EffectCost,
  type EffectDamageScaling,
  type EffectDefinition,
  type EffectStep,
  type EffectTrigger,
  type StatTargetScope,
  type UniverseGlossary,
} from '../../../../src/data/types';
import {
  UNIVERSAL_CATEGORY_LABELS,
  UNIVERSAL_TRIGGER_LABELS,
  generateEffectText,
} from '../../../../src/engine/effectText';
import { validateEffectDefinition } from '../../../../src/engine/effectValidator';
import type { StudioUniverseBundle } from '../api';
import { BlueprintValidatorPanel } from './BlueprintValidatorPanel';

interface EffectsTabProps {
  activeUniverseId: string;
  activeGlossary: UniverseGlossary;
  allUniverses: StudioUniverseBundle[];
  sharedCards: CardDefinition[];
  effects: Record<string, EffectDefinition>;
  selectedEffectId: string;
  onSelectEffect: (id: string) => void;
  onUpdateEffect: (effect: EffectDefinition) => void;
  onCreateEffect: (effect: EffectDefinition) => void;
  onDeleteEffect: (id: string) => void;
  onSaveEffects: () => void;
  savingEffects: boolean;
  dirtyEffects: boolean;
  onJumpToCard: (cardId: string, universeId?: string) => void;
}

const TRIGGERS: EffectTrigger[] = [
  'ON_DEPLOY',
  'ON_REVEAL',
  'ON_FALLEN',
  'ACTIVE_OPT',
  'ONGOING',
  'INSTANT',
  'RELIC',
  'AURA',
  'DIVINE_INTERVENTION',
  'SNARE',
  'COUNTER',
];

const AI_ROLES: EffectAiRole[] = [
  'REMOVAL',
  'BUFF',
  'BURN',
  'HEAL',
  'DRAW',
  'DISCARD',
  'NEGATE',
  'EVOLVE',
  'TERRAIN',
  'UTILITY',
];

const STEP_ACTIONS: Array<{ value: EffectStep['action']; label: string }> = [
  { value: 'MODIFY_STATS', label: 'Modify Stats (ATK / DEF / Relic Burn)' },
  { value: 'MODIFY_STATS_PAY_HP', label: 'Modify Stats — Pay HP (ER-56)' },
  { value: 'GRANT_KEYWORD', label: 'Grant Keyword (Piercing)' },
  { value: 'DESTROY_UNIT', label: 'Destroy Unit (Single / Lowest / All / Void)' },
  { value: 'DESTROY_BACKROW', label: 'Destroy Strategy Backrow' },
  { value: 'RETURN_TO_HAND', label: 'Return to Hand / Evolution Zone (ER-07)' },
  { value: 'AUTO_RETURN_TO_HAND_END', label: 'Auto-Return to Hand at End Phase (ER-49)' },
  { value: 'RETURN_STRATEGY_TO_HAND', label: 'Return Strategy Cards to Hand (ER-40)' },
  { value: 'EXILE_TO_VOID', label: 'Exile to Void Zone' },
  { value: 'EXILE_COMBAT_DEFEATED', label: 'Exile Combat-Defeated Units to Void' },
  { value: 'EXILE_FROM_DISCARD', label: 'Exile 1–2 from Discard Zone (ER-10)' },
  { value: 'CHANGE_STANCE', label: 'Change Stance (ER-08)' },
  { value: 'SWITCH_STANCE', label: 'Switch Stance (Legacy / Starter)' },
  { value: 'FORCE_CONCEAL', label: 'Force Conceal Face-Down (ER-50 / ER-58)' },
  { value: 'AURA_LOCK', label: 'Aura / Field Lock (ER-17 / 34 / 41 / 59)' },
  { value: 'DEAL_EFFECT_DAMAGE', label: 'Deal Effect Damage (Flat / Scaled)' },
  { value: 'REFLECT_ATTACK_DAMAGE', label: 'Reflect Attack Damage Snare (ER-44)' },
  { value: 'TRIBUTE_FOR_DAMAGE', label: 'Sacrifice Unit for Effect Damage (ER-27)' },
  { value: 'HEAL_HP', label: 'Heal HP (ER-11)' },
  { value: 'DRAW_CARDS', label: 'Draw Cards (ER-11)' },
  { value: 'DRAW_TO_COUNT', label: 'Draw Until Hand Count (ER-53)' },
  { value: 'COST_SKIP_NEXT_DRAW', label: 'Skip Next Draw Phase Cost (ER-46)' },
  { value: 'DISCARD', label: 'Discard Hand (Own / Blind / Revealed)' },
  { value: 'SEARCH_RESERVE', label: 'Search Reserve Zone (ER-21 / ER-51)' },
  { value: 'RECOVER_FROM_FALLEN', label: 'Recover from Discard Zone' },
  { value: 'RANK_UP_FROM_DISCARD', label: 'Rank Up from Discard Zone (ER-09 / ER-64)' },
  { value: 'RANK_UP_FROM_HAND', label: 'Rank Up from Hand (ER-52)' },
  { value: 'RANK_UP_FROM_RESERVE', label: 'Rank Up from Reserve Zone (ER-33)' },
  { value: 'MILL_RESERVE', label: 'Mill Top 1–3 of Reserve Zone (ER-47)' },
  { value: 'SHUFFLE_HAND_REDRAW', label: 'Shuffle Hand & Redraw (ER-36)' },
  { value: 'SHUFFLE_DISCARD_TO_RESERVE', label: 'Shuffle Discard into Reserve (ER-55)' },
  { value: 'REVEAL_ALL', label: 'Reveal All Concealed Units (ER-12)' },
  { value: 'CAN_ATTACK_DIRECTLY', label: 'Can Attack Directly (ER-29)' },
  { value: 'MULTI_ATTACK', label: 'Multi-Attack (ER-38)' },
  { value: 'REDIRECT_ATTACK_TARGET', label: 'Redirect Attack / Taunt (ER-54)' },
  { value: 'PROTECT_FROM_DESTRUCTION', label: 'Once/Turn Destruction Protection (ER-26)' },
  { value: 'FRAGILE_IF_TARGETED', label: 'Fragile When Targeted (ER-63)' },
  { value: 'TAKE_CONTROL', label: 'Take Control of Enemy Unit (ER-22)' },
  { value: 'RELIC_STEAL', label: 'Relic Steal Control (ER-24)' },
  { value: 'RELIC_ABSORB_UNIT', label: 'Absorb Enemy Unit as Relic (ER-35)' },
  { value: 'DISABLE_STRATEGY_TYPE', label: 'Disable Spell or Trap Activation (ER-37)' },
  { value: 'PREVENT_COMBAT_DAMAGE', label: 'Prevent Combat Damage (ER-23)' },
  { value: 'PREVENT_ATTACK', label: 'Prevent Opponent Attacks (ER-18)' },
  { value: 'COUNTER_NEGATE_PAY', label: 'Counter Negate + Pay Cost (ER-28)' },
  { value: 'MODAL_CHOICE', label: 'Modal Choice — 2 Options (ER-61)' },
  { value: 'SPECIAL_DEPLOY_TO_OPPONENT', label: 'Special Deploy to Opponent Zone (ER-62)' },
  { value: 'FREE_PROMOTE_CONDITION', label: 'Free Promote Condition (ER-43)' },
  { value: 'EVOLVE_SUMMON', label: 'Evolve Summon (Fusion)' },
  { value: 'NEGATE_ACTIVATION', label: 'Negate Activation (Counter Trap)' },
  { value: 'NEGATE_ATTACK', label: 'Negate Attack (Snare Trap)' },
  { value: 'DESTROY_ATTACKER', label: 'Destroy Attacker (Snare Trap)' },
];

function triggerDisplayLabel(trigger: EffectTrigger): string {
  switch (trigger) {
    case 'ON_FALLEN':
      return `${trigger} (${UNIVERSAL_TRIGGER_LABELS.ON_FALLEN})`;
    case 'DIVINE_INTERVENTION':
      return `${trigger} (${UNIVERSAL_CATEGORY_LABELS.field})`;
    default:
      return trigger;
  }
}

function createDefaultStep(action: EffectStep['action']): EffectStep {
  switch (action) {
    case 'MODIFY_STATS':
      return {
        action: 'MODIFY_STATS',
        target: 'OWN_UNITS',
        atkDelta: 300,
        defDelta: 0,
        duration: 'UNTIL_END_OF_TURN',
      };
    case 'GRANT_KEYWORD':
      return { action: 'GRANT_KEYWORD', target: 'SELF', keyword: 'PIERCING' };
    case 'DESTROY_UNIT':
      return {
        action: 'DESTROY_UNIT',
        target: 'ENEMY_UNIT',
        targetScope: 'SINGLE',
        destination: 'DISCARD',
        filter: 'FACE_UP',
        faceUpOnly: true,
      };
    case 'DESTROY_BACKROW':
      return {
        action: 'DESTROY_BACKROW',
        target: 'ANY_FACEUP_AURA_OR_RELIC',
        skipIfNoTarget: true,
      };
    case 'RETURN_TO_HAND':
      return {
        action: 'RETURN_TO_HAND',
        target: 'ENEMY_UNIT',
        faceUpOnly: true,
        skipIfNoTarget: true,
      };
    case 'AUTO_RETURN_TO_HAND_END':
      return { action: 'AUTO_RETURN_TO_HAND_END' };
    case 'RETURN_STRATEGY_TO_HAND':
      return {
        action: 'RETURN_STRATEGY_TO_HAND',
        target: 'ALL_STRATEGY',
        skipIfNoTarget: true,
      };
    case 'EXILE_TO_VOID':
      return {
        action: 'EXILE_TO_VOID',
        target: 'ENEMY_UNIT',
        faceUpOnly: true,
        skipIfNoTarget: true,
      };
    case 'EXILE_COMBAT_DEFEATED':
      return { action: 'EXILE_COMBAT_DEFEATED' };
    case 'EXILE_FROM_DISCARD':
      return { action: 'EXILE_FROM_DISCARD', target: 'ENEMY_DISCARD', count: 1 };
    case 'CHANGE_STANCE':
      return {
        action: 'CHANGE_STANCE',
        target: 'ENEMY_UNIT',
        stanceFilter: 'ANY',
        toStance: 'TOGGLE',
        faceUpOnly: true,
        skipIfNoTarget: true,
      };
    case 'SWITCH_STANCE':
      return {
        action: 'SWITCH_STANCE',
        target: 'ENEMY_UNIT',
        stanceFilter: 'ATTACK',
        toStance: 'DEFENSE',
        faceUpOnly: true,
        skipIfNoTarget: true,
      };
    case 'FORCE_CONCEAL':
      return { action: 'FORCE_CONCEAL', target: 'ANY_FACE_UP_UNIT', skipIfNoTarget: true };
    case 'AURA_LOCK':
      return { action: 'AURA_LOCK', mode: 'LOCK_ATTACK', atkThreshold: 1500 };
    case 'DEAL_EFFECT_DAMAGE':
      return { action: 'DEAL_EFFECT_DAMAGE', target: 'OPPONENT', amount: 400, scaling: 'FLAT' };
    case 'REFLECT_ATTACK_DAMAGE':
      return { action: 'REFLECT_ATTACK_DAMAGE' };
    case 'HEAL_HP':
      return { action: 'HEAL_HP', target: 'SELF', amount: 500 };
    case 'DRAW_CARDS':
      return { action: 'DRAW_CARDS', target: 'SELF', count: 1 };
    case 'DRAW_TO_COUNT':
      return { action: 'DRAW_TO_COUNT', target: 'SELF', targetHandSize: 4 };
    case 'COST_SKIP_NEXT_DRAW':
      return { action: 'COST_SKIP_NEXT_DRAW' };
    case 'DISCARD':
      return { action: 'DISCARD', count: 1, discardMode: 'OWN_HAND' };
    case 'SEARCH_RESERVE':
      return { action: 'SEARCH_RESERVE', count: 1, unitOnly: true, maxLevel: 4 };
    case 'RECOVER_FROM_FALLEN':
      return { action: 'RECOVER_FROM_FALLEN', count: 1, unitOnly: true };
    case 'RANK_UP_FROM_DISCARD':
      return { action: 'RANK_UP_FROM_DISCARD', targetPlayer: 'SELF', maxLevel: 4, stance: 'ATTACK' };
    case 'RANK_UP_FROM_HAND':
      return { action: 'RANK_UP_FROM_HAND', maxLevel: 4, stance: 'ATTACK' };
    case 'RANK_UP_FROM_RESERVE':
      return { action: 'RANK_UP_FROM_RESERVE', maxAtk: 1500, stance: 'ATTACK' };
    case 'MILL_RESERVE':
      return { action: 'MILL_RESERVE', target: 'OPPONENT', count: 2 };
    case 'SHUFFLE_HAND_REDRAW':
      return { action: 'SHUFFLE_HAND_REDRAW', target: 'SELF' };
    case 'SHUFFLE_DISCARD_TO_RESERVE':
      return { action: 'SHUFFLE_DISCARD_TO_RESERVE', target: 'SELF', count: 3, unitOnly: true, drawCount: 1 };
    case 'REVEAL_ALL':
      return { action: 'REVEAL_ALL', target: 'OPPONENT' };
    case 'MODIFY_STATS_PAY_HP':
      return {
        action: 'MODIFY_STATS_PAY_HP',
        target: 'SELF',
        hpCost: 500,
        atkDelta: 500,
        defDelta: 0,
        duration: 'UNTIL_END_OF_TURN',
      };
    case 'TRIBUTE_FOR_DAMAGE':
      return { action: 'TRIBUTE_FOR_DAMAGE', amount: 500 };
    case 'CAN_ATTACK_DIRECTLY':
      return { action: 'CAN_ATTACK_DIRECTLY', target: 'SELF' };
    case 'MULTI_ATTACK':
      return { action: 'MULTI_ATTACK', maxAttacks: 2, unitsOnlyAfterFirst: true };
    case 'REDIRECT_ATTACK_TARGET':
      return { action: 'REDIRECT_ATTACK_TARGET', mode: 'ONGOING_TAUNT' };
    case 'PROTECT_FROM_DESTRUCTION':
      return {
        action: 'PROTECT_FROM_DESTRUCTION',
        scope: 'SELF',
        protectFrom: 'COMBAT',
        oncePerTurn: true,
      };
    case 'FRAGILE_IF_TARGETED':
      return { action: 'FRAGILE_IF_TARGETED' };
    case 'TAKE_CONTROL':
      return { action: 'TAKE_CONTROL', duration: 'UNTIL_END_OF_TURN', faceUpOnly: true };
    case 'RELIC_STEAL':
      return { action: 'RELIC_STEAL' };
    case 'RELIC_ABSORB_UNIT':
      return { action: 'RELIC_ABSORB_UNIT' };
    case 'DISABLE_STRATEGY_TYPE':
      return { action: 'DISABLE_STRATEGY_TYPE', strategyType: 'TRAP', scope: 'BOTH' };
    case 'PREVENT_COMBAT_DAMAGE':
      return { action: 'PREVENT_COMBAT_DAMAGE', scope: 'THIS_ATTACK' };
    case 'PREVENT_ATTACK':
      return { action: 'PREVENT_ATTACK', scope: 'OPPONENT_THIS_TURN' };
    case 'COUNTER_NEGATE_PAY':
      return {
        action: 'COUNTER_NEGATE_PAY',
        costType: 'PAY_HP',
        hpAmount: 500,
        targetCategories: ['Spell Card', 'Divine Intervention', 'Trap Card'],
      };
    case 'MODAL_CHOICE':
      return {
        action: 'MODAL_CHOICE',
        options: [
          { label: 'Burn 400', step: { action: 'DEAL_EFFECT_DAMAGE', target: 'OPPONENT', amount: 400, scaling: 'FLAT' } },
          { label: 'Heal 500', step: { action: 'HEAL_HP', target: 'SELF', amount: 500 } },
        ],
      };
    case 'SPECIAL_DEPLOY_TO_OPPONENT':
      return { action: 'SPECIAL_DEPLOY_TO_OPPONENT', sacrificeEnemyCount: 2 };
    case 'FREE_PROMOTE_CONDITION':
      return { action: 'FREE_PROMOTE_CONDITION', emptyOwnField: true, minEnemyUnits: 1 };
    case 'EVOLVE_SUMMON':
      return { action: 'EVOLVE_SUMMON' };
    case 'NEGATE_ACTIVATION':
      return {
        action: 'NEGATE_ACTIVATION',
        targetCategories: ['Spell Card', 'Divine Intervention', 'Trap Card'],
      };
    case 'NEGATE_ATTACK':
      return { action: 'NEGATE_ATTACK', switchAttackerToDefense: true };
    case 'DESTROY_ATTACKER':
      return { action: 'DESTROY_ATTACKER' };
  }
}

function toggleArrayItem<T>(arr: T[] | undefined, item: T): T[] | undefined {
  const curr = arr ?? [];
  const next = curr.includes(item) ? curr.filter((x) => x !== item) : [...curr, item];
  return next.length > 0 ? next : undefined;
}

function StepEditorCard({
  index,
  step,
  glossary,
  canRemove,
  onChange,
  onRemove,
}: {
  index: number;
  step: EffectStep;
  glossary: UniverseGlossary;
  canRemove: boolean;
  onChange: (next: EffectStep) => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-2.5 rounded-xl border border-amber-500/25 bg-slate-950/75 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
          Step {index + 1}
        </span>
        <div className="flex items-center gap-2">
          <select
            value={step.action}
            onChange={(e) =>
              onChange(createDefaultStep(e.target.value as EffectStep['action']))
            }
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-bold text-white"
          >
            {STEP_ACTIONS.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="rounded border border-rose-500/50 bg-rose-950/60 px-2 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-900"
            >
              Remove
            </button>
          )}
        </div>
      </div>

      {step.action === 'MODIFY_STATS' && (
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target Scope</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({ ...step, target: e.target.value as StatTargetScope })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="SELF">Self</option>
              <option value="EQUIPPED_UNIT">Equipped Unit (Relic)</option>
              <option value="OWN_UNITS">All Friendly Units</option>
              <option value="OTHER_ALLY_UNIT">1 Other Ally Unit</option>
              <option value="ALLY_UNIT">1 Friendly Unit</option>
              <option value="ENEMY_UNIT">1 Enemy Unit</option>
              <option value="ENEMY_UNITS">All Enemy Units</option>
              <option value="ALL_UNITS">All Units in Unit Zones</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Duration</span>
            <select
              value={step.duration}
              onChange={(e) =>
                onChange({
                  ...step,
                  duration: e.target.value as 'CONTINUOUS' | 'UNTIL_END_OF_TURN',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="CONTINUOUS">Continuous (Ongoing / Relic / Aura / Field)</option>
              <option value="UNTIL_END_OF_TURN">Until End of Turn</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">ATK Delta</span>
            <input
              type="number"
              step={100}
              value={step.atkDelta}
              onChange={(e) => onChange({ ...step, atkDelta: Number(e.target.value) || 0 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">DEF Delta</span>
            <input
              type="number"
              step={100}
              value={step.defDelta}
              onChange={(e) => onChange({ ...step, defDelta: Number(e.target.value) || 0 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
          {step.target === 'EQUIPPED_UNIT' && (
            <label className="col-span-2 block">
              <span className="text-[10px] font-bold text-slate-400">
                Relic End Phase Burn (ER-45, optional)
              </span>
              <input
                type="number"
                step={100}
                min={0}
                value={step.endPhaseBurn ?? ''}
                placeholder="0"
                onChange={(e) =>
                  onChange({
                    ...step,
                    endPhaseBurn: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
              />
            </label>
          )}
          <div className="col-span-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-400">Affinities:</span>
            {ALL_AFFINITY_INDICES.map((idx) => {
              const on = step.affinityIndices?.includes(idx) ?? false;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...step,
                      affinityIndices: toggleArrayItem(step.affinityIndices, idx),
                    })
                  }
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    on
                      ? 'border-amber-300 bg-amber-500/25 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  [{idx}] {glossary.affinities[idx].label}
                </button>
              );
            })}
            <span className="ml-2 text-[10px] font-bold text-slate-400">Stance:</span>
            <select
              value={step.stanceFilter ?? 'ANY'}
              onChange={(e) =>
                onChange({
                  ...step,
                  stanceFilter: e.target.value as 'ATTACK' | 'DEFENSE' | 'ANY',
                })
              }
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-white"
            >
              <option value="ANY">Any</option>
              <option value="ATTACK">Attack</option>
              <option value="DEFENSE">Defense</option>
            </select>
          </div>
        </div>
      )}

      {step.action === 'GRANT_KEYWORD' && (
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({
                  ...step,
                  target: e.target.value as 'SELF' | 'EQUIPPED_UNIT' | 'OWN_UNITS',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="SELF">Self (Unit)</option>
              <option value="EQUIPPED_UNIT">Equipped Unit (Relic)</option>
              <option value="OWN_UNITS">All Friendly Units</option>
            </select>
          </label>
          <div className="flex items-end pb-1 text-[11px] font-bold text-amber-200">
            Keyword: PIERCING (does not double-stack with Break)
          </div>
        </div>
      )}

      {step.action === 'DESTROY_UNIT' && (
        <div className="grid grid-cols-3 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target Scope</span>
            <select
              value={step.targetScope ?? 'SINGLE'}
              onChange={(e) =>
                onChange({
                  ...step,
                  targetScope: e.target.value as 'SINGLE' | 'LOWEST_ATK' | 'ALL' | 'ALL_ENEMY',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="SINGLE">Single Target</option>
              <option value="LOWEST_ATK">Lowest ATK Unit</option>
              <option value="ALL_ENEMY">All Enemy Units</option>
              <option value="ALL">All Units (Board Wipe)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Destination</span>
            <select
              value={step.destination ?? 'DISCARD'}
              onChange={(e) =>
                onChange({
                  ...step,
                  destination: e.target.value as 'DISCARD' | 'VOID',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="DISCARD">Discard Zone (Normal)</option>
              <option value="VOID">Void Zone (Bypass On Exit)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Visibility Filter</span>
            <select
              value={step.filter ?? (step.faceUpOnly ? 'FACE_UP' : 'ANY')}
              onChange={(e) => {
                const f = e.target.value as 'ANY' | 'CONCEALED' | 'FACE_UP';
                onChange({
                  ...step,
                  filter: f,
                  faceUpOnly: f === 'FACE_UP',
                });
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="ANY">Any Unit</option>
              <option value="FACE_UP">Face-Up Only</option>
              <option value="CONCEALED">Concealed Only</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Side</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({ ...step, target: e.target.value as 'ENEMY_UNIT' | 'ANY_UNIT' })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="ENEMY_UNIT">Enemy Unit</option>
              <option value="ANY_UNIT">Any Unit Zone</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Max DEF (opt)</span>
            <input
              type="number"
              step={100}
              value={step.maxDef ?? ''}
              placeholder="Any"
              onChange={(e) =>
                onChange({
                  ...step,
                  maxDef: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Min ATK (opt)</span>
            <input
              type="number"
              step={100}
              value={step.minAtk ?? ''}
              placeholder="Any"
              onChange={(e) =>
                onChange({
                  ...step,
                  minAtk: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Sacrifice Own (ER-16)</span>
            <input
              type="number"
              min={0}
              max={2}
              value={step.cost?.count ?? 0}
              onChange={(e) => {
                const cnt = Number(e.target.value) || 0;
                const next = { ...step };
                if (cnt > 0) next.cost = { type: 'SACRIFICE_OWN_X', count: cnt };
                else delete next.cost;
                onChange(next);
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="flex items-end gap-1.5 pb-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={step.dealTargetAtkToBoth ?? false}
              onChange={(e) => onChange({ ...step, dealTargetAtkToBoth: e.target.checked })}
            />
            Burn Both = ATK (ER-60)
          </label>
          <label className="flex items-end gap-1.5 pb-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={step.skipIfNoTarget ?? false}
              onChange={(e) => onChange({ ...step, skipIfNoTarget: e.target.checked })}
            />
            Skip if no target
          </label>
        </div>
      )}

      {step.action === 'DESTROY_BACKROW' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Strategy Zone Scope</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({
                  ...step,
                  target: e.target.value as
                    | 'ANY_FACEUP_AURA_OR_RELIC'
                    | 'ENEMY_FACEUP_AURA_OR_RELIC'
                    | 'ENEMY_SET_STRATEGY',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="ANY_FACEUP_AURA_OR_RELIC">Any Face-Up Aura or Relic</option>
              <option value="ENEMY_FACEUP_AURA_OR_RELIC">Enemy Face-Up Aura or Relic</option>
              <option value="ENEMY_SET_STRATEGY">Enemy Set Strategy Card</option>
            </select>
          </label>
          <label className="flex items-end gap-1.5 pb-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={step.skipIfNoTarget ?? false}
              onChange={(e) => onChange({ ...step, skipIfNoTarget: e.target.checked })}
            />
            Skip cleanly if none exist
          </label>
        </div>
      )}

      {(step.action === 'RETURN_TO_HAND' || step.action === 'EXILE_TO_VOID') && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target</span>
            <select
              value={step.target}
              onChange={(e) => {
                if (step.action === 'RETURN_TO_HAND') {
                  onChange({
                    ...step,
                    target: e.target.value as 'ENEMY_SET_STRATEGY' | 'ENEMY_UNIT',
                  });
                } else {
                  onChange({
                    ...step,
                    target: e.target.value as 'ENEMY_UNIT' | 'ENEMY_FALLEN_CARD',
                  });
                }
              }}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              {step.action === 'RETURN_TO_HAND' ? (
                <>
                  <option value="ENEMY_SET_STRATEGY">Enemy Set Strategy Card</option>
                  <option value="ENEMY_UNIT">Enemy Unit</option>
                </>
              ) : (
                <>
                  <option value="ENEMY_UNIT">Enemy Unit in Unit Zone</option>
                  <option value="ENEMY_FALLEN_CARD">Card in Enemy Discard Zone</option>
                </>
              )}
            </select>
          </label>
          <label className="flex items-end gap-1.5 pb-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={step.skipIfNoTarget ?? false}
              onChange={(e) => onChange({ ...step, skipIfNoTarget: e.target.checked })}
            />
            Skip cleanly if no valid target
          </label>
        </div>
      )}

      {(step.action === 'SWITCH_STANCE' || step.action === 'CHANGE_STANCE') && (
        <div className="grid grid-cols-3 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({
                  ...step,
                  target: e.target.value as 'ENEMY_UNIT' | 'OWN_UNIT' | 'ANY_UNIT',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="ENEMY_UNIT">Enemy Unit</option>
              <option value="OWN_UNIT">Own Unit</option>
              <option value="ANY_UNIT">Any Unit Zone</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Required Stance</span>
            <select
              value={step.stanceFilter ?? 'ANY'}
              onChange={(e) =>
                onChange({
                  ...step,
                  stanceFilter: e.target.value as 'ATTACK' | 'DEFENSE' | 'ANY',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="ANY">Any Stance</option>
              <option value="ATTACK">Attack Stance</option>
              <option value="DEFENSE">Defense Stance</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Switch To</span>
            <select
              value={step.toStance}
              onChange={(e) =>
                onChange({
                  ...step,
                  toStance: e.target.value as 'ATTACK' | 'DEFENSE' | 'TOGGLE',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="TOGGLE">Toggle (ATK ↔ DEF)</option>
              <option value="DEFENSE">Defense Stance</option>
              <option value="ATTACK">Attack Stance</option>
            </select>
          </label>
        </div>
      )}

      {step.action === 'FORCE_CONCEAL' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({
                  ...step,
                  target: e.target.value as 'ANY_FACE_UP_UNIT' | 'ENEMY_UNIT' | 'SELF',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="ANY_FACE_UP_UNIT">Any Face-Up Unit</option>
              <option value="ENEMY_UNIT">Enemy Face-Up Unit</option>
              <option value="SELF">Self (Reset On Reveal)</option>
            </select>
          </label>
          <label className="flex items-end gap-1.5 pb-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={step.skipIfNoTarget ?? false}
              onChange={(e) => onChange({ ...step, skipIfNoTarget: e.target.checked })}
            />
            Skip cleanly if no valid target
          </label>
        </div>
      )}

      {step.action === 'AURA_LOCK' && (
        <div className="grid grid-cols-3 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Lock Mode</span>
            <select
              value={step.mode}
              onChange={(e) =>
                onChange({ ...step, mode: e.target.value as AuraLockMode })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="LOCK_STANCE">LOCK_STANCE (ER-17)</option>
              <option value="LOCK_ATTACK">LOCK_ATTACK (ER-34)</option>
              <option value="NO_CONCEAL">NO_CONCEAL (ER-41)</option>
              <option value="LOCK_DISCARD">LOCK_DISCARD (ER-59)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">ATK Threshold (opt)</span>
            <input
              type="number"
              step={100}
              value={step.atkThreshold ?? ''}
              placeholder="All"
              onChange={(e) =>
                onChange({
                  ...step,
                  atkThreshold: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">End Phase HP Cost</span>
            <input
              type="number"
              step={100}
              value={step.endPhaseHpCost ?? ''}
              placeholder="0"
              onChange={(e) =>
                onChange({
                  ...step,
                  endPhaseHpCost: e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {step.action === 'DEAL_EFFECT_DAMAGE' && (
        <div className="grid grid-cols-3 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target Player</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({
                  ...step,
                  target: e.target.value as 'OPPONENT' | 'SELF' | 'BOTH',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="OPPONENT">Opponent</option>
              <option value="SELF">Self</option>
              <option value="BOTH">Both Players</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Scaling Mode</span>
            <select
              value={step.scaling ?? 'FLAT'}
              onChange={(e) =>
                onChange({ ...step, scaling: e.target.value as EffectDamageScaling })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="FLAT">Flat Amount</option>
              <option value="PER_FACE_UP_SPECIAL">Per Face-Up Special Unit</option>
              <option value="ATTACKER_ATK">Attacker ATK</option>
              <option value="TARGET_ATK">Target ATK</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Amount / Multiplier</span>
            <input
              type="number"
              step={100}
              min={0}
              max={2000}
              value={step.amount}
              onChange={(e) => onChange({ ...step, amount: Number(e.target.value) || 0 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {step.action === 'HEAL_HP' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target Player</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({ ...step, target: e.target.value as 'SELF' | 'OPPONENT' })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="SELF">Self</option>
              <option value="OPPONENT">Opponent</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">HP Amount</span>
            <input
              type="number"
              step={100}
              min={100}
              max={2000}
              value={step.amount}
              onChange={(e) => onChange({ ...step, amount: Number(e.target.value) || 0 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {step.action === 'DRAW_CARDS' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({ ...step, target: e.target.value as 'SELF' | 'OPPONENT' })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="SELF">Self</option>
              <option value="OPPONENT">Opponent</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Cards to Draw</span>
            <input
              type="number"
              min={1}
              max={3}
              value={step.count}
              onChange={(e) => onChange({ ...step, count: Number(e.target.value) || 1 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {step.action === 'DISCARD' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Mandatory Discard Mode</span>
            <select
              value={step.discardMode}
              onChange={(e) =>
                onChange({ ...step, discardMode: e.target.value as DiscardMode })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="OWN_HAND">Own Hand (Face-up select)</option>
              <option value="OPPONENT_BLIND">Opponent Hand — Blind Pick → Reveal</option>
              <option value="OPPONENT_REVEALED">Opponent Hand — Reveal Full Hand</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Count</span>
            <input
              type="number"
              min={1}
              max={3}
              value={step.count}
              onChange={(e) => onChange({ ...step, count: Number(e.target.value) || 1 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {(step.action === 'SEARCH_RESERVE' || step.action === 'RECOVER_FROM_FALLEN') && (
        <div className="space-y-2 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-[10px] font-bold text-slate-400">Max Level</span>
              <input
                type="number"
                min={1}
                max={10}
                value={step.maxLevel ?? ''}
                placeholder="Any"
                onChange={(e) =>
                  onChange({
                    ...step,
                    maxLevel: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
              />
            </label>
            {step.action === 'SEARCH_RESERVE' && (
              <label className="block">
                <span className="text-[10px] font-bold text-slate-400">Max ATK (ER-21)</span>
                <input
                  type="number"
                  step={100}
                  value={step.maxAtk ?? ''}
                  placeholder="Any"
                  onChange={(e) =>
                    onChange({
                      ...step,
                      maxAtk: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                />
              </label>
            )}
            <label className="flex items-end gap-1.5 pb-1 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={step.unitOnly ?? false}
                onChange={(e) => onChange({ ...step, unitOnly: e.target.checked })}
              />
              Units only
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-400">Affinities:</span>
            {ALL_AFFINITY_INDICES.map((idx) => {
              const on = step.affinityIndices?.includes(idx) ?? false;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...step,
                      affinityIndices: toggleArrayItem(step.affinityIndices, idx),
                    })
                  }
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    on
                      ? 'border-amber-300 bg-amber-500/25 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  [{idx}] {glossary.affinities[idx].label}
                </button>
              );
            })}
            <span className="ml-2 text-[10px] font-bold text-slate-400">Tags:</span>
            {ALL_TAG_INDICES.map((idx) => {
              const on = step.tagIndices?.includes(idx) ?? false;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...step,
                      tagIndices: toggleArrayItem(step.tagIndices, idx),
                    })
                  }
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    on
                      ? 'border-cyan-300 bg-cyan-500/25 text-cyan-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  [{idx}] {glossary.tags[idx].label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step.action === 'NEGATE_ATTACK' && (
        <label className="flex items-center gap-2 text-xs text-slate-200">
          <input
            type="checkbox"
            checked={step.switchAttackerToDefense ?? false}
            onChange={(e) =>
              onChange({ ...step, switchAttackerToDefense: e.target.checked })
            }
          />
          Also switch attacking unit to Defense Stance
        </label>
      )}

      {step.action === 'NEGATE_ACTIVATION' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[10px] font-bold text-slate-400">Cancels:</span>
          {(['Spell Card', 'Divine Intervention', 'Trap Card'] as const).map((cat) => {
            const on = step.targetCategories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  const next = on
                    ? step.targetCategories.filter((c) => c !== cat)
                    : [...step.targetCategories, cat];
                  onChange({
                    ...step,
                    targetCategories: next.length > 0 ? next : [cat],
                  });
                }}
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                  on
                    ? 'border-fuchsia-400 bg-fuchsia-950/60 text-fuchsia-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                {cat === 'Divine Intervention' ? UNIVERSAL_CATEGORY_LABELS.field : cat}
              </button>
            );
          })}
        </div>
      )}

      {step.action === 'COUNTER_NEGATE_PAY' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Standardized Cost</span>
            <select
              value={step.costType}
              onChange={(e) =>
                onChange({
                  ...step,
                  costType: e.target.value as 'DISCARD_OWN_1' | 'PAY_HP',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="PAY_HP">Pay HP</option>
              <option value="DISCARD_OWN_1">Discard 1 from Own Hand</option>
            </select>
          </label>
          {step.costType === 'PAY_HP' && (
            <label className="block">
              <span className="text-[10px] font-bold text-slate-400">HP Amount</span>
              <input
                type="number"
                step={100}
                min={100}
                value={step.hpAmount ?? 500}
                onChange={(e) => onChange({ ...step, hpAmount: Number(e.target.value) || 500 })}
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
              />
            </label>
          )}
        </div>
      )}

      {(step.action === 'RANK_UP_FROM_DISCARD' ||
        step.action === 'RANK_UP_FROM_HAND' ||
        step.action === 'RANK_UP_FROM_RESERVE') && (
        <div className="space-y-2 text-xs">
          <div className="grid grid-cols-3 gap-2">
            {step.action === 'RANK_UP_FROM_DISCARD' && (
              <label className="block">
                <span className="text-[10px] font-bold text-slate-400">Discard Zone</span>
                <select
                  value={step.targetPlayer ?? 'SELF'}
                  onChange={(e) =>
                    onChange({
                      ...step,
                      targetPlayer: e.target.value as 'SELF' | 'OPPONENT' | 'ANY',
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                >
                  <option value="SELF">Own Discard Zone</option>
                  <option value="OPPONENT">Opponent Discard Zone</option>
                  <option value="ANY">Either Discard Zone</option>
                </select>
              </label>
            )}
            <label className="block">
              <span className="text-[10px] font-bold text-slate-400">Max Level</span>
              <input
                type="number"
                min={1}
                max={10}
                value={step.maxLevel ?? ''}
                placeholder="Any"
                onChange={(e) =>
                  onChange({
                    ...step,
                    maxLevel: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
              />
            </label>
            {step.action === 'RANK_UP_FROM_DISCARD' && (
              <label className="block">
                <span className="text-[10px] font-bold text-slate-400">HP Cost (opt)</span>
                <input
                  type="number"
                  step={100}
                  value={step.hpCost ?? ''}
                  placeholder="0"
                  onChange={(e) =>
                    onChange({
                      ...step,
                      hpCost: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                />
              </label>
            )}
            {step.action === 'RANK_UP_FROM_RESERVE' && (
              <label className="block">
                <span className="text-[10px] font-bold text-slate-400">Max ATK (opt)</span>
                <input
                  type="number"
                  step={100}
                  value={step.maxAtk ?? ''}
                  placeholder="Any"
                  onChange={(e) =>
                    onChange({
                      ...step,
                      maxAtk: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                  className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                />
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-400">Affinities:</span>
            {ALL_AFFINITY_INDICES.map((idx) => {
              const on = step.affinityIndices?.includes(idx) ?? false;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...step,
                      affinityIndices: toggleArrayItem(step.affinityIndices, idx),
                    })
                  }
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    on
                      ? 'border-amber-300 bg-amber-500/25 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  [{idx}] {glossary.affinities[idx].label}
                </button>
              );
            })}
            <span className="ml-2 text-[10px] font-bold text-slate-400">Tags:</span>
            {ALL_TAG_INDICES.map((idx) => {
              const on = step.tagIndices?.includes(idx) ?? false;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...step,
                      tagIndices: toggleArrayItem(step.tagIndices, idx),
                    })
                  }
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    on
                      ? 'border-cyan-300 bg-cyan-500/25 text-cyan-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  [{idx}] {glossary.tags[idx].label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {step.action === 'EXILE_FROM_DISCARD' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target Discard Zone</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({
                  ...step,
                  target: e.target.value as 'ENEMY_DISCARD' | 'OWN_DISCARD' | 'ANY_DISCARD',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="ENEMY_DISCARD">Opponent Discard Zone</option>
              <option value="OWN_DISCARD">Own Discard Zone</option>
              <option value="ANY_DISCARD">Either Discard Zone</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Count (1–2)</span>
            <input
              type="number"
              min={1}
              max={2}
              value={step.count}
              onChange={(e) => onChange({ ...step, count: Number(e.target.value) || 1 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {step.action === 'MILL_RESERVE' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target Reserve Zone</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({ ...step, target: e.target.value as 'SELF' | 'OPPONENT' | 'BOTH' })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="OPPONENT">Opponent</option>
              <option value="SELF">Self</option>
              <option value="BOTH">Both Players</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Count (1–3 max)</span>
            <input
              type="number"
              min={1}
              max={3}
              value={step.count}
              onChange={(e) => onChange({ ...step, count: Number(e.target.value) || 1 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {step.action === 'RETURN_STRATEGY_TO_HAND' && (
        <label className="block text-xs">
          <span className="text-[10px] font-bold text-slate-400">Strategy Scope</span>
          <select
            value={step.target}
            onChange={(e) =>
              onChange({
                ...step,
                target: e.target.value as 'ALL_STRATEGY' | 'ENEMY_STRATEGY' | 'SINGLE_ENEMY_STRATEGY',
              })
            }
            className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
          >
            <option value="ALL_STRATEGY">All Strategy Zones</option>
            <option value="ENEMY_STRATEGY">All Enemy Strategy Cards</option>
            <option value="SINGLE_ENEMY_STRATEGY">1 Enemy Strategy Card</option>
          </select>
        </label>
      )}

      {step.action === 'DRAW_TO_COUNT' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target</span>
            <select
              value={step.target}
              onChange={(e) =>
                onChange({ ...step, target: e.target.value as 'SELF' | 'OPPONENT' | 'BOTH' })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="SELF">Self</option>
              <option value="OPPONENT">Opponent</option>
              <option value="BOTH">Both Players</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Target Hand Size</span>
            <input
              type="number"
              min={1}
              max={6}
              value={step.targetHandSize}
              onChange={(e) => onChange({ ...step, targetHandSize: Number(e.target.value) || 4 })}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
            />
          </label>
        </div>
      )}

      {step.action === 'DISABLE_STRATEGY_TYPE' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Disabled Type</span>
            <select
              value={step.strategyType}
              onChange={(e) =>
                onChange({ ...step, strategyType: e.target.value as 'SPELL' | 'TRAP' })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="TRAP">Trap Cards (Suppresses Prompts)</option>
              <option value="SPELL">Spell &amp; Field Cards</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Applies To</span>
            <select
              value={step.scope}
              onChange={(e) =>
                onChange({ ...step, scope: e.target.value as 'BOTH' | 'OPPONENT' })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="BOTH">Both Players</option>
              <option value="OPPONENT">Opponent Only</option>
            </select>
          </label>
        </div>
      )}

      {step.action === 'TAKE_CONTROL' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Duration</span>
            <select
              value={step.duration}
              onChange={(e) =>
                onChange({
                  ...step,
                  duration: e.target.value as 'UNTIL_END_OF_TURN' | 'PERMANENT',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="UNTIL_END_OF_TURN">Until End Phase</option>
              <option value="PERMANENT">Permanent</option>
            </select>
          </label>
          <label className="flex items-end gap-1.5 pb-1 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={step.faceUpOnly ?? false}
              onChange={(e) => onChange({ ...step, faceUpOnly: e.target.checked })}
            />
            Face-up enemy unit only
          </label>
        </div>
      )}

      {step.action === 'PROTECT_FROM_DESTRUCTION' && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Scope</span>
            <select
              value={step.scope}
              onChange={(e) =>
                onChange({
                  ...step,
                  scope: e.target.value as 'SELF' | 'EQUIPPED_UNIT' | 'OWN_UNITS',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="SELF">Self</option>
              <option value="EQUIPPED_UNIT">Equipped Unit</option>
              <option value="OWN_UNITS">Own Units</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-400">Protects From</span>
            <select
              value={step.protectFrom}
              onChange={(e) =>
                onChange({
                  ...step,
                  protectFrom: e.target.value as 'COMBAT' | 'EFFECT' | 'ANY',
                })
              }
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="COMBAT">Combat Only</option>
              <option value="EFFECT">Effect Destruction Only</option>
              <option value="ANY">Combat or Effects</option>
            </select>
          </label>
        </div>
      )}

      {step.action === 'MODAL_CHOICE' && (
        <div className="space-y-2 rounded-lg border border-violet-500/35 bg-violet-950/15 p-2.5 text-xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-violet-300">
            Modal Choice — 2 Short Mobile Options (ER-61)
          </div>
          {([0, 1] as const).map((optIdx) => {
            const opt = step.options[optIdx];
            return (
              <div
                key={optIdx}
                className="space-y-1.5 rounded border border-slate-800 bg-slate-950/80 p-2"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] font-bold text-violet-300">
                    Option {optIdx + 1}
                  </span>
                  <input
                    type="text"
                    value={opt.label}
                    maxLength={32}
                    onChange={(e) => {
                      const nextOpts: [typeof opt, typeof opt] = [
                        step.options[0],
                        step.options[1],
                      ];
                      nextOpts[optIdx] = { ...opt, label: e.target.value };
                      onChange({ ...step, options: nextOpts });
                    }}
                    placeholder="Short button label"
                    className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-white"
                  />
                  <select
                    value={opt.step.action}
                    onChange={(e) => {
                      const nextOpts: [typeof opt, typeof opt] = [
                        step.options[0],
                        step.options[1],
                      ];
                      nextOpts[optIdx] = {
                        ...opt,
                        step: createDefaultStep(e.target.value as EffectStep['action']),
                      };
                      onChange({ ...step, options: nextOpts });
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-amber-200"
                  >
                    {STEP_ACTIONS.filter((a) => a.value !== 'MODAL_CHOICE').map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface EffectCardReference {
  card: CardDefinition;
  universeId: string; // universe slug or 'SHARED'
  universeTitle: string;
}

export function EffectsTab({
  activeUniverseId,
  activeGlossary,
  allUniverses,
  sharedCards,
  effects,
  selectedEffectId,
  onSelectEffect,
  onUpdateEffect,
  onCreateEffect,
  onDeleteEffect,
  onSaveEffects,
  savingEffects,
  dirtyEffects,
  onJumpToCard,
}: EffectsTabProps) {
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<'ALL' | 'GLOBAL' | 'BOUND_ACTIVE' | 'CUSTOM_CODE'>('ALL');
  const [roleFilter, setRoleFilter] = useState<EffectAiRole | 'ALL'>('ALL');
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newEffectId, setNewEffectId] = useState('');
  const [newEffectErr, setNewEffectErr] = useState<string | null>(null);

  const effectList = useMemo(
    () => Object.values(effects).sort((a, b) => a.name.localeCompare(b.name)),
    [effects],
  );

  const selectedEffect = effects[selectedEffectId] ?? effectList[0];

  // Cross-universe usage map
  const usageMap = useMemo(() => {
    const map = new Map<string, EffectCardReference[]>();
    const addRef = (effId: string | null, ref: EffectCardReference) => {
      if (!effId) return;
      const list = map.get(effId) ?? [];
      list.push(ref);
      map.set(effId, list);
    };
    for (const u of allUniverses) {
      for (const c of u.cards) {
        addRef(c.effectId, {
          card: c,
          universeId: u.manifest.id,
          universeTitle: u.manifest.title,
        });
      }
    }
    for (const c of sharedCards) {
      addRef(c.effectId, {
        card: c,
        universeId: 'SHARED',
        universeTitle: 'Shared Pool',
      });
    }
    return map;
  }, [allUniverses, sharedCards]);

  const filteredEffects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return effectList.filter((e) => {
      if (originFilter === 'GLOBAL' && e.boundUniverseId) return false;
      if (originFilter === 'BOUND_ACTIVE' && e.boundUniverseId !== activeUniverseId) return false;
      if (originFilter === 'CUSTOM_CODE' && e.mode !== 'CUSTOM_CODE') return false;
      if (roleFilter !== 'ALL' && e.aiMeta.role !== roleFilter) return false;
      if (!q) return true;
      return `${e.id} ${e.name} ${e.trigger} ${e.mode} ${e.aiMeta.role} ${e.boundUniverseId ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [effectList, search, originFilter, roleFilter, activeUniverseId]);

  const liveRulesText = useMemo(
    () => (selectedEffect ? generateEffectText(selectedEffect, undefined, activeGlossary) : ''),
    [selectedEffect, activeGlossary],
  );

  const validation = useMemo(
    () =>
      selectedEffect
        ? validateEffectDefinition(selectedEffect)
        : { valid: true, errors: [], warnings: [] },
    [selectedEffect],
  );

  const usedByRefs = selectedEffect ? (usageMap.get(selectedEffect.id) ?? []) : [];
  const usedUniverseIds = useMemo(() => {
    const set = new Set<string>();
    for (const ref of usedByRefs) {
      if (ref.universeId === 'SHARED') {
        for (const u of allUniverses) {
          if (
            u.manifest.sharedPoolPolicy === 'ALL' ||
            (u.manifest.sharedPoolPolicy === 'WHITELIST' &&
              u.manifest.sharedCardIds?.includes(ref.card.id))
          ) {
            set.add(u.manifest.id);
          }
        }
      } else {
        set.add(ref.universeId);
      }
    }
    return set;
  }, [usedByRefs, allUniverses]);

  const boundMismatchRefs = useMemo(() => {
    if (!selectedEffect?.boundUniverseId) return [];
    return usedByRefs.filter(
      (r) => r.universeId !== selectedEffect.boundUniverseId,
    );
  }, [selectedEffect, usedByRefs]);

  const handleOpenNew = () => {
    setNewEffectId(`CUSTOM_EFFECT_${Object.keys(effects).length + 1}`);
    setNewEffectErr(null);
    setNewModalOpen(true);
  };

  const handleCreateSubmit = () => {
    const clean = newEffectId.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!/^[A-Z0-9_]+$/.test(clean)) {
      setNewEffectErr('Effect ID must use UPPER_SNAKE_CASE letters, digits, and underscores.');
      return;
    }
    if (effects[clean]) {
      setNewEffectErr(`Effect "${clean}" already exists.`);
      return;
    }
    const created: EffectDefinition = {
      id: clean,
      name: clean
        .split('_')
        .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
        .join(' '),
      mode: 'BLOCK',
      trigger: 'INSTANT',
      hardOncePerTurn: false,
      cost: { kind: 'NONE' },
      condition: { kind: 'NONE' },
      steps: [{ action: 'DRAW_CARDS', target: 'SELF', count: 1 }],
      aiMeta: { role: 'DRAW', priority: 75 },
    };
    onCreateEffect(created);
    setNewModalOpen(false);
  };

  const handleClone = (bindToActive?: boolean) => {
    if (!selectedEffect) return;
    let candidate = `${selectedEffect.id}_COPY`;
    let n = 2;
    while (effects[candidate]) {
      candidate = `${selectedEffect.id}_COPY_${n}`;
      n += 1;
    }
    const cloned: EffectDefinition = structuredClone(selectedEffect);
    cloned.id = candidate;
    cloned.name = `${selectedEffect.name} (Copy)`;
    if (bindToActive) {
      cloned.boundUniverseId = activeUniverseId;
    }
    onCreateEffect(cloned);
  };

  const handleDelete = () => {
    if (!selectedEffect) return;
    if (usedByRefs.length > 0) {
      window.alert(
        `Cannot delete "${selectedEffect.id}" while assigned to ${usedByRefs.length} card(s). Reassign those cards first.`,
      );
      return;
    }
    if (!window.confirm(`Delete effect "${selectedEffect.name}" (${selectedEffect.id})?`)) {
      return;
    }
    onDeleteEffect(selectedEffect.id);
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[295px_minmax(0,1fr)_345px] gap-3 p-3">
      {/* === COLUMN 1: GLOBAL EFFECT LIBRARY === */}
      <aside className="flex min-h-0 flex-col rounded-xl border border-amber-500/20 bg-[#0a0e1a] shadow-lg">
        <div className="shrink-0 space-y-2 border-b border-slate-800 p-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
              Global Effects ({filteredEffects.length}/{effectList.length})
            </span>
            <button
              type="button"
              onClick={handleOpenNew}
              className="rounded-md border border-amber-400/60 bg-amber-600/80 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 hover:bg-amber-500"
            >
              + New Effect
            </button>
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search effect ID, trigger, role…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />

          {/* Origin Filter Pills */}
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['ALL', 'All'],
                ['GLOBAL', 'Global'],
                ['BOUND_ACTIVE', `Bound: ${activeUniverseId}`],
                ['CUSTOM_CODE', 'Custom Code'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setOriginFilter(k)}
                className={`rounded-full border px-2 py-0.5 text-[9.5px] font-bold ${
                  originFilter === k
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* Mechanic Role Filter */}
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as EffectAiRole | 'ALL')}
            className="w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-300"
          >
            <option value="ALL">All Mechanics / AI Roles</option>
            {AI_ROLES.map((r) => (
              <option key={r} value={r}>
                Role: {r}
              </option>
            ))}
          </select>
        </div>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {filteredEffects.map((eff) => {
            const active = selectedEffect?.id === eff.id;
            const refs = usageMap.get(eff.id) ?? [];
            const v = validateEffectDefinition(eff);
            return (
              <button
                key={eff.id}
                type="button"
                onClick={() => onSelectEffect(eff.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                  active
                    ? 'border-amber-400 bg-amber-950/45 text-white shadow'
                    : 'border-slate-800/80 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold">{eff.name}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] text-slate-400">
                    <span className="text-amber-300/80">{eff.trigger}</span>
                    <span>• {refs.length} card{refs.length === 1 ? '' : 's'}</span>
                    {eff.boundUniverseId && (
                      <span className="rounded bg-violet-950/80 px-1 text-[8.5px] text-violet-200">
                        {eff.boundUniverseId}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  {eff.mode === 'CUSTOM_CODE' && (
                    <span className="rounded bg-amber-950 px-1 text-[8px] font-bold text-amber-300">
                      CODE
                    </span>
                  )}
                  {v.errors.length > 0 && (
                    <span className="rounded bg-rose-950 px-1 text-[8px] font-bold text-rose-300">
                      ERR
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* === COLUMN 2: VISUAL BLOCK BUILDER === */}
      <main className="min-h-0 overflow-y-auto rounded-xl border border-amber-500/20 bg-[#0a0e1a] p-4 shadow-lg">
        {selectedEffect ? (
          <div className="space-y-4">
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-amber-400/50 bg-slate-950 px-2.5 py-1 font-mono text-xs font-black text-amber-300">
                  🔒 {selectedEffect.id}
                </span>
                <span className="rounded-md border border-sky-500/40 bg-sky-950/40 px-2 py-1 text-[10px] font-extrabold text-sky-200">
                  Assigned to {usedByRefs.length} card{usedByRefs.length === 1 ? '' : 's'} across{' '}
                  {usedUniverseIds.size} Universe{usedUniverseIds.size === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleClone(false)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-amber-400/60"
                >
                  ⧉ Clone
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  className="rounded-md border border-rose-500/50 bg-rose-950/60 px-2.5 py-1 text-xs font-bold text-rose-200 hover:bg-rose-900/70"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={onSaveEffects}
                  disabled={savingEffects}
                  className={`rounded-md px-3 py-1 text-xs font-extrabold ${
                    dirtyEffects
                      ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                      : 'border border-amber-500/40 bg-amber-950/40 text-amber-200'
                  }`}
                >
                  {savingEffects ? 'Saving...' : dirtyEffects ? 'Save Effects *' : 'Save Effects'}
                </button>
              </div>
            </div>

            {/* Cross-Universe Safeguard Banner */}
            {usedUniverseIds.size > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/60 bg-amber-950/35 px-3 py-2.5 text-xs text-amber-100">
                <div>
                  <span className="font-black text-amber-300">Multi-Universe Shared Effect:</span>{' '}
                  Editing this effect changes rules across {usedUniverseIds.size} Universes.
                </div>
                <button
                  type="button"
                  onClick={() => handleClone(true)}
                  className="rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-black text-slate-950 hover:bg-amber-400"
                >
                  Clone Before Editing
                </button>
              </div>
            )}

            {/* Bound Universe Warning */}
            {boundMismatchRefs.length > 0 && (
              <div className="rounded-xl border border-rose-500/50 bg-rose-950/35 px-3 py-2 text-xs text-rose-100">
                <span className="font-black text-rose-300">⚠ Bound Universe Warning:</span> This
                effect is bound to <code>{selectedEffect.boundUniverseId}</code>, but is assigned
                outside it ({boundMismatchRefs.map((r) => `${r.card.name} [${r.universeId}]`).join(', ')}).
              </div>
            )}

            {/* Name + Mode + Bound Universe */}
            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  Effect Display Name
                </span>
                <input
                  type="text"
                  value={selectedEffect.name}
                  onChange={(e) =>
                    onUpdateEffect({ ...selectedEffect, name: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm font-bold text-white"
                />
              </label>

              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  Execution Mode
                </span>
                <select
                  value={selectedEffect.mode}
                  onChange={(e) =>
                    onUpdateEffect({
                      ...selectedEffect,
                      mode: e.target.value as 'BLOCK' | 'CUSTOM_CODE',
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-extrabold text-amber-200"
                >
                  <option value="BLOCK">BLOCK (Live Engine)</option>
                  <option value="CUSTOM_CODE">CUSTOM_CODE (Spec Only)</option>
                </select>
              </label>

              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  Bound Universe (Optional)
                </span>
                <select
                  value={selectedEffect.boundUniverseId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    const next = { ...selectedEffect };
                    if (val) next.boundUniverseId = val;
                    else delete next.boundUniverseId;
                    onUpdateEffect(next);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="">Global (Any Universe)</option>
                  {allUniverses.map((u) => (
                    <option key={u.manifest.id} value={u.manifest.id}>
                      Bound: {u.manifest.title} ({u.manifest.id})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Trigger + HOPT */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  Trigger / Timing Window
                </span>
                <select
                  value={selectedEffect.trigger}
                  onChange={(e) =>
                    onUpdateEffect({
                      ...selectedEffect,
                      trigger: e.target.value as EffectTrigger,
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs font-bold text-amber-200"
                >
                  {TRIGGERS.map((t) => (
                    <option key={t} value={t}>
                      {triggerDisplayLabel(t)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-end gap-2 pb-1.5 text-xs font-bold text-slate-200">
                <input
                  type="checkbox"
                  checked={selectedEffect.hardOncePerTurn}
                  onChange={(e) =>
                    onUpdateEffect({
                      ...selectedEffect,
                      hardOncePerTurn: e.target.checked,
                    })
                  }
                />
                Hard Once Per Turn (Default for Special Units)
              </label>
            </div>

            {/* Cost & Condition */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  Activation Cost
                </span>
                <select
                  value={selectedEffect.cost?.kind ?? 'NONE'}
                  onChange={(e) => {
                    const kind = e.target.value as EffectCost['kind'];
                    const nextCost: EffectCost =
                      kind === 'PAY_HP'
                        ? { kind: 'PAY_HP', amount: 500 }
                        : kind === 'DISCARD_SELF'
                          ? { kind: 'DISCARD_SELF', count: 1 }
                          : kind === 'SACRIFICE_OWN_X'
                            ? { kind: 'SACRIFICE_OWN_X', count: 1 }
                            : kind === 'SKIP_NEXT_DRAW'
                              ? { kind: 'SKIP_NEXT_DRAW' }
                              : { kind: 'NONE' };
                    onUpdateEffect({ ...selectedEffect, cost: nextCost });
                  }}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                >
                  <option value="NONE">No Cost</option>
                  <option value="PAY_HP">Pay HP</option>
                  <option value="DISCARD_SELF">Discard from Own Hand</option>
                  <option value="SACRIFICE_OWN_X">Sacrifice Own Unit(s)</option>
                  <option value="SKIP_NEXT_DRAW">Skip Next Draw Phase</option>
                </select>
                {selectedEffect.cost?.kind === 'PAY_HP' && (
                  <input
                    type="number"
                    step={100}
                    min={100}
                    value={selectedEffect.cost.amount}
                    onChange={(e) =>
                      onUpdateEffect({
                        ...selectedEffect,
                        cost: { kind: 'PAY_HP', amount: Number(e.target.value) || 100 },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                  />
                )}
                {selectedEffect.cost?.kind === 'DISCARD_SELF' && (
                  <input
                    type="number"
                    min={1}
                    max={3}
                    value={selectedEffect.cost.count}
                    onChange={(e) =>
                      onUpdateEffect({
                        ...selectedEffect,
                        cost: { kind: 'DISCARD_SELF', count: Number(e.target.value) || 1 },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  Trigger Condition
                </span>
                <select
                  value={selectedEffect.condition?.kind ?? 'NONE'}
                  onChange={(e) => {
                    const kind = e.target.value as EffectCondition['kind'];
                    const nextCond: EffectCondition =
                      kind === 'ATTACKER_ATK_AT_LEAST'
                        ? { kind: 'ATTACKER_ATK_AT_LEAST', amount: 1500 }
                        : kind === 'ON_COMBAT_DESTROY_ALIVE'
                          ? { kind: 'ON_COMBAT_DESTROY_ALIVE' }
                          : kind === 'ON_DEPLOY_OR_PROMOTE'
                            ? { kind: 'ON_DEPLOY_OR_PROMOTE' }
                            : kind === 'ON_COMBAT_DAMAGE'
                              ? { kind: 'ON_COMBAT_DAMAGE' }
                              : kind === 'FREE_PROMOTE_CONDITION'
                                ? {
                                    kind: 'FREE_PROMOTE_CONDITION',
                                    emptyOwnField: true,
                                    minEnemyUnits: 1,
                                  }
                                : { kind: 'NONE' };
                    onUpdateEffect({ ...selectedEffect, condition: nextCond });
                  }}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                >
                  <option value="NONE">Always Eligible</option>
                  <option value="ATTACKER_ATK_AT_LEAST">Attacker ATK &gt;= Threshold (Snare)</option>
                  <option value="ON_DEPLOY_OR_PROMOTE">On Enemy Deploy / Promote (Snare ER-48)</option>
                  <option value="ON_COMBAT_DESTROY_ALIVE">
                    When This Unit Destroys in Combat (Surviving)
                  </option>
                  <option value="ON_COMBAT_DAMAGE">
                    When This Unit Deals Combat Damage (ER-30/31)
                  </option>
                  <option value="FREE_PROMOTE_CONDITION">
                    Free Promote Condition (ER-43)
                  </option>
                </select>
                {selectedEffect.condition?.kind === 'ATTACKER_ATK_AT_LEAST' && (
                  <input
                    type="number"
                    step={100}
                    min={100}
                    value={selectedEffect.condition.amount}
                    onChange={(e) =>
                      onUpdateEffect({
                        ...selectedEffect,
                        condition: {
                          kind: 'ATTACKER_ATK_AT_LEAST',
                          amount: Number(e.target.value) || 1000,
                        },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                  />
                )}
              </div>
            </div>

            {/* Steps or Custom Code Spec */}
            {selectedEffect.mode === 'BLOCK' ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-amber-300">
                    Effect Steps ({selectedEffect.steps.length}/2)
                  </span>
                  {selectedEffect.steps.length < 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateEffect({
                          ...selectedEffect,
                          steps: [...selectedEffect.steps, createDefaultStep('DEAL_EFFECT_DAMAGE')],
                        })
                      }
                      className="rounded-md border border-amber-400/50 bg-amber-950/50 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-900/60"
                    >
                      + Add Step 2
                    </button>
                  )}
                </div>

                {selectedEffect.steps.map((step, idx) => (
                  <StepEditorCard
                    key={idx}
                    index={idx}
                    step={step}
                    glossary={activeGlossary}
                    canRemove={selectedEffect.steps.length > 1}
                    onChange={(nextStep) => {
                      const nextSteps = selectedEffect.steps.map((s, i) =>
                        i === idx ? nextStep : s,
                      );
                      onUpdateEffect({ ...selectedEffect, steps: nextSteps });
                    }}
                    onRemove={() => {
                      onUpdateEffect({
                        ...selectedEffect,
                        steps: selectedEffect.steps.filter((_, i) => i !== idx),
                      });
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-amber-400/50 bg-amber-950/20 p-3">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
                  CUSTOM_CODE Spec Text (Needs Engine Code)
                </span>
                <textarea
                  rows={4}
                  value={selectedEffect.customSpecText ?? ''}
                  onChange={(e) =>
                    onUpdateEffect({
                      ...selectedEffect,
                      customSpecText: e.target.value,
                    })
                  }
                  placeholder="Describe the exact timing, target, and resolution rules for engine implementation..."
                  className="mt-2 w-full rounded-lg border border-amber-500/40 bg-slate-950 p-2.5 text-xs text-amber-50"
                />
              </div>
            )}

            {/* AI Metadata */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">AI Role</span>
                <select
                  value={selectedEffect.aiMeta.role}
                  onChange={(e) =>
                    onUpdateEffect({
                      ...selectedEffect,
                      aiMeta: {
                        ...selectedEffect.aiMeta,
                        role: e.target.value as EffectAiRole,
                      },
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                >
                  {AI_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[10px] font-bold uppercase text-slate-400">
                  AI Priority (0–100)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={selectedEffect.aiMeta.priority}
                  onChange={(e) =>
                    onUpdateEffect({
                      ...selectedEffect,
                      aiMeta: {
                        ...selectedEffect.aiMeta,
                        priority: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
                />
              </label>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Select or create an effect to begin editing.</p>
        )}
      </main>

      {/* === COLUMN 3: LIVE GLOSSARY TEXT + VALIDATOR + CROSS-UNIVERSE IMPACT === */}
      <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
        {/* Live Auto-Generated Rules Text */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
              Live Auto-Generated Text
            </span>
            <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
              Glossary: {activeUniverseId}
            </span>
          </div>
          <p className="mt-2 rounded-lg border border-slate-800 bg-slate-950/85 p-2.5 text-xs leading-relaxed text-slate-100">
            {liveRulesText || '(No text generated)'}
          </p>
        </section>

        {/* Blueprint Validator */}
        <BlueprintValidatorPanel title="Effect Blueprint Check" result={validation} />

        {/* Cross-Universe Card Usage */}
        <section className="rounded-xl border border-amber-500/25 bg-[#0a0e1a] p-3.5 shadow-lg">
          <div className="text-[11px] font-black uppercase tracking-wider text-sky-300">
            Cards Using This Effect ({usedByRefs.length})
          </div>
          {usedByRefs.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">Not assigned to any card yet.</p>
          ) : (
            <div className="mt-2 space-y-1.5">
              {usedByRefs.map((ref) => (
                <button
                  key={`${ref.universeId}:${ref.card.id}`}
                  type="button"
                  onClick={() =>
                    onJumpToCard(
                      ref.card.id,
                      ref.universeId === 'SHARED' ? undefined : ref.universeId,
                    )
                  }
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-left text-xs hover:border-amber-400/50"
                >
                  <div className="min-w-0">
                    <div className="truncate font-bold text-slate-100">{ref.card.name}</div>
                    <div className="font-mono text-[10px] text-slate-400">{ref.card.id}</div>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                      ref.universeId === 'SHARED'
                        ? 'bg-sky-950 text-sky-200'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {ref.universeTitle}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </aside>

      {/* New Effect Modal */}
      {newModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-amber-500/40 bg-[#0b1020] p-4 shadow-2xl">
            <h3 className="text-sm font-black uppercase tracking-wider text-amber-300">
              Create Global Effect
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Effect IDs are locked UPPER_SNAKE_CASE keys in <code>src/data/effects.json</code>.
            </p>
            <input
              type="text"
              value={newEffectId}
              onChange={(e) => setNewEffectId(e.target.value)}
              className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-amber-100"
            />
            {newEffectErr && (
              <p className="mt-1.5 text-xs font-semibold text-rose-300">{newEffectErr}</p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateSubmit}
                className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-400"
              >
                Create Effect
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

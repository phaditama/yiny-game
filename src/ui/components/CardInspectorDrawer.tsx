import { useEffect } from 'react';
import {
  affinityIndexToElement,
  isUnimplementedCustomEffect,
  isUnitCard,
  requireCardById,
} from '../../data';
import {
  canSwitchStance,
  getEffectiveStats,
  getSpellTargetSpec,
  type GameState,
  type PlayerId,
  type ZoneSlotIndex,
} from '../../engine';
import {
  useUniverse,
  type ResolvedUniverseView,
} from '../context/UniverseContext';
import {
  canPromoteFromHand,
  getActiveUnitEffectTargets,
  getEmptyDeploymentSlots,
  getEmptyStrategySlots,
  getLegalEvolutionOptions,
  getOccupiedDeploymentSlots,
  opponentId,
} from '../helpers';
import { CATEGORY_THEMES, ELEMENT_THEMES, resolveOption2CardFrame } from '../styles';
import type { InspectedLocation } from '../types';
import {
  ElementIcon,
  LevelCrest,
  RelicBadgeIcon,
  ShieldIcon,
  SwordIcon,
} from './CardIcons';
import { CardArtImage } from './CardArtImage';

export interface InspectorAction {
  id: string;
  label: string;
  pillLabel: string;
  sublabel?: string;
  variant: 'primary' | 'secondary' | 'danger' | 'gold';
  disabled?: boolean;
  disabledReason?: string;
  onTrigger: () => void;
}

export interface CardActionCallbacks {
  onStartDeploy: (handInstanceId: string, mode: 'DEPLOY' | 'CONCEAL') => void;
  onStartPromote: (handInstanceId: string, requiredCount: number) => void;
  onSwitchStance: (slot: ZoneSlotIndex) => void;
  onStartSetTrap: (handInstanceId: string) => void;
  onStartSpell: (handInstanceId: string) => void;
  onActivateField: (handInstanceId: string) => void;
  onStartUnitEffect: (slot: ZoneSlotIndex) => void;
  onStartAttack: (slot: ZoneSlotIndex) => void;
}

export function buildContextualCardActions(
  state: GameState,
  viewingPlayer: PlayerId,
  inspected: InspectedLocation | null,
  callbacks: CardActionCallbacks,
  universe?: ResolvedUniverseView,
): InspectorAction[] {
  if (!inspected) return [];

  const deployVerb = universe?.formatVerb('deploy') ?? 'Deploy';
  const concealVerb = universe?.formatVerb('conceal') ?? 'Conceal';
  const promoteVerb = universe?.formatVerb('promote') ?? 'Promote';
  const evolveVerb = universe?.formatVerb('evolve') ?? 'Evolve';
  const spellLabel = universe?.formatCategory('Spell Card') ?? 'Spell';
  const trapLabel = universe?.formatCategory('Trap Card') ?? 'Trap';
  const relicLabel = universe?.formatSubtype('Spell Card', 'Relic / Gear') ?? 'Relic';

  const actions: InspectorAction[] = [];
  const canActNow =
    state.winner === null &&
    state.pendingPrompt === null &&
    state.clash === null &&
    state.activePlayer === viewingPlayer;

  if (!canActNow) return actions;

  if (
    inspected.kind === 'HAND' &&
    inspected.playerId === state.activePlayer &&
    state.phase === 'ACTION'
  ) {
    const pId = state.activePlayer;
    const card = requireCardById(inspected.instance.cardId);

    if (isUnitCard(card) && card.deckZone === 'Reserve Zone') {
      if (card.level <= 4) {
        const emptySlots = getEmptyDeploymentSlots(state, pId);
        const deployDisabled =
          state.standardDeploymentUsedThisTurn || emptySlots.length === 0;
        const disabledReason = state.standardDeploymentUsedThisTurn
          ? 'Standard Deployment (1/turn) already used'
          : emptySlots.length === 0
            ? 'All 3 Unit Zones are full'
            : undefined;
        actions.push({
          id: 'deploy',
          label: `${deployVerb} (ATK)`,
          pillLabel: deployVerb.toUpperCase(),
          sublabel: 'Face-up Attack',
          variant: 'primary',
          disabled: deployDisabled,
          disabledReason,
          onTrigger: () =>
            callbacks.onStartDeploy(inspected.instance.instanceId, 'DEPLOY'),
        });
        actions.push({
          id: 'conceal',
          label: `${concealVerb} (DEF)`,
          pillLabel: concealVerb.toUpperCase(),
          sublabel: 'Face-down Defense',
          variant: 'secondary',
          disabled: deployDisabled,
          disabledReason,
          onTrigger: () =>
            callbacks.onStartDeploy(inspected.instance.instanceId, 'CONCEAL'),
        });
      } else {
        const promo = canPromoteFromHand(state, pId, card.id);
        actions.push({
          id: 'promote',
          label: `${promoteVerb} (${promo.required} Sac)`,
          pillLabel: promoteVerb.toUpperCase(),
          sublabel: `Lv ${card.level} Sacrifice`,
          variant: 'gold',
          disabled: !promo.allowed,
          disabledReason: promo.reason,
          onTrigger: () =>
            callbacks.onStartPromote(
              inspected.instance.instanceId,
              promo.required,
            ),
        });
      }
    } else if (card.category === 'Trap Card') {
      const emptyStrat = getEmptyStrategySlots(state, pId);
      actions.push({
        id: 'set-trap',
        label: `Set ${trapLabel}`,
        pillLabel: 'SET',
        sublabel: 'Face-down (Live next turn)',
        variant: 'primary',
        disabled: emptyStrat.length === 0,
        disabledReason:
          emptyStrat.length === 0 ? 'All 3 Strategy Zones are full' : undefined,
        onTrigger: () =>
          callbacks.onStartSetTrap(inspected.instance.instanceId),
      });
    } else if (card.category === 'Divine Intervention') {
      actions.push({
        id: 'activate-field',
        label: 'Activate Field',
        pillLabel: 'ACTIVATE',
        sublabel: 'Field Zone',
        variant: 'gold',
        onTrigger: () =>
          callbacks.onActivateField(inspected.instance.instanceId),
      });
    } else if (card.category === 'Spell Card') {
      const emptyStrat = getEmptyStrategySlots(state, pId);
      const spec = getSpellTargetSpec(state, pId, card);
      let disabled = emptyStrat.length === 0;
      let disabledReason =
        emptyStrat.length === 0 ? 'All 3 Strategy Zones are full' : undefined;

      if (!disabled && (isUnimplementedCustomEffect(card) || spec.kind === 'UNIMPLEMENTED')) {
        disabled = true;
        disabledReason = spec.reason ?? 'Needs Engine Code (CUSTOM_CODE)';
      } else if (!disabled && spec.kind === 'EVOLVE') {
        const opts = getLegalEvolutionOptions(state, pId);
        if (!opts.some((o) => o.canEvolve)) {
          disabled = true;
          disabledReason = 'Missing Evolution materials or field slot';
        }
      } else if (!disabled && spec.required && spec.kind === 'UNIT' && spec.unitTargets.length === 0) {
        disabled = true;
        disabledReason = spec.reason ?? 'No valid target unit';
      } else if (!disabled && spec.required && spec.kind === 'BACKROW' && spec.backrowTargets.length === 0) {
        disabled = true;
        disabledReason = spec.reason ?? 'No valid backrow target';
      }

      const isEvolveSpell = spec.kind === 'EVOLVE';
      actions.push({
        id: 'activate-spell',
        label: isEvolveSpell
          ? `${evolveVerb} Unit`
          : card.subtype === 'Relic / Gear'
            ? `Equip ${relicLabel}`
            : `Activate ${spellLabel}`,
        pillLabel: isEvolveSpell ? evolveVerb.toUpperCase() : 'ACTIVATE',
        sublabel: universe?.formatSubtype(card.category, card.subtype) ?? card.subtype,
        variant: 'gold',
        disabled,
        disabledReason,
        onTrigger: () => callbacks.onStartSpell(inspected.instance.instanceId),
      });
    }
  }

  // Board Unit Actions
  if (
    inspected.kind === 'DEPLOYMENT' &&
    inspected.playerId === state.activePlayer
  ) {
    const unit =
      state.players[inspected.playerId].deploymentZones[inspected.slot];
    if (unit) {
      const card = requireCardById(unit.instance.cardId);
      if (state.phase === 'ACTION') {
        const canSwitch = canSwitchStance(
          state,
          inspected.playerId,
          inspected.slot,
        );
        let switchDisabledReason: string | undefined;
        if (!canSwitch) {
          if (unit.enteredTurn === state.turnNumber) {
            switchDisabledReason = 'Locked on turn unit entered Unit Zone';
          } else if (unit.stanceChangedThisTurn) {
            switchDisabledReason = 'Stance already changed this turn';
          } else if (unit.hasAttackedThisTurn) {
            switchDisabledReason = 'Already declared an attack this turn';
          }
        }
        actions.push({
          id: 'switch-stance',
          label: !unit.faceUp
            ? 'Flip Face-Up (Attack)'
            : unit.stance === 'ATTACK'
              ? 'Switch to Defense'
              : 'Switch to Attack',
          pillLabel: !unit.faceUp
            ? 'FLIP TO ATK'
            : unit.stance === 'ATTACK'
              ? 'TO DEFENSE'
              : 'TO ATTACK',
          sublabel: !unit.faceUp ? 'Triggers On Reveal' : '1/turn',
          variant: !unit.faceUp
            ? 'gold'
            : unit.stance === 'DEFENSE'
              ? 'primary'
              : 'secondary',
          disabled: !canSwitch,
          disabledReason: switchDisabledReason,
          onTrigger: () => callbacks.onSwitchStance(inspected.slot),
        });

        if (
          unit.faceUp &&
          (card.category === 'Special Unit' ||
            card.category === 'Evolved Unit') &&
          card.subtype === 'Active (Once per turn)'
        ) {
          const eff = getActiveUnitEffectTargets(
            state,
            inspected.playerId,
            inspected.slot,
          );
          actions.push({
            id: 'unit-active',
            label: 'Activate Effect',
            pillLabel: 'ACTIVATE',
            sublabel: 'Active (Once per turn)',
            variant: 'gold',
            disabled: !(eff.canActivate ?? eff.eligible.length > 0),
            disabledReason: eff.reason,
            onTrigger: () => callbacks.onStartUnitEffect(inspected.slot),
          });
        }
      } else if (state.phase === 'COMBAT') {
        const oppUnits = getOccupiedDeploymentSlots(
          state,
          opponentId(inspected.playerId),
        );
        const canAttack =
          unit.faceUp &&
          unit.stance === 'ATTACK' &&
          !unit.hasAttackedThisTurn;
        let atkDisabledReason: string | undefined;
        if (!unit.faceUp || unit.stance !== 'ATTACK') {
          atkDisabledReason = 'Must be face-up in Attack Stance';
        } else if (unit.hasAttackedThisTurn) {
          atkDisabledReason = 'Already attacked this turn';
        }
        actions.push({
          id: 'attack',
          label: oppUnits.length === 0 ? 'Direct Attack!' : 'Declare Attack',
          pillLabel: oppUnits.length === 0 ? 'DIRECT ATTACK' : 'ATTACK',
          sublabel:
            oppUnits.length === 0
              ? 'Opposing board is open'
              : 'Choose enemy target',
          variant: 'danger',
          disabled: !canAttack,
          disabledReason: atkDisabledReason,
          onTrigger: () => callbacks.onStartAttack(inspected.slot),
        });
      }
    }
  }

  return actions;
}

interface CardInspectorDrawerProps extends CardActionCallbacks {
  state: GameState;
  viewingPlayer: PlayerId;
  isVsAi?: boolean;
  inspected: InspectedLocation | null;
  onClose: () => void;
}

export function CardInspectorDrawer({
  state,
  viewingPlayer,
  isVsAi = false,
  inspected,
  onClose,
  onStartDeploy,
  onStartPromote,
  onSwitchStance,
  onStartSetTrap,
  onStartSpell,
  onActivateField,
  onStartUnitEffect,
  onStartAttack,
}: CardInspectorDrawerProps) {
  const { activeUniverse } = useUniverse();

  useEffect(() => {
    if (!inspected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspected, onClose]);

  if (!inspected) return null;

  // Resolve card instance, face-up visibility, and live stats
  let cardId: string | null = null;
  let hiddenFromViewer = false;
  let subtitle = '';
  let stats = null;
  let unitStance: string | null = null;
  let equippedRelicNames: string[] = [];
  let equippedUnitName: string | null = null;
  let setTurnInfo: string | null = null;

  if (inspected.kind === 'HAND') {
    cardId = inspected.instance.cardId;
    subtitle = `${state.players[inspected.playerId].name}'s Hand`;
  } else if (inspected.kind === 'FALLEN') {
    cardId = inspected.instance.cardId;
    subtitle = `${state.players[inspected.playerId].name}'s Discard Zone`;
  } else if (inspected.kind === 'EVOLUTION') {
    cardId = inspected.instance.cardId;
    subtitle = `${state.players[inspected.playerId].name}'s Evolution Zone`;
  } else if (inspected.kind === 'VOID') {
    cardId = inspected.instance.cardId;
    subtitle = `${state.players[inspected.playerId].name}'s Void Zone`;
  } else if (inspected.kind === 'DIVINE_INTERVENTION') {
    if (!state.divineIntervention) return null;
    cardId = state.divineIntervention.instance.cardId;
    subtitle = `Field Zone (${state.players[state.divineIntervention.controller].name})`;
  } else if (inspected.kind === 'DEPLOYMENT') {
    const u = state.players[inspected.playerId].deploymentZones[inspected.slot];
    if (!u) return null;
    cardId = u.instance.cardId;
    hiddenFromViewer = !u.faceUp && inspected.playerId !== viewingPlayer;
    subtitle = `${state.players[inspected.playerId].name} • Unit Zone ${inspected.slot + 1}`;
    stats = getEffectiveStats(state, inspected.playerId, inspected.slot);
    unitStance = u.faceUp
      ? `${u.stance === 'ATTACK' ? 'Attack' : 'Defense'} Stance`
      : 'Concealed (Face-Down Defense)';

    if (stats && stats.equippedRelicIds.length > 0) {
      for (const p of state.players) {
        for (const st of p.strategyZones) {
          if (st && stats.equippedRelicIds.includes(st.instance.instanceId)) {
            equippedRelicNames.push(requireCardById(st.instance.cardId).name);
          }
        }
      }
    }
  } else if (inspected.kind === 'STRATEGY') {
    const st = state.players[inspected.playerId].strategyZones[inspected.slot];
    if (!st) return null;
    cardId = st.instance.cardId;
    hiddenFromViewer = !st.faceUp && inspected.playerId !== viewingPlayer;
    subtitle = `${state.players[inspected.playerId].name} • Strategy Zone ${inspected.slot + 1}`;
    if (!st.faceUp) {
      setTurnInfo =
        st.setTurn >= state.turnNumber
          ? `Set on Turn ${st.setTurn} (Locked until next turn)`
          : `Set on Turn ${st.setTurn} (Live & Ready)`;
    }
    if (st.equippedToInstanceId) {
      for (const p of state.players) {
        for (const u of p.deploymentZones) {
          if (u && u.instance.instanceId === st.equippedToInstanceId) {
            equippedUnitName = requireCardById(u.instance.cardId).name;
          }
        }
      }
    }
  }

  if (!cardId) return null;

  // Concealed / Set opponent card view (centered landscape dialog)
  if (hiddenFromViewer) {
    return (
      <div
        data-card-inspector-drawer="true"
        onClick={onClose}
        className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,520px)] overflow-y-auto rounded-2xl border border-indigo-400/50 bg-slate-950/95 p-4 shadow-2xl backdrop-blur"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                {subtitle}
              </p>
              <h3 className="mt-0.5 text-base font-bold text-slate-100">
                {inspected.kind === 'DEPLOYMENT'
                  ? 'Concealed Unit'
                  : 'Set Strategy Card'}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-300 hover:text-white"
            >
              ✕
            </button>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {inspected.kind === 'DEPLOYMENT'
              ? 'This enemy unit is Concealed face-down in Defense Stance. Its stats and Affinity are revealed during Combat Step 3 or when manually flipped.'
              : isVsAi
                ? 'This enemy card is Set face-down in the Strategy Zone and may activate when its condition is met.'
                : 'This enemy card is Set face-down in the Strategy Zone. Swap player perspective in Hotseat mode to inspect it as its owner.'}
          </p>
        </div>
      </div>
    );
  }

  const card = activeUniverse.requireCardById(cardId);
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
  const displayText = activeUniverse.formatCardText(card);
  const elTheme = elLabel ? ELEMENT_THEMES[elLabel] : null;
  const catTheme = CATEGORY_THEMES[card.category];

  const actions = buildContextualCardActions(
    state,
    viewingPlayer,
    inspected,
    {
      onStartDeploy,
      onStartPromote,
      onSwitchStance,
      onStartSetTrap,
      onStartSpell,
      onActivateField,
      onStartUnitEffect,
      onStartAttack,
    },
    activeUniverse,
  );

  const baseAtk = isUnitCard(card) ? card.atk : null;
  const baseDef = isUnitCard(card) ? card.def : null;
  const effAtk = stats?.atk ?? baseAtk;
  const effDef = stats?.def ?? baseDef;

  return (
    <div
      data-card-inspector-drawer="true"
      onClick={onClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          borderColor: frame.outerBorder,
          background: frame.background,
          boxShadow: `${frame.boxShadow}, 0 20px 55px rgba(0,0,0,0.92)`,
        }}
        className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,620px)] overflow-y-auto rounded-2xl border-2 p-4 [@media(max-height:480px)]:p-3"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/85">
              {subtitle}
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

        {/* Landscape 2-Column Detail Grid */}
        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-[205px_1fr]">
          {/* Left: Art + Live Stats */}
          <div className="space-y-2">
            {card.imagePath && (
              <div
                className="relative aspect-[16/11] w-full overflow-hidden rounded-lg border bg-slate-950"
                style={{ borderColor: `${frame.outerBorder}88` }}
              >
                <CardArtImage imagePath={card.imagePath} alt={card.name} />
              </div>
            )}

            {isUnitCard(card) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/90 px-3 py-1.5 font-mono text-xs">
                <div className="flex items-center gap-3">
                  <div className="inline-flex items-center gap-1">
                    <SwordIcon className="h-3 w-3 text-amber-300" />
                    <span className="text-[10px] text-slate-400">ATK </span>
                    <span
                      className={`font-extrabold ${
                        effAtk! > baseAtk!
                          ? 'text-emerald-300'
                          : effAtk! < baseAtk!
                            ? 'text-rose-400'
                            : 'text-white'
                      }`}
                    >
                      {effAtk}
                    </span>
                    {effAtk !== baseAtk && (
                      <span className="ml-0.5 text-[10px] text-slate-500">
                        ({baseAtk})
                      </span>
                    )}
                  </div>
                  <div className="inline-flex items-center gap-1">
                    <ShieldIcon className="h-3 w-3 text-cyan-300" />
                    <span className="text-[10px] text-slate-400">DEF </span>
                    <span
                      className={`font-extrabold ${
                        effDef! > baseDef!
                          ? 'text-cyan-300'
                          : effDef! < baseDef!
                            ? 'text-rose-400'
                            : 'text-white'
                      }`}
                    >
                      {effDef}
                    </span>
                    {effDef !== baseDef && (
                      <span className="ml-0.5 text-[10px] text-slate-500">
                        ({baseDef})
                      </span>
                    )}
                  </div>
                </div>
                {unitStance && (
                  <span className="font-sans text-[10px] font-semibold text-slate-300">
                    {unitStance}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right: Badges + Tether/Set Info + Rules Text + Actions */}
          <div className="flex min-w-0 flex-col justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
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

              {equippedRelicNames.length > 0 && (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-md border border-yellow-400/40 bg-yellow-950/30 px-2.5 py-1 text-[11px] font-semibold text-yellow-200">
                  <RelicBadgeIcon className="h-3.5 w-3.5 shrink-0 text-yellow-300" />
                  <span>Equipped Relic: {equippedRelicNames.join(', ')}</span>
                </div>
              )}

              {equippedUnitName && (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-md border border-yellow-400/40 bg-yellow-950/30 px-2.5 py-1 text-[11px] font-semibold text-yellow-200">
                  <RelicBadgeIcon className="h-3.5 w-3.5 shrink-0 text-yellow-300" />
                  <span>Tethered to: {equippedUnitName}</span>
                </div>
              )}

              {setTurnInfo && (
                <div className="mt-1.5 rounded-md border border-pink-400/40 bg-pink-950/30 px-2.5 py-1 text-[11px] font-semibold text-pink-200">
                  ❖ {setTurnInfo}
                </div>
              )}

              {/* Effect / Lore Text */}
              <p className="mt-2 rounded-lg border border-slate-800/90 bg-slate-950/90 p-2.5 text-xs leading-relaxed text-slate-200">
                {displayText}
              </p>
            </div>

            {/* Contextual Actions */}
            {actions.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {actions.map((act) => {
                  const style =
                    act.variant === 'primary'
                      ? 'border-cyan-400/70 bg-cyan-600/80 hover:bg-cyan-500 text-white'
                      : act.variant === 'gold'
                        ? 'border-amber-400/80 bg-amber-600/85 hover:bg-amber-500 text-white'
                        : act.variant === 'danger'
                          ? 'border-rose-400/80 bg-rose-600/85 hover:bg-rose-500 text-white'
                          : 'border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-100';
                  return (
                    <button
                      key={act.id}
                      type="button"
                      disabled={act.disabled}
                      onClick={act.onTrigger}
                      className={`flex min-h-[36px] flex-col items-center justify-center rounded-lg border px-3 py-1.5 text-center transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${
                        actions.length === 1 ? 'col-span-2' : ''
                      } ${style}`}
                    >
                      <span className="text-xs font-extrabold">{act.label}</span>
                      {act.disabled && act.disabledReason ? (
                        <span className="mt-0.5 text-[9px] leading-tight text-slate-200/90">
                          {act.disabledReason}
                        </span>
                      ) : (
                        act.sublabel && (
                          <span className="mt-0.5 text-[9px] leading-tight opacity-85">
                            {act.sublabel}
                          </span>
                        )
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

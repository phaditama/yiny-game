import type { ReactNode } from 'react';
import { affinityIndexToElement } from '../../data';
import { useUniverse } from '../context/UniverseContext';
import { AffinityCycleWheel } from './AffinityCycleWheel';
import { CompassSigil, ElementIcon, ShieldIcon, SwordIcon } from './CardIcons';
import { MuteToggleButton } from './MuteToggleButton';
import { SpeedToggleButton } from './SpeedToggleButton';

export type HubNavId = 'PLAY' | 'DECKS' | 'MULTIVERSE' | 'CODEX';

interface HubShellProps {
  activeNav: HubNavId;
  hasActiveMatch: boolean;
  onSelectNav: (nav: HubNavId) => void;
  onResumeBattle: () => void;
  children: ReactNode;
}

const RAIL_ITEMS: Array<{
  id: HubNavId | 'STORE';
  label: string;
  shortLabel: string;
  icon: string;
  disabled?: boolean;
}> = [
  { id: 'PLAY', label: 'Play / Battle', shortLabel: 'Play', icon: '⚔' },
  { id: 'DECKS', label: 'Deck Editor', shortLabel: 'Decks', icon: '❖' },
  { id: 'MULTIVERSE', label: 'Multiverse Hub', shortLabel: 'Worlds', icon: '✦' },
  { id: 'CODEX', label: 'Codex / Rules', shortLabel: 'Codex', icon: '📖' },
  { id: 'STORE', label: 'Store', shortLabel: 'Store', icon: '✧', disabled: true },
];

export function HubShell({
  activeNav,
  hasActiveMatch,
  onSelectNav,
  onResumeBattle,
  children,
}: HubShellProps) {
  const { activeUniverse, activeOverrideId } = useUniverse();

  return (
    <div
      data-hub-shell="true"
      className="yiny-hub-grid h-full w-full overflow-hidden bg-[#050811] text-slate-100"
    >
      {/* Left Navigation Rail (~18-20%, compact icon + short-label under max-height: 480px) */}
      <nav
        aria-label="Main Navigation"
        className="flex h-full min-h-0 flex-col justify-between border-r border-amber-500/25 bg-gradient-to-b from-[#0c1222] via-[#090d19] to-[#05070e] p-2.5 max-[480px]:p-1.5"
      >
        <div className="flex min-h-0 flex-col gap-2">
          {/* Brand + Active Universe Chip */}
          <div className="flex items-center justify-between gap-1.5 border-b border-amber-500/20 pb-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <CompassSigil
                className="h-5 w-5 shrink-0"
                style={{ color: activeUniverse.theme.cardBackCrestTint }}
              />
              <div className="min-w-0">
                <div className="text-sm font-black leading-none tracking-[0.22em] text-amber-300">
                  YINY
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[8.5px] font-bold text-slate-400">
                  <span
                    className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: activeUniverse.theme.borderAccent }}
                  />
                  <span className="truncate">{activeUniverse.manifest.title}</span>
                  {activeOverrideId && (
                    <span className="rounded bg-fuchsia-600/80 px-1 text-[6.5px] font-black text-white">
                      DEV
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Primary Navigation Items */}
          <div className="flex flex-col gap-1">
            {RAIL_ITEMS.map((item) => {
              const isActive = !item.disabled && activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  data-hub-nav={item.id}
                  onClick={() => {
                    if (!item.disabled) onSelectNav(item.id as HubNavId);
                  }}
                  className={`flex w-full items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-left text-xs font-extrabold transition active:scale-[0.98] ${
                    item.disabled
                      ? 'cursor-not-allowed border-slate-800/70 bg-slate-950/40 text-slate-600'
                      : isActive
                        ? 'border-amber-300/80 bg-gradient-to-r from-amber-600/30 via-amber-500/15 to-transparent text-amber-100 shadow-[0_0_16px_rgba(245,158,11,0.18)]'
                        : 'border-slate-800/80 bg-slate-900/55 text-slate-300 hover:border-amber-400/45 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-4 shrink-0 text-center text-xs">{item.icon}</span>
                    <span className="yiny-compact-hide truncate">{item.label}</span>
                    <span className="hidden truncate text-[10px] [@media(max-height:480px)]:inline">
                      {item.shortLabel}
                    </span>
                  </span>
                  {item.disabled && (
                    <span className="shrink-0 rounded-full border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 text-[7px] font-black uppercase tracking-wider text-slate-500">
                      Soon
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {hasActiveMatch && (
            <button
              type="button"
              onClick={onResumeBattle}
              className="mt-1 rounded-xl border border-emerald-400/65 bg-emerald-950/60 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-200 transition hover:bg-emerald-900/70"
            >
              ▸ Resume Active Duel
            </button>
          )}
        </div>

        {/* Bottom Utility Controls */}
        <div className="flex items-center justify-between gap-1.5 border-t border-slate-800/90 pt-2">
          <div className="flex items-center gap-1">
            <SpeedToggleButton />
            <MuteToggleButton />
          </div>
          <span className="yiny-compact-hide truncate font-mono text-[8px] font-bold uppercase tracking-wider text-slate-500">
            Landscape
          </span>
        </div>
      </nav>

      {/* Main Workspace (~80-82%) */}
      <main className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,rgba(20,30,54,0.65)_0%,#060913_68%,#04060c_100%)]">
        {children}
      </main>
    </div>
  );
}

/**
 * Compact Landscape Codex / Quick-Rules reference view inside HubShell.
 */
export function CodexRulesView() {
  const { activeUniverse } = useUniverse();
  const affinities = activeUniverse.glossary.affinities;

  return (
    <div className="hand-scroll h-full w-full overflow-y-auto p-4 [@media(max-height:480px)]:p-2.5">
      <div className="mx-auto max-w-4xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 pb-2">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-amber-300/90">
              Universal Tactical Codex
            </p>
            <h1 className="text-lg font-black text-white [@media(max-height:480px)]:text-sm">
              YINY Core Rules &amp; {activeUniverse.manifest.title} Cycle
            </h1>
          </div>
          <span className="rounded-full border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-[9.5px] font-bold text-slate-300">
            4,000 HP • 20–30 Reserve • Max 5 Evolution • Max 3 Copies
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Affinity Cycle & Option 2 Card Frames */}
          <div className="rounded-2xl border border-amber-500/25 bg-slate-950/80 p-3">
            <h2 className="text-xs font-black uppercase tracking-wider text-amber-300">
              Universal Affinity Cycle (0 › 1 › 2 › 3 › 0)
            </h2>
            <div className="mt-2.5 flex items-center gap-3">
              <AffinityCycleWheel tooltipAlign="left" />
              <div className="min-w-0 flex-1 space-y-1 text-[10.5px] leading-snug text-slate-200">
                <div>
                  <span className="font-black text-orange-300">Break:</span>{' '}
                  Advantaged attacker gains <strong className="font-mono">+300 ATK</strong> + <strong>Piercing</strong>.
                </div>
                <div>
                  <span className="font-black text-cyan-300">Fortify:</span>{' '}
                  Advantaged Defense Stance defender gains <strong className="font-mono">+500 DEF</strong>.
                </div>
                <div>
                  <span className="font-black text-amber-300">Open Flank:</span>{' '}
                  Advantaged Attack Stance defender gets no Fortify bonus.
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1.5 text-[10px] font-bold">
              {([0, 1, 2, 3] as const).map((idx) => {
                const color = activeUniverse.getAffinityColor(idx);
                const el = affinityIndexToElement(idx);
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-1.5 rounded-lg border px-2 py-1"
                    style={{
                      borderColor: color,
                      backgroundColor: `${color}18`,
                      color,
                    }}
                  >
                    <ElementIcon element={el} className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {affinities[idx]?.label} › {affinities[(idx + 1) % 4]?.label}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 border-t border-slate-800 pt-2">
              <div className="text-[9.5px] font-black uppercase tracking-wider text-slate-400">
                Option 2 Frame Identification
              </div>
              <div className="mt-1.5 space-y-1 text-[10px] text-slate-300">
                <div>
                  <strong className="text-slate-100">Units:</strong> Outer border = Affinity color.{' '}
                  <span className="text-slate-200">Normal</span> (clean single border),{' '}
                  <span className="text-amber-200">Special</span> (double-bevel rim + keyword strip),{' '}
                  <span className="text-amber-100">Evolved</span> (silver-gold crown border + ♛ EVO crest).
                </div>
                <div className="flex flex-wrap gap-1.5 pt-0.5 text-[9.5px] font-extrabold">
                  <span className="rounded border border-emerald-400 bg-emerald-950/70 px-2 py-0.5 text-emerald-200">
                    Spell • Emerald
                  </span>
                  <span className="rounded border border-pink-400 bg-pink-950/70 px-2 py-0.5 text-pink-200">
                    Trap • Rose-Pink
                  </span>
                  <span className="rounded border border-teal-400 bg-teal-950/70 px-2 py-0.5 text-amber-200">
                    Field • Teal-Gold
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Turn Loop, 6-Step Combat & LIFO Trap Clash */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3">
            <h2 className="text-xs font-black uppercase tracking-wider text-cyan-300">
              4-Phase Loop &amp; 6-Step Combat
            </h2>
            <ul className="mt-2 space-y-1.5 text-[10.5px] leading-snug text-slate-300">
              <li>
                <strong className="text-white">Turn Loop:</strong> Draw → Action → Combat → End (Turn-1 skips Draw &amp; Combat; End Phase hand limit is 6).
              </li>
              <li>
                <strong className="text-white">1 Shared Standard Deployment / Turn:</strong> Shared across Deploy, Conceal, and Promote. Rank Up and Evolve have no per-turn cap.
              </li>
              <li>
                <strong className="text-white">6-Step Combat:</strong> (1) Declare Attack → (2) Trap Clash window → (3) Concealed unit flips into Defense Stance → (4) Break / Fortify &amp; Combat Damage → (5) Resolve On Reveal → (6) Send defeated unit to Discard Zone &amp; resolve On Exit.
              </li>
              <li>
                <strong className="text-white">LIFO Trap Clash:</strong> Traps must be Set face-down first and cannot activate on the turn they are Set. Only a Counter Trap can respond to another Counter Trap.
              </li>
              <li className="flex items-center gap-2 pt-1 text-[10px] text-amber-200">
                <SwordIcon className="h-3 w-3 shrink-0 text-amber-300" />
                <span>Attack Stance deals &amp; takes Combat Damage</span>
                <ShieldIcon className="h-3 w-3 shrink-0 text-cyan-300" />
                <span>Defense Stance blocks non-Piercing damage</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

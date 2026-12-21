import { useEffect, useState } from 'react';
import {
  getBattleSpeed,
  subscribeBattleSpeed,
  toggleBattleSpeed,
  type BattleSpeed,
} from '../presentation/playbackQueue';

export function SpeedToggleButton() {
  const [speed, setSpeed] = useState<BattleSpeed>(() => getBattleSpeed());

  useEffect(() => subscribeBattleSpeed(setSpeed), []);

  const isFast = speed === 'FAST';

  return (
    <button
      type="button"
      onClick={() => toggleBattleSpeed()}
      aria-label={isFast ? 'Battle speed: Fast (tap for Normal)' : 'Battle speed: Normal (tap for Fast)'}
      title={isFast ? 'Battle Speed: Fast (2×) — Tap for Normal' : 'Battle Speed: Normal (1×) — Tap for Fast'}
      className={`flex h-6 items-center justify-center rounded border px-1.5 font-mono text-[8.5px] font-black uppercase tracking-tight transition active:scale-95 ${
        isFast
          ? 'border-cyan-400/70 bg-cyan-950/75 text-cyan-200 hover:border-cyan-300'
          : 'border-amber-500/40 bg-slate-900 text-amber-200 hover:border-amber-400'
      }`}
    >
      {isFast ? '2×' : '1×'}
    </button>
  );
}

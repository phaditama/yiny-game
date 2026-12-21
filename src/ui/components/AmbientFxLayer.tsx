import { useEffect, useState } from 'react';
import type { AmbientFxType } from '../../data/types';

interface AmbientFxLayerProps {
  preset: AmbientFxType;
  centerEmblemPath?: string;
}

interface MoteSpec {
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
  opacity: number;
}

const MOTES: readonly MoteSpec[] = [
  { left: '8%', top: '86%', size: 3, delay: '0s', duration: '6.8s', opacity: 0.55 },
  { left: '19%', top: '62%', size: 2, delay: '1.4s', duration: '7.6s', opacity: 0.42 },
  { left: '28%', top: '92%', size: 3.5, delay: '2.9s', duration: '6.2s', opacity: 0.5 },
  { left: '37%', top: '44%', size: 2, delay: '0.7s', duration: '8.4s', opacity: 0.35 },
  { left: '49%', top: '88%', size: 3, delay: '3.6s', duration: '7.1s', opacity: 0.48 },
  { left: '58%', top: '26%', size: 2.5, delay: '1.9s', duration: '8.0s', opacity: 0.38 },
  { left: '67%', top: '80%', size: 3, delay: '0.4s', duration: '6.5s', opacity: 0.52 },
  { left: '76%', top: '52%', size: 2, delay: '4.1s', duration: '7.4s', opacity: 0.4 },
  { left: '84%', top: '90%', size: 3.5, delay: '2.2s', duration: '6.9s', opacity: 0.5 },
  { left: '92%', top: '34%', size: 2, delay: '3.1s', duration: '8.2s', opacity: 0.36 },
  { left: '14%', top: '20%', size: 2.5, delay: '2.6s', duration: '7.8s', opacity: 0.34 },
  { left: '72%', top: '16%', size: 2, delay: '0.9s', duration: '8.6s', opacity: 0.38 },
];

export function AmbientFxLayer({
  preset,
  centerEmblemPath,
}: AmbientFxLayerProps) {
  const [emblemFailed, setEmblemFailed] = useState(false);

  useEffect(() => {
    setEmblemFailed(false);
  }, [centerEmblemPath]);

  const showEmblem = Boolean(centerEmblemPath && !emblemFailed);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]"
    >
      {/* Neutral Geometric Nexus Corner Brackets & Subtle Center Medallion Ring */}
      <svg
        viewBox="0 0 400 520"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.14]"
      >
        <circle
          cx="200"
          cy="260"
          r="94"
          fill="none"
          stroke="var(--yiny-mat-border)"
          strokeWidth="1"
          strokeDasharray="4 5"
        />
        <polygon
          points="200,156 304,260 200,364 96,260"
          fill="none"
          stroke="var(--yiny-mat-border)"
          strokeWidth="0.9"
        />
      </svg>

      {/* Optional Low-Opacity Universe Center Emblem (~16% opacity) */}
      {showEmblem && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <img
            src={centerEmblemPath}
            alt=""
            onError={() => setEmblemFailed(true)}
            className="h-36 w-36 object-contain opacity-[0.16] mix-blend-screen select-none"
          />
        </div>
      )}

      {/* Lightweight CSS-Only Ambient Atmosphere Particles */}
      {preset !== 'NONE' && (
        <div className="ambient-fx-particles pointer-events-none absolute inset-0">
          {MOTES.map((mote, i) => {
            if (preset === 'EMBERS') {
              return (
                <span
                  key={i}
                  className="ambient-ember absolute rounded-full"
                  style={{
                    left: mote.left,
                    top: mote.top,
                    width: `${mote.size}px`,
                    height: `${mote.size}px`,
                    background: 'var(--yiny-midline-glow)',
                    boxShadow: '0 0 6px var(--yiny-midline-glow)',
                    opacity: mote.opacity,
                    animationDelay: mote.delay,
                    animationDuration: mote.duration,
                  }}
                />
              );
            }
            if (preset === 'SNOW_DRIFT') {
              return (
                <span
                  key={i}
                  className="ambient-snow absolute rounded-full bg-sky-100/85"
                  style={{
                    left: mote.left,
                    top: `${(i * 9) % 45}%`,
                    width: `${mote.size + 0.5}px`,
                    height: `${mote.size + 0.5}px`,
                    boxShadow: '0 0 5px rgba(224,242,254,0.65)',
                    opacity: mote.opacity,
                    animationDelay: mote.delay,
                    animationDuration: mote.duration,
                  }}
                />
              );
            }
            if (preset === 'CHALK_DUST') {
              return (
                <span
                  key={i}
                  className="ambient-chalk absolute rounded-full bg-slate-200/70"
                  style={{
                    left: mote.left,
                    top: mote.top,
                    width: `${mote.size}px`,
                    height: `${mote.size}px`,
                    opacity: mote.opacity * 0.75,
                    animationDelay: mote.delay,
                    animationDuration: mote.duration,
                  }}
                />
              );
            }
            // STARFIELD
            return (
              <span
                key={i}
                className="ambient-star absolute rounded-full bg-white"
                style={{
                  left: mote.left,
                  top: `${(i * 17 + 7) % 92}%`,
                  width: `${Math.max(1.5, mote.size - 0.5)}px`,
                  height: `${Math.max(1.5, mote.size - 0.5)}px`,
                  boxShadow: '0 0 6px rgba(255,255,255,0.75)',
                  opacity: mote.opacity,
                  animationDelay: mote.delay,
                  animationDuration: mote.duration,
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

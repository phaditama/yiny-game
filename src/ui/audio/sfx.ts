import type { ElementType } from '../../data/types';

export type SfxId =
  // UI
  | 'uiClick'
  | 'cardSelect'
  // Actions
  | 'draw'
  | 'deploy'
  | 'conceal'
  | 'setTrap'
  | 'promote'
  | 'evolve'
  | 'stanceSwitch'
  | 'specialReveal'
  | 'spellCast'
  | 'relicEquip'
  | 'fieldCast'
  | 'trapSnare'
  | 'trapCounter'
  | 'discard'
  | 'exile'
  // Combat & Flow
  | 'attackSlash'
  | 'attackBlocked'
  | 'damageHit'
  | 'breakImpact'
  | 'fortifyRing'
  | 'openFlankCrack'
  | 'destroyExplosion'
  | 'phaseShift'
  | 'victory'
  | 'defeat';

export interface SfxOptions {
  element?: ElementType | null;
  volume?: number;
  pitch?: number;
}

export type HapticKind = 'light' | 'hit' | 'explode' | 'lethal';

const STORAGE_KEY = 'yiny:sfx-muted';
const MASTER_GAIN = 0.28;
const COOLDOWN_MS = 40;

let ctx: AudioContext | null = null;
let masterGainNode: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let mutedState = loadMutedPreference();
const lastPlayedAt = new Map<SfxId, number>();
const muteListeners = new Set<(muted: boolean) => void>();

function loadMutedPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!ctx) {
    try {
      ctx = new AudioCtx();
      masterGainNode = ctx.createGain();
      masterGainNode.gain.value = mutedState ? 0 : MASTER_GAIN;
      masterGainNode.connect(ctx.destination);
    } catch {
      return null;
    }
  }
  return ctx;
}

function getNoiseBuffer(ac: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ac.sampleRate * 1.0);
  const buf = ac.createBuffer(1, length, ac.sampleRate);
  const data = buf.getChannelData(0);
  // Slightly pink-weighted noise for warmer foley
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.28) * 1.4));
  }
  noiseBuffer = buf;
  return buf;
}

/**
 * Unlocks / resumes the Web Audio context on the first pointerdown gesture
 * (required by Android Chrome and mobile Safari autoplay policies).
 */
export function unlockAudio(): void {
  const ac = getAudioContext();
  if (!ac) return;
  if (ac.state === 'suspended') {
    void ac.resume().catch(() => {});
  }
}

export function isMuted(): boolean {
  return mutedState;
}

export function setMuted(muted: boolean): void {
  mutedState = muted;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, muted ? 'true' : 'false');
    } catch {
      // Ignore storage quota errors
    }
  }
  if (masterGainNode && ctx) {
    masterGainNode.gain.setTargetAtTime(
      muted ? 0 : MASTER_GAIN,
      ctx.currentTime,
      0.015,
    );
  }
  muteListeners.forEach((cb) => cb(muted));
}

export function toggleMuted(): boolean {
  const next = !mutedState;
  setMuted(next);
  if (!next) {
    unlockAudio();
    playSfx('uiClick');
  }
  return next;
}

export function subscribeMuted(listener: (muted: boolean) => void): () => void {
  muteListeners.add(listener);
  return () => {
    muteListeners.delete(listener);
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Feature-detected Android haptic pulse (respects mute state and prefers-reduced-motion).
 */
export function triggerHaptic(kind: HapticKind): void {
  if (mutedState || prefersReducedMotion()) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    switch (kind) {
      case 'light':
        navigator.vibrate(10);
        break;
      case 'hit':
        navigator.vibrate(24);
        break;
      case 'explode':
        navigator.vibrate([22, 35, 32]);
        break;
      case 'lethal':
        navigator.vibrate([35, 40, 55]);
        break;
    }
  } catch {
    // Silent fallback on restricted browsers
  }
}

// === LOW-LEVEL SYNTHESIS HELPERS (Warm Fantasy Foley) ===

function tone(
  ac: AudioContext,
  dest: AudioNode,
  {
    type = 'triangle',
    startFreq,
    endFreq,
    startTime,
    duration,
    gain = 0.5,
    attack = 0.004,
    lowpass,
  }: {
    type?: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startTime: number;
    duration: number;
    gain?: number;
    attack?: number;
    lowpass?: number;
  },
): void {
  const osc = ac.createOscillator();
  const env = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, endFreq),
      startTime + duration,
    );
  }

  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain, startTime + Math.min(attack, duration * 0.4));
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  if (lowpass) {
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(lowpass, startTime);
    osc.connect(filter);
    filter.connect(env);
  } else {
    osc.connect(env);
  }
  env.connect(dest);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

function noiseBurst(
  ac: AudioContext,
  dest: AudioNode,
  {
    filterType = 'bandpass',
    startFreq,
    endFreq,
    q = 1.6,
    startTime,
    duration,
    gain = 0.45,
    attack = 0.005,
  }: {
    filterType?: BiquadFilterType;
    startFreq: number;
    endFreq?: number;
    q?: number;
    startTime: number;
    duration: number;
    gain?: number;
    attack?: number;
  },
): void {
  const src = ac.createBufferSource();
  src.buffer = getNoiseBuffer(ac);

  const filter = ac.createBiquadFilter();
  filter.type = filterType;
  filter.Q.setValueAtTime(q, startTime);
  filter.frequency.setValueAtTime(Math.max(40, startFreq), startTime);
  if (endFreq !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, endFreq),
      startTime + duration,
    );
  }

  const env = ac.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(gain, startTime + Math.min(attack, duration * 0.35));
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter);
  filter.connect(env);
  env.connect(dest);

  const offset = Math.random() * 0.35;
  src.start(startTime, offset, duration + 0.03);
  src.stop(startTime + duration + 0.03);
}

export function playSfx(id: SfxId, options: SfxOptions = {}): void {
  if (mutedState) return;

  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const prev = lastPlayedAt.get(id) ?? 0;
  if (nowMs - prev < COOLDOWN_MS) return;
  lastPlayedAt.set(id, nowMs);

  const ac = getAudioContext();
  if (!ac || !masterGainNode) return;
  if (ac.state === 'suspended') {
    void ac.resume().catch(() => {});
  }

  const vol = options.volume ?? 1;
  const pitch = options.pitch ?? 1;
  const out = ac.createGain();
  out.gain.value = vol;
  out.connect(masterGainNode);

  const t = ac.currentTime + 0.002;

  switch (id) {
    case 'uiClick': {
      // Crisp tactile wood/brass click
      tone(ac, out, {
        type: 'triangle',
        startFreq: 760 * pitch,
        endFreq: 260 * pitch,
        startTime: t,
        duration: 0.038,
        gain: 0.42,
        attack: 0.002,
        lowpass: 2200,
      });
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 2400 * pitch,
        q: 2.6,
        startTime: t,
        duration: 0.022,
        gain: 0.25,
        attack: 0.001,
      });
      break;
    }

    case 'cardSelect': {
      // Soft parchment flick
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 1800 * pitch,
        endFreq: 3200 * pitch,
        q: 1.4,
        startTime: t,
        duration: 0.055,
        gain: 0.34,
        attack: 0.004,
      });
      tone(ac, out, {
        type: 'sine',
        startFreq: 520 * pitch,
        endFreq: 690 * pitch,
        startTime: t,
        duration: 0.045,
        gain: 0.14,
      });
      break;
    }

    case 'draw': {
      // Swift parchment slide off deck
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 1100,
        endFreq: 2900,
        q: 1.1,
        startTime: t,
        duration: 0.11,
        gain: 0.44,
        attack: 0.012,
      });
      tone(ac, out, {
        type: 'sine',
        startFreq: 440,
        endFreq: 587,
        startTime: t + 0.03,
        duration: 0.09,
        gain: 0.15,
      });
      break;
    }

    case 'deploy': {
      // Grounded stone-table thud + warm brass resonance
      tone(ac, out, {
        type: 'sine',
        startFreq: 165,
        endFreq: 54,
        startTime: t,
        duration: 0.14,
        gain: 0.72,
        attack: 0.003,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: 330,
        endFreq: 195,
        startTime: t,
        duration: 0.09,
        gain: 0.24,
        lowpass: 900,
      });
      noiseBurst(ac, out, {
        filterType: 'lowpass',
        startFreq: 620,
        endFreq: 180,
        q: 0.9,
        startTime: t,
        duration: 0.09,
        gain: 0.4,
      });
      break;
    }

    case 'conceal':
    case 'setTrap': {
      // Muted stone/leather latch
      tone(ac, out, {
        type: 'triangle',
        startFreq: 210,
        endFreq: 95,
        startTime: t,
        duration: 0.085,
        gain: 0.42,
        lowpass: 650,
      });
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 900,
        endFreq: 420,
        q: 2.2,
        startTime: t + 0.015,
        duration: 0.06,
        gain: 0.28,
      });
      break;
    }

    case 'promote': {
      // Grounded impact + warm brass/bell 5th chime
      tone(ac, out, {
        type: 'sine',
        startFreq: 150,
        endFreq: 58,
        startTime: t,
        duration: 0.16,
        gain: 0.65,
      });
      [392, 587.3, 784].forEach((freq, i) => {
        tone(ac, out, {
          type: 'triangle',
          startFreq: freq,
          startTime: t + 0.02 + i * 0.045,
          duration: 0.28,
          gain: 0.28 - i * 0.04,
          attack: 0.008,
          lowpass: 2400,
        });
      });
      break;
    }

    case 'evolve': {
      // Ascending arcane violet/gold harmonic swell
      const notes = [293.66, 369.99, 440, 587.33, 739.99];
      notes.forEach((freq, i) => {
        tone(ac, out, {
          type: 'triangle',
          startFreq: freq * 0.98,
          endFreq: freq,
          startTime: t + i * 0.05,
          duration: 0.38,
          gain: 0.24,
          attack: 0.025,
          lowpass: 2800,
        });
      });
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 600,
        endFreq: 3400,
        q: 1.8,
        startTime: t,
        duration: 0.35,
        gain: 0.28,
        attack: 0.06,
      });
      break;
    }

    case 'stanceSwitch': {
      // Crisp pivot whoosh + leather turn
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 1200,
        endFreq: 2100,
        q: 1.5,
        startTime: t,
        duration: 0.08,
        gain: 0.34,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: 320,
        endFreq: 460,
        startTime: t,
        duration: 0.075,
        gain: 0.22,
        lowpass: 1400,
      });
      break;
    }

    case 'specialReveal': {
      // Clear golden alert ping
      tone(ac, out, {
        type: 'sine',
        startFreq: 880,
        startTime: t,
        duration: 0.22,
        gain: 0.36,
        attack: 0.004,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: 1318.5,
        startTime: t + 0.045,
        duration: 0.26,
        gain: 0.28,
        attack: 0.004,
        lowpass: 3200,
      });
      break;
    }

    case 'spellCast': {
      // Arcane shimmer sweep
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 950,
        endFreq: 3100,
        q: 2.0,
        startTime: t,
        duration: 0.22,
        gain: 0.32,
        attack: 0.02,
      });
      tone(ac, out, {
        type: 'sine',
        startFreq: 523.25,
        endFreq: 783.99,
        startTime: t,
        duration: 0.2,
        gain: 0.26,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: 659.25,
        endFreq: 987.77,
        startTime: t + 0.04,
        duration: 0.22,
        gain: 0.18,
        lowpass: 2400,
      });
      break;
    }

    case 'relicEquip': {
      // Metallic armor/weapon lock clink
      [1180, 1760, 2420].forEach((freq, i) => {
        tone(ac, out, {
          type: 'triangle',
          startFreq: freq,
          endFreq: freq * 0.96,
          startTime: t + i * 0.028,
          duration: 0.16,
          gain: 0.28 - i * 0.05,
          attack: 0.002,
        });
      });
      noiseBurst(ac, out, {
        filterType: 'highpass',
        startFreq: 2600,
        q: 1.2,
        startTime: t,
        duration: 0.04,
        gain: 0.22,
      });
      break;
    }

    case 'fieldCast': {
      // Deep resonant terrain swell
      [146.83, 220, 293.66, 440].forEach((freq, i) => {
        tone(ac, out, {
          type: i < 2 ? 'sine' : 'triangle',
          startFreq: freq,
          startTime: t + i * 0.035,
          duration: 0.55,
          gain: 0.25,
          attack: 0.09,
          lowpass: 1800,
        });
      });
      noiseBurst(ac, out, {
        filterType: 'lowpass',
        startFreq: 420,
        endFreq: 1400,
        q: 1.0,
        startTime: t,
        duration: 0.42,
        gain: 0.22,
        attack: 0.08,
      });
      break;
    }

    case 'trapSnare': {
      // Dramatic low spring snap + dark chime
      tone(ac, out, {
        type: 'sawtooth',
        startFreq: 310,
        endFreq: 120,
        startTime: t,
        duration: 0.18,
        gain: 0.26,
        lowpass: 1100,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: 622.25,
        endFreq: 466.16,
        startTime: t + 0.03,
        duration: 0.22,
        gain: 0.26,
      });
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 1900,
        endFreq: 700,
        q: 2.0,
        startTime: t,
        duration: 0.1,
        gain: 0.34,
      });
      break;
    }

    case 'trapCounter': {
      // Sharp metallic parry clang!
      [980, 1480, 2110, 2940].forEach((freq, i) => {
        tone(ac, out, {
          type: 'triangle',
          startFreq: freq,
          endFreq: freq * 0.94,
          startTime: t,
          duration: 0.26 - i * 0.03,
          gain: 0.28 - i * 0.04,
          attack: 0.001,
        });
      });
      noiseBurst(ac, out, {
        filterType: 'highpass',
        startFreq: 3000,
        q: 1.0,
        startTime: t,
        duration: 0.075,
        gain: 0.36,
      });
      break;
    }

    case 'discard': {
      // Soft parchment rustle
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 1500,
        endFreq: 680,
        q: 1.1,
        startTime: t,
        duration: 0.11,
        gain: 0.32,
        attack: 0.01,
      });
      break;
    }

    case 'exile': {
      // Downward ethereal shimmer
      [880, 659.25, 493.88, 329.63].forEach((freq, i) => {
        tone(ac, out, {
          type: 'sine',
          startFreq: freq,
          endFreq: freq * 0.85,
          startTime: t + i * 0.045,
          duration: 0.22,
          gain: 0.2,
          attack: 0.015,
        });
      });
      break;
    }

    case 'attackSlash': {
      // Fast filtered-noise swipe, subtly tuned per Element
      const el = options.element;
      const cfg =
        el === 'Water'
          ? { f0: 2600, f1: 750, tone0: 540, tone1: 240, q: 1.6 }
          : el === 'Fire'
            ? { f0: 1900, f1: 420, tone0: 360, tone1: 110, q: 1.1 }
            : el === 'Wind'
              ? { f0: 3600, f1: 1200, tone0: 760, tone1: 380, q: 2.2 }
              : el === 'Earth'
                ? { f0: 1200, f1: 260, tone0: 220, tone1: 75, q: 1.0 }
                : { f0: 2400, f1: 600, tone0: 420, tone1: 160, q: 1.4 };

      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: cfg.f0,
        endFreq: cfg.f1,
        q: cfg.q,
        startTime: t,
        duration: 0.14,
        gain: 0.56,
        attack: 0.008,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: cfg.tone0,
        endFreq: cfg.tone1,
        startTime: t + 0.01,
        duration: 0.11,
        gain: 0.34,
        lowpass: 1800,
      });
      break;
    }

    case 'attackBlocked': {
      // Metallic shield deflect
      tone(ac, out, {
        type: 'triangle',
        startFreq: 680,
        endFreq: 420,
        startTime: t,
        duration: 0.16,
        gain: 0.38,
      });
      tone(ac, out, {
        type: 'sine',
        startFreq: 1380,
        endFreq: 1120,
        startTime: t,
        duration: 0.19,
        gain: 0.24,
      });
      noiseBurst(ac, out, {
        filterType: 'highpass',
        startFreq: 2400,
        q: 1.4,
        startTime: t,
        duration: 0.055,
        gain: 0.3,
      });
      break;
    }

    case 'damageHit': {
      // Punchy impact thump
      tone(ac, out, {
        type: 'sine',
        startFreq: 155,
        endFreq: 42,
        startTime: t,
        duration: 0.18,
        gain: 0.82,
        attack: 0.002,
      });
      noiseBurst(ac, out, {
        filterType: 'lowpass',
        startFreq: 950,
        endFreq: 220,
        q: 0.9,
        startTime: t,
        duration: 0.11,
        gain: 0.45,
      });
      break;
    }

    case 'breakImpact': {
      // Armor shatter + high-energy chime
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 3200,
        endFreq: 900,
        q: 1.3,
        startTime: t,
        duration: 0.16,
        gain: 0.46,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: 740,
        endFreq: 1108.7,
        startTime: t,
        duration: 0.16,
        gain: 0.3,
      });
      break;
    }

    case 'fortifyRing': {
      // Translucent cyan rune-shield ring
      tone(ac, out, {
        type: 'sine',
        startFreq: 587.33,
        startTime: t,
        duration: 0.24,
        gain: 0.28,
      });
      tone(ac, out, {
        type: 'sine',
        startFreq: 880,
        startTime: t + 0.03,
        duration: 0.28,
        gain: 0.22,
      });
      break;
    }

    case 'openFlankCrack': {
      // Crisp amber armor crack
      noiseBurst(ac, out, {
        filterType: 'bandpass',
        startFreq: 2200,
        endFreq: 680,
        q: 2.4,
        startTime: t,
        duration: 0.09,
        gain: 0.42,
      });
      tone(ac, out, {
        type: 'triangle',
        startFreq: 480,
        endFreq: 180,
        startTime: t,
        duration: 0.1,
        gain: 0.3,
      });
      break;
    }

    case 'destroyExplosion': {
      // Filtered low boom + crisp ember crackle
      tone(ac, out, {
        type: 'sine',
        startFreq: 135,
        endFreq: 32,
        startTime: t,
        duration: 0.3,
        gain: 0.85,
        attack: 0.003,
      });
      noiseBurst(ac, out, {
        filterType: 'lowpass',
        startFreq: 1600,
        endFreq: 180,
        q: 0.8,
        startTime: t,
        duration: 0.3,
        gain: 0.56,
        attack: 0.004,
      });
      noiseBurst(ac, out, {
        filterType: 'highpass',
        startFreq: 2400,
        q: 1.5,
        startTime: t + 0.04,
        duration: 0.18,
        gain: 0.26,
      });
      break;
    }

    case 'phaseShift': {
      // Soft temple bell
      tone(ac, out, {
        type: 'sine',
        startFreq: 659.25,
        startTime: t,
        duration: 0.26,
        gain: 0.24,
        attack: 0.005,
      });
      tone(ac, out, {
        type: 'sine',
        startFreq: 1318.5,
        startTime: t,
        duration: 0.18,
        gain: 0.1,
        attack: 0.005,
      });
      break;
    }

    case 'victory': {
      // Triumphant warm brass/chime major fanfare
      const fanfare = [
        { f: 523.25, d: 0.0, len: 0.22 },
        { f: 659.25, d: 0.11, len: 0.22 },
        { f: 783.99, d: 0.22, len: 0.24 },
        { f: 1046.5, d: 0.34, len: 0.52 },
      ];
      fanfare.forEach((n) => {
        tone(ac, out, {
          type: 'triangle',
          startFreq: n.f,
          startTime: t + n.d,
          duration: n.len,
          gain: 0.32,
          attack: 0.01,
          lowpass: 3200,
        });
        tone(ac, out, {
          type: 'sine',
          startFreq: n.f * 0.5,
          startTime: t + n.d,
          duration: n.len,
          gain: 0.18,
          attack: 0.015,
        });
      });
      break;
    }

    case 'defeat': {
      // Somber descending minor resolution
      const notes = [
        { f: 392.0, d: 0.0, len: 0.26 },
        { f: 349.23, d: 0.16, len: 0.26 },
        { f: 311.13, d: 0.32, len: 0.3 },
        { f: 261.63, d: 0.48, len: 0.55 },
      ];
      notes.forEach((n) => {
        tone(ac, out, {
          type: 'triangle',
          startFreq: n.f,
          startTime: t + n.d,
          duration: n.len,
          gain: 0.26,
          attack: 0.015,
          lowpass: 1400,
        });
      });
      break;
    }
  }
}

import { useEffect, useState } from 'react';
import { isMuted, subscribeMuted, toggleMuted } from '../audio/sfx';

export function MuteToggleButton() {
  const [muted, setMuted] = useState<boolean>(() => isMuted());

  useEffect(() => subscribeMuted(setMuted), []);

  return (
    <button
      type="button"
      data-sfx="custom"
      onClick={() => toggleMuted()}
      aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
      title={muted ? 'Sound Muted (Tap to Unmute)' : 'Sound On (Tap to Mute)'}
      className={`flex h-6 w-6 items-center justify-center rounded border transition active:scale-95 ${
        muted
          ? 'border-slate-700 bg-slate-900 text-slate-500 hover:border-slate-500 hover:text-slate-300'
          : 'border-amber-500/40 bg-slate-900 text-amber-300 hover:border-amber-400 hover:text-amber-100'
      }`}
    >
      {muted ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M11 5 6 9H2v6h4l5 4V5Z" />
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M11 5 6 9H2v6h4l5 4V5Z" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6" />
        </svg>
      )}
    </button>
  );
}

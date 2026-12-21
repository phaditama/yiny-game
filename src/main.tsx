import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { playSfx, unlockAudio } from './ui/audio/sfx';
import { BattleApp } from './ui/BattleApp';
import { PwaUpdateToast } from './ui/components/PwaUpdateToast';
import { UniverseProvider } from './ui/context/UniverseContext';

// Unlock/resume Web Audio on first user gesture (required by Android Chrome)
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudio, {
    capture: true,
    passive: true,
  });

  // Crisp tactile uiClick for all enabled buttons that don't handle their own custom SFX
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button');
      if (!btn || btn.disabled) return;
      if (btn.dataset.sfx === 'custom' || btn.dataset.sfx === 'none') return;
      playSfx('uiClick');
    },
    { capture: true },
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UniverseProvider>
      <BattleApp />
      <PwaUpdateToast />
    </UniverseProvider>
  </StrictMode>,
);

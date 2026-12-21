import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdateToast() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 left-3 z-50 flex w-fit max-w-[min(90vw,340px)] items-center gap-2 rounded-full border border-amber-400/75 bg-[#0b101d]/95 px-3 py-1.5 shadow-[0_8px_28px_rgba(0,0,0,0.85)] backdrop-blur-md"
      style={{
        marginBottom: 'env(safe-area-inset-bottom, 0px)',
        marginLeft: 'env(safe-area-inset-left, 0px)',
      }}
    >
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-amber-200 transition hover:text-white active:scale-95"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
        <span>Update available — Tap to reload</span>
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label="Dismiss update notification"
        className="rounded-full border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-slate-400 hover:text-white"
      >
        ✕
      </button>
    </div>
  );
}

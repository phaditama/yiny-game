import { useRef, useState } from 'react';
import {
  exportDeckToJson,
  importDeckFromJson,
  type CustomDeck,
} from '../../decks';

interface ImportExportModalProps {
  open: boolean;
  deck: CustomDeck;
  onClose: () => void;
  onImportDeck: (deck: CustomDeck) => void;
}

export function ImportExportModal({
  open,
  deck,
  onClose,
  onImportDeck,
}: ImportExportModalProps) {
  const [tab, setTab] = useState<'EXPORT' | 'IMPORT'>('EXPORT');
  const [importText, setImportText] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const exportedJson = exportDeckToJson(deck);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportedJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const safeName =
      deck.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'yiny-deck';
    const blob = new Blob([exportedJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSubmit = (raw: string) => {
    const res = importDeckFromJson(raw);
    if (!res.ok) {
      setImportError(res.error);
      return;
    }
    setImportError(null);
    setImportText('');
    onImportDeck(res.deck);
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setImportText(content);
      handleImportSubmit(content);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      data-import-export-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
    >
      <div className="hand-scroll max-h-[88dvh] w-full max-w-[min(92vw,600px)] overflow-y-auto rounded-2xl border border-amber-400/50 bg-slate-950 p-4 shadow-2xl [@media(max-height:480px)]:p-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-amber-200">
            Deck JSON Import / Export
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-bold text-slate-300"
          >
            ✕
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg border border-slate-800 bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('EXPORT');
              setImportError(null);
            }}
            className={`rounded-md py-1 text-xs font-extrabold transition ${
              tab === 'EXPORT'
                ? 'bg-amber-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('IMPORT');
              setImportError(null);
            }}
            className={`rounded-md py-1 text-xs font-extrabold transition ${
              tab === 'IMPORT'
                ? 'bg-cyan-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Import JSON
          </button>
        </div>

        {tab === 'EXPORT' ? (
          <div className="mt-3">
            <textarea
              readOnly
              value={exportedJson}
              rows={8}
              className="h-36 w-full rounded-lg border border-slate-800 bg-slate-900/90 p-2 font-mono text-[10px] text-slate-200 focus:outline-none [@media(max-height:480px)]:h-24"
            />
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="rounded-xl border border-amber-400/60 bg-amber-600/85 py-2 text-xs font-extrabold text-white hover:bg-amber-500"
              >
                {copied ? '✓ Copied!' : 'Copy JSON'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-bold text-slate-200 hover:border-slate-500"
              >
                Download .json
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <textarea
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportError(null);
              }}
              placeholder='Paste exported YINY deck JSON here ({"format": "yiny-deck", ...})'
              rows={7}
              className="h-32 w-full rounded-lg border border-slate-800 bg-slate-900/90 p-2 font-mono text-[10px] text-slate-100 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none [@media(max-height:480px)]:h-24"
            />
            {importError && (
              <p className="mt-1.5 rounded-md border border-rose-500/50 bg-rose-950/60 px-2.5 py-1.5 text-[11px] font-bold text-rose-200">
                ⚠ {importError}
              </p>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-bold text-slate-200 hover:border-slate-500"
              >
                Upload .json
              </button>
              <button
                type="button"
                disabled={importText.trim().length === 0}
                onClick={() => handleImportSubmit(importText)}
                className="rounded-xl bg-cyan-600 py-2 text-xs font-extrabold text-white hover:bg-cyan-500 disabled:opacity-40"
              >
                Import Deck
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { deleteUniverseArtOnDisk, uploadUniverseArtToDisk } from '../api';

interface ArtworkCropperProps {
  /** Target folder scope: active Universe ID or 'shared' */
  scopeId: string;
  cardName: string;
  currentImagePath?: string;
  artFiles: string[];
  onAssignImagePath: (imagePath: string | undefined) => void;
  onRefreshWorkspace: () => Promise<void>;
}

const TARGET_WIDTH = 512;
const TARGET_HEIGHT = 352; // Exact 16:11 card art window ratio
const WEBP_QUALITY = 0.82;

const IMAGE_EXT_RE = /\.(?:webp|png|jpe?g|jfif|gif|bmp|svg)$/i;

function toSlug(input: string): string {
  return (
    input
      .trim()
      .replace(IMAGE_EXT_RE, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'card-art'
  );
}

export function ArtworkCropper({
  scopeId,
  cardName,
  currentImagePath,
  artFiles,
  onAssignImagePath,
  onRefreshWorkspace,
}: ArtworkCropperProps) {
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [slug, setSlug] = useState<string>(() => toSlug(cardName));
  const [encodedDataUrl, setEncodedDataUrl] = useState<string | null>(null);
  const [encodedBytes, setEncodedBytes] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [galleryNonce, setGalleryNonce] = useState(0);

  const pathPrefix = `/universes/${scopeId}/art/`;

  useEffect(() => {
    setSlug(toSlug(cardName));
  }, [cardName]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !sourceImg) {
      setEncodedDataUrl(null);
      setEncodedBytes(0);
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);
    ctx.fillStyle = '#070a13';
    ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);

    const baseScale = Math.max(
      TARGET_WIDTH / sourceImg.naturalWidth,
      TARGET_HEIGHT / sourceImg.naturalHeight,
    );
    const scale = baseScale * zoom;
    const drawW = sourceImg.naturalWidth * scale;
    const drawH = sourceImg.naturalHeight * scale;
    const drawX = (TARGET_WIDTH - drawW) / 2 + offset.x;
    const drawY = (TARGET_HEIGHT - drawH) / 2 + offset.y;

    ctx.drawImage(sourceImg, drawX, drawY, drawW, drawH);

    const webp = canvas.toDataURL('image/webp', WEBP_QUALITY);
    setEncodedDataUrl(webp);
    const base64Len = webp.split(',')[1]?.length ?? 0;
    setEncodedBytes(Math.floor((base64Len * 3) / 4));
  }, [sourceImg, zoom, offset]);

  const loadFile = (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const isImageMime = file.type.startsWith('image/');
    const isImageExt = IMAGE_EXT_RE.test(file.name);
    if (!isImageMime && !isImageExt) {
      setErrorMsg('Please select an image file (PNG, JPG, JFIF, or WebP).');
      return;
    }
    if (!cardName.trim()) {
      setSlug(toSlug(file.name));
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setSourceImg(img);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      };
      img.onerror = () => setErrorMsg('Could not decode selected image.');
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveWebp = async () => {
    if (!encodedDataUrl) return;
    const cleanSlug = toSlug(slug);
    setSlug(cleanSlug);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanSlug)) {
      setErrorMsg('Slug must contain only lowercase letters, numbers, and hyphens.');
      return;
    }
    if (!encodedDataUrl.startsWith('data:image/webp;base64,')) {
      setErrorMsg('Browser could not encode WebP image.');
      return;
    }

    setUploading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await uploadUniverseArtToDisk(scopeId, {
        kind: 'card',
        slug: cleanSlug,
        dataUrl: encodedDataUrl,
      });
      onAssignImagePath(res.imagePath);
      setGalleryNonce(Date.now());
      setSourceImg(null);
      setStatusMsg(
        `Saved ${res.imagePath} (${(res.bytes / 1024).toFixed(1)} KB) — click Save Cards to persist imagePath to JSON.`,
      );
      await onRefreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteUnused = async (filename: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteUniverseArtOnDisk(scopeId, filename);
      setStatusMsg(`Deleted unused artwork ${filename}.`);
      await onRefreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete file.');
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/25 bg-[#090d18] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-amber-300">
            External WebP Artwork ({scopeId})
          </h4>
          <p className="text-[10px] text-slate-400">
            Resizes to {TARGET_WIDTH}×{TARGET_HEIGHT} WebP (~82%) in{' '}
            <code className="text-amber-200/80">public{pathPrefix}</code>. Zero Base64 in JSON.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowGallery((v) => !v)}
            className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-amber-400/60"
          >
            {showGallery ? 'Hide Existing Art' : `Existing Art (${artFiles.length})`}
          </button>
          {currentImagePath && (
            <button
              type="button"
              onClick={() => {
                onAssignImagePath(undefined);
                setStatusMsg('Reverted to procedural placeholder art.');
              }}
              className="rounded-md border border-rose-500/50 bg-rose-950/60 px-2 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-900/70"
            >
              Revert to Placeholder
            </button>
          )}
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-[11px]">
        <span className="shrink-0 text-slate-400">Assigned Path:</span>
        <code className="truncate font-mono text-amber-200">
          {currentImagePath || '(Procedural Placeholder)'}
        </code>
      </div>

      {!sourceImg && (
        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) loadFile(f);
          }}
          className="mt-2.5 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-amber-400/40 bg-slate-950/60 px-3 py-3.5 text-center transition hover:border-amber-300 hover:bg-amber-950/20"
        >
          <span className="text-xs font-bold text-amber-200">
            Drop PNG / JPG / JFIF / WebP here or click to browse
          </span>
          <span className="mt-0.5 text-[10px] text-slate-400">
            Crop, pan &amp; zoom directly into YINY&apos;s 16:11 card art window
          </span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,.jfif,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) loadFile(f);
              e.target.value = '';
            }}
          />
        </label>
      )}

      {sourceImg && (
        <div className="mt-2.5 space-y-2.5 rounded-lg border border-amber-400/40 bg-slate-950 p-2.5">
          <div className="flex items-center justify-between text-[10px] text-slate-300">
            <span>Drag image to pan • Adjust zoom slider</span>
            <span className="font-mono font-bold text-emerald-300">
              WebP Output: {(encodedBytes / 1024).toFixed(1)} KB
            </span>
          </div>

          <div
            className="relative mx-auto w-full max-w-[340px] cursor-grab overflow-hidden rounded-lg border-2 border-amber-400/70 active:cursor-grabbing"
            onPointerDown={(e) => {
              setDragging(true);
              dragStartRef.current = {
                x: e.clientX,
                y: e.clientY,
                ox: offset.x,
                oy: offset.y,
              };
            }}
            onPointerMove={(e) => {
              if (!dragging || !dragStartRef.current) return;
              const dx = (e.clientX - dragStartRef.current.x) * 1.5;
              const dy = (e.clientY - dragStartRef.current.y) * 1.5;
              setOffset({
                x: dragStartRef.current.ox + dx,
                y: dragStartRef.current.oy + dy,
              });
            }}
            onPointerUp={() => {
              setDragging(false);
              dragStartRef.current = null;
            }}
            onPointerLeave={() => {
              setDragging(false);
              dragStartRef.current = null;
            }}
          >
            <canvas
              ref={previewCanvasRef}
              width={TARGET_WIDTH}
              height={TARGET_HEIGHT}
              className="block aspect-[16/11] w-full select-none"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="flex flex-1 items-center gap-2 text-[11px] text-slate-300">
              <span>Zoom</span>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="flex-1 accent-amber-400"
              />
              <span className="w-10 text-right font-mono text-[10px]">{zoom.toFixed(2)}×</span>
            </label>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-300 hover:text-white"
            >
              Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-[200px] flex-1 items-center rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs">
              <span className="truncate font-mono text-[10px] text-slate-500">{pathPrefix}</span>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                className="min-w-0 flex-1 bg-transparent font-mono text-xs text-amber-100 focus:outline-none"
              />
              <span className="font-mono text-[10px] text-slate-500">.webp</span>
            </div>

            <button
              type="button"
              disabled={uploading}
              onClick={() => void handleSaveWebp()}
              className="rounded-md border border-emerald-400/70 bg-emerald-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              {uploading ? 'Saving…' : 'Save WebP'}
            </button>
            <button
              type="button"
              onClick={() => setSourceImg(null)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-300 hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showGallery && (
        <div className="mt-2.5 rounded-lg border border-slate-800 bg-slate-950/90 p-2.5">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Files in public{pathPrefix}
          </p>
          {artFiles.length === 0 ? (
            <p className="text-xs text-slate-500">No .webp files uploaded in this folder yet.</p>
          ) : (
            <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto pr-1">
              {artFiles.map((filename) => {
                const webPath = `${pathPrefix}${filename}`;
                const active = currentImagePath === webPath;
                return (
                  <div
                    key={filename}
                    className={`group relative overflow-hidden rounded-lg border bg-slate-900 ${
                      active ? 'border-amber-400 ring-1 ring-amber-400' : 'border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onAssignImagePath(webPath);
                        setStatusMsg(`Assigned ${webPath}`);
                      }}
                      className="block w-full text-left"
                    >
                      <img
                        src={`${webPath}${galleryNonce ? `?t=${galleryNonce}` : ''}`}
                        alt={filename}
                        className="aspect-[16/11] w-full object-cover"
                      />
                      <div className="truncate px-1.5 py-1 font-mono text-[9px] text-slate-200">
                        {filename}
                      </div>
                    </button>
                    <button
                      type="button"
                      title="Delete unused art file"
                      onClick={() => void handleDeleteUnused(filename)}
                      className="absolute right-1 top-1 rounded bg-slate-950/85 px-1.5 py-0.5 text-[9px] font-bold text-rose-300 opacity-0 transition hover:bg-rose-900 group-hover:opacity-100"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {statusMsg && (
        <p className="mt-2 rounded border border-emerald-500/40 bg-emerald-950/40 px-2 py-1 text-[11px] text-emerald-200">
          ✓ {statusMsg}
        </p>
      )}
      {errorMsg && (
        <p className="mt-2 rounded border border-rose-500/40 bg-rose-950/40 px-2 py-1 text-[11px] text-rose-200">
          ✕ {errorMsg}
        </p>
      )}
    </div>
  );
}

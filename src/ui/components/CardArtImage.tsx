import { useEffect, useState } from 'react';

interface CardArtImageProps {
  imagePath?: string;
  alt: string;
  className?: string;
  /** Optional overlay gradient scrim to preserve text legibility over artwork */
  scrimClassName?: string;
}

/**
 * Renders Option B external WebP artwork (`/card-art/<slug>.webp`) with `object-cover`.
 * Gracefully falls back (renders null) when `imagePath` is absent or fails to load,
 * allowing the procedural Element/Category frame art to remain visible.
 */
export function CardArtImage({
  imagePath,
  alt,
  className = 'absolute inset-0 h-full w-full object-cover',
  scrimClassName,
}: CardArtImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imagePath]);

  if (!imagePath || failed) return null;

  return (
    <>
      <img
        src={imagePath}
        alt={alt}
        decoding="async"
        onError={() => setFailed(true)}
        className={`pointer-events-none select-none ${className}`}
      />
      {scrimClassName && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ${scrimClassName}`}
        />
      )}
    </>
  );
}

export interface LocalPoint {
  x: number;
  y: number;
}

/**
 * Returns the effective CSS transform scale applied to `container`
 * (e.g., inside the locked 1280×720 stage scaled to 1.00×, 1.50×, 2.00×, etc.).
 */
export function getContainerScale(container: HTMLElement): number {
  const rect = container.getBoundingClientRect();
  const baseW = container.offsetWidth;
  if (baseW > 0 && rect.width > 0) {
    return rect.width / baseW;
  }
  const baseH = container.offsetHeight;
  if (baseH > 0 && rect.height > 0) {
    return rect.height / baseH;
  }
  return 1;
}

/**
 * Converts a target element's viewport DOMRect center into container-local logical pixels,
 * dividing out any ancestor `transform: scale()`.
 */
export function toLocalPoint(
  targetRect: DOMRect,
  containerEl: HTMLElement,
  containerRect?: DOMRect,
): LocalPoint {
  const cRect = containerRect ?? containerEl.getBoundingClientRect();
  const scale = getContainerScale(containerEl);
  return {
    x: (targetRect.left + targetRect.width / 2 - cRect.left) / scale,
    y: (targetRect.top + targetRect.height / 2 - cRect.top) / scale,
  };
}

/**
 * Converts a viewport-space width/height into container-local logical pixels.
 */
export function toLocalSize(
  width: number,
  height: number,
  scale: number,
): { width: number; height: number } {
  const safeScale = scale > 0 ? scale : 1;
  return {
    width: width / safeScale,
    height: height / safeScale,
  };
}

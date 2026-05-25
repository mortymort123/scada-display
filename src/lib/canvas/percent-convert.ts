export function percentToPixels(
  xPct: number,
  yPct: number,
  diagramWidth: number,
  diagramHeight: number,
): { x: number; y: number } {
  return { x: (xPct / 100) * diagramWidth, y: (yPct / 100) * diagramHeight };
}

export function pixelsToPercent(
  xPx: number,
  yPx: number,
  diagramWidth: number,
  diagramHeight: number,
): { x: number; y: number } {
  return { x: (xPx / diagramWidth) * 100, y: (yPx / diagramHeight) * 100 };
}

export function pctWidthToPixels(widthPct: number, diagramWidth: number): number {
  return (widthPct / 100) * diagramWidth;
}

export function pctHeightToPixels(heightPct: number, diagramHeight: number): number {
  return (heightPct / 100) * diagramHeight;
}

export function pixelWidthToPct(widthPx: number, diagramWidth: number): number {
  return (widthPx / diagramWidth) * 100;
}

export function pixelHeightToPct(heightPx: number, diagramHeight: number): number {
  return (heightPx / diagramHeight) * 100;
}

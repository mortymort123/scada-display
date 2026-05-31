import { describe, it, expect } from 'vitest';
import {
  percentToPixels,
  pixelsToPercent,
  pctWidthToPixels,
  pctHeightToPixels,
  pixelWidthToPct,
  pixelHeightToPct,
} from '@/lib/canvas/percent-convert';

describe('percentToPixels', () => {
  it('converts 50% to centre of 1200x900 canvas', () => {
    expect(percentToPixels(50, 50, 1200, 900)).toEqual({ x: 600, y: 450 });
  });

  it('converts 0% to origin', () => {
    expect(percentToPixels(0, 0, 1200, 900)).toEqual({ x: 0, y: 0 });
  });

  it('converts 100% to canvas dimensions', () => {
    expect(percentToPixels(100, 100, 1200, 900)).toEqual({ x: 1200, y: 900 });
  });
});

describe('pixelsToPercent', () => {
  it('round-trips through percentToPixels', () => {
    const px = percentToPixels(25, 75, 800, 600);
    const pct = pixelsToPercent(px.x, px.y, 800, 600);
    expect(pct.x).toBeCloseTo(25);
    expect(pct.y).toBeCloseTo(75);
  });
});

describe('width/height helpers', () => {
  it('pctWidthToPixels converts 10% of 800 to 80', () => {
    expect(pctWidthToPixels(10, 800)).toBe(80);
  });
  it('pctHeightToPixels converts 20% of 600 to 120', () => {
    expect(pctHeightToPixels(20, 600)).toBe(120);
  });
  it('pixelWidthToPct converts 80px of 800 to 10', () => {
    expect(pixelWidthToPct(80, 800)).toBe(10);
  });
  it('pixelHeightToPct converts 120px of 600 to 20', () => {
    expect(pixelHeightToPct(120, 600)).toBe(20);
  });
});

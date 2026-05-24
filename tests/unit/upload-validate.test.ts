import { describe, it, expect } from 'vitest';
import { detectFormat, checkSize, extractSvgDimensions } from '@/lib/upload-validate';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

describe('detectFormat', () => {
  it('detects PNG by magic bytes', () => {
    const buf = Buffer.concat([PNG_MAGIC, Buffer.from('rest of file')]);
    expect(detectFormat(buf)).toBe('png');
  });

  it('detects JPEG by magic bytes', () => {
    const buf = Buffer.concat([JPEG_MAGIC, Buffer.from('rest')]);
    expect(detectFormat(buf)).toBe('jpeg');
  });

  it('detects SVG by <svg tag in first 512 bytes', () => {
    const svgBuf = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(detectFormat(svgBuf)).toBe('svg');
  });

  it('detects SVG starting directly with <svg', () => {
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
    expect(detectFormat(svgBuf)).toBe('svg');
  });

  it('returns null for unknown format', () => {
    const buf = Buffer.from([0x00, 0x01, 0x02, 0x03]);
    expect(detectFormat(buf)).toBeNull();
  });
});

describe('checkSize', () => {
  it('allows files under 20MB', () => {
    expect(checkSize(1024)).toBe(true);
    expect(checkSize(20 * 1024 * 1024)).toBe(true);
  });

  it('rejects files over 20MB', () => {
    expect(checkSize(20 * 1024 * 1024 + 1)).toBe(false);
  });
});

describe('extractSvgDimensions', () => {
  it('extracts from width/height attributes', () => {
    const svg = '<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"></svg>';
    expect(extractSvgDimensions(svg)).toEqual({ width: 800, height: 600 });
  });

  it('falls back to viewBox when width/height missing', () => {
    const svg = '<svg viewBox="0 0 1200 900" xmlns="http://www.w3.org/2000/svg"></svg>';
    expect(extractSvgDimensions(svg)).toEqual({ width: 1200, height: 900 });
  });

  it('returns nulls when no dimension info present', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    expect(extractSvgDimensions(svg)).toEqual({ width: null, height: null });
  });
});

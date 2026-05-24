import { describe, it, expect } from 'vitest';
import { sanitizeSvg, isSanitizedEmpty } from '@/lib/svg-sanitize';

const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect x="0" y="0" width="100" height="100" fill="gray"/></svg>';

describe('sanitizeSvg', () => {
  it('passes through clean SVG unchanged (structurally)', () => {
    const result = sanitizeSvg(VALID_SVG);
    expect(result).toContain('<svg');
    expect(result).toContain('<rect');
  });

  it('strips <script> tags', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect/></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('<script');
    expect(result).not.toContain('alert');
  });

  it('strips on* event attributes', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)" onload="bad()"/></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('onclick');
    expect(result).not.toContain('onload');
  });

  it('strips <foreignObject> elements', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>html</div></foreignObject></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('foreignObject');
    expect(result).not.toContain('<div');
  });

  it('strips <style> blocks', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><style>body{color:red}</style></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('<style');
    expect(result).not.toContain('body{color');
  });

  it('strips external xlink:href references', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.com/img.png"/></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('https://evil.com');
  });
});

describe('isSanitizedEmpty', () => {
  it('returns false for valid SVG output', () => {
    expect(isSanitizedEmpty(VALID_SVG)).toBe(false);
  });

  it('returns true for empty string', () => {
    expect(isSanitizedEmpty('')).toBe(true);
  });

  it('returns true for string with no <svg tag', () => {
    expect(isSanitizedEmpty('<div>oops</div>')).toBe(true);
  });
});

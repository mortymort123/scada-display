import { describe, it, expect } from 'vitest';
import { generateSlug } from '@/lib/slug';

describe('generateSlug', () => {
  it('lowercases and replaces spaces with hyphens', () => {
    expect(generateSlug('Chiller Plant')).toBe('chiller-plant');
  });

  it('collapses multiple spaces/special chars into one hyphen', () => {
    expect(generateSlug('AHU  #1 (Main)')).toBe('ahu-1-main');
  });

  it('strips leading and trailing hyphens', () => {
    expect(generateSlug('  --  hello  --  ')).toBe('hello');
  });

  it('handles all-numeric names', () => {
    expect(generateSlug('42')).toBe('42');
  });

  it('handles already-valid slugs unchanged', () => {
    expect(generateSlug('floor-plan')).toBe('floor-plan');
  });
});

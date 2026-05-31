import { describe, it, expect } from 'vitest';
import { formatAge } from '@/lib/format-age';

describe('formatAge', () => {
  it('returns seconds for durations under 60 seconds', () => {
    expect(formatAge(30_000)).toBe('30s ago');
    expect(formatAge(1_000)).toBe('1s ago');
    expect(formatAge(59_999)).toBe('59s ago');
  });

  it('returns minutes for durations 1–59 minutes', () => {
    expect(formatAge(60_000)).toBe('1m ago');
    expect(formatAge(90_000)).toBe('1m ago');
    expect(formatAge(3_599_999)).toBe('59m ago');
  });

  it('returns hours for durations 60 minutes and over', () => {
    expect(formatAge(3_600_000)).toBe('1h ago');
    expect(formatAge(7_200_000)).toBe('2h ago');
    expect(formatAge(5_400_000)).toBe('1h ago');
  });
});

import { describe, it, expect } from 'vitest';
import { formatValue } from '@/lib/units';

describe('formatValue', () => {
  it('formats a numeric value with unit symbol', () => {
    expect(formatValue(24.3, { category: 'temperature', detail: 'celsius', decimals: 1 }, null)).toBe('24.3 °C');
  });

  it('respects decimals setting', () => {
    expect(formatValue(24.3, { category: 'temperature', detail: 'celsius', decimals: 2 }, null)).toBe('24.30 °C');
  });

  it('applies scale for percentDec', () => {
    expect(formatValue(0.75, { category: 'percentage', detail: 'percentDec', decimals: 1 }, null)).toBe('75.0 %');
  });

  it('returns ON for truthy boolean unit', () => {
    expect(formatValue(1, { category: 'misc', detail: 'bool' }, null)).toBe('ON');
  });

  it('returns OFF for falsy boolean unit', () => {
    expect(formatValue(0, { category: 'misc', detail: 'bool' }, null)).toBe('OFF');
  });

  it('trims trailing space when symbol is empty', () => {
    expect(formatValue(42, { category: 'misc', detail: 'none', decimals: 2 }, null)).toBe('42.00');
  });

  it('enum map takes precedence over unitConfig', () => {
    expect(
      formatValue(1, { category: 'misc', detail: 'bool' }, { '1': 'Running', '0': 'Stopped' })
    ).toBe('Running');
  });

  it('rounds value to nearest integer for enum map lookup', () => {
    expect(formatValue(1.4, null, { '1': 'Running' })).toBe('Running');
    expect(formatValue(1.6, null, { '2': 'Fault' })).toBe('Fault');
  });

  it('falls through to numeric when enum key is not found', () => {
    expect(formatValue(3, null, { '1': 'Running', '0': 'Stopped' })).toBe('3.0');
  });

  it('falls through to unitConfig formatting when enum key not found', () => {
    expect(
      formatValue(3, { category: 'temperature', detail: 'celsius', decimals: 1 }, { '1': 'Running', '0': 'Stopped' })
    ).toBe('3.0 °C');
  });

  it('falls back to toFixed(1) when unitConfig is null', () => {
    expect(formatValue(42.5, null, null)).toBe('42.5');
  });

  it('falls back to toFixed when category is unknown', () => {
    expect(formatValue(42, { category: 'unknown', detail: 'whatever' }, null)).toBe('42.0');
  });

  it('falls back to toFixed when detail is unknown', () => {
    expect(formatValue(42, { category: 'temperature', detail: 'unknown' }, null)).toBe('42.0');
  });

  it('applies prefix and suffix', () => {
    expect(
      formatValue(24.3, { category: 'temperature', detail: 'celsius', decimals: 1, prefix: '~', suffix: '!' }, null)
    ).toBe('~24.3 °C!');
  });

  it('defaults to 1 decimal when decimals is undefined', () => {
    expect(formatValue(24.3, { category: 'temperature', detail: 'celsius' }, null)).toBe('24.3 °C');
  });
});

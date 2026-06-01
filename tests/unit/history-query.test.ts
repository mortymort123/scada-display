import { describe, it, expect } from 'vitest';
import {
  validateIdentifier,
  buildHistoryQuery,
  WINDOW_BUCKET_SECONDS,
  type TimeWindow,
} from '@/lib/history-query';

describe('validateIdentifier', () => {
  it('accepts valid column names', () => {
    expect(() => validateIdentifier('sensor_id')).not.toThrow();
    expect(() => validateIdentifier('recorded_at')).not.toThrow();
    expect(() => validateIdentifier('value')).not.toThrow();
    expect(() => validateIdentifier('sensor_readings')).not.toThrow();
  });

  it('rejects SQL injection attempts', () => {
    expect(() => validateIdentifier('value; DROP TABLE')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('value--')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('"value"')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('1bad')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('')).toThrow('Invalid SQL identifier');
  });
});

describe('WINDOW_BUCKET_SECONDS', () => {
  it('has entries for all five windows', () => {
    const windows: TimeWindow[] = ['1h', '6h', '24h', '7d', '30d'];
    for (const w of windows) {
      expect(WINDOW_BUCKET_SECONDS[w]).toBeGreaterThan(0);
    }
  });

  it('produces <=500 buckets for each window', () => {
    const windowSeconds: Record<TimeWindow, number> = {
      '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800, '30d': 2592000,
    };
    for (const [w, totalSeconds] of Object.entries(windowSeconds) as [TimeWindow, number][]) {
      const buckets = totalSeconds / WINDOW_BUCKET_SECONDS[w];
      expect(buckets).toBeLessThanOrEqual(500);
    }
  });
});

describe('buildHistoryQuery', () => {
  const baseParams = {
    table: 'sensor_readings',
    valueColumn: 'value',
    timeColumn: 'recorded_at',
    filterColumn: 'sensor_id',
    filterValue: 'TEMP-AHU-01',
    window: '24h' as TimeWindow,
  };

  it('returns an object with text and values', () => {
    const result = buildHistoryQuery(baseParams);
    expect(result).toHaveProperty('text');
    expect(result).toHaveProperty('values');
    expect(Array.isArray(result.values)).toBe(true);
  });

  it('uses $1 for bucket_seconds and $2 for filterValue', () => {
    const result = buildHistoryQuery(baseParams);
    expect(result.values[0]).toBe(WINDOW_BUCKET_SECONDS['24h']); // bucket_seconds
    expect(result.values[1]).toBe('TEMP-AHU-01');                 // filterValue
  });

  it('interpolates table and column names into SQL', () => {
    const result = buildHistoryQuery(baseParams);
    expect(result.text).toContain('"sensor_readings"');
    expect(result.text).toContain('"value"');
    expect(result.text).toContain('"recorded_at"');
    expect(result.text).toContain('"sensor_id"');
  });

  it('includes the correct interval string for each window', () => {
    const cases: Array<[TimeWindow, string]> = [
      ['1h', '1 hour'], ['6h', '6 hours'], ['24h', '24 hours'],
      ['7d', '7 days'], ['30d', '30 days'],
    ];
    for (const [window, interval] of cases) {
      const { text } = buildHistoryQuery({ ...baseParams, window });
      expect(text).toContain(interval);
    }
  });

  it('throws on invalid table name', () => {
    expect(() =>
      buildHistoryQuery({ ...baseParams, table: 'bad; DROP TABLE' })
    ).toThrow('Invalid SQL identifier');
  });

  it('throws on invalid column name', () => {
    expect(() =>
      buildHistoryQuery({ ...baseParams, valueColumn: 'val--comment' })
    ).toThrow('Invalid SQL identifier');
  });

  it('returns a CTE with both history and agg sections', () => {
    const { text } = buildHistoryQuery(baseParams);
    expect(text).toContain('WITH history AS');
    expect(text).toContain('agg AS');
    expect(text).toContain('AVG(');
    expect(text).toContain('MIN(');
    expect(text).toContain('MAX(');
    expect(text).toContain('STDDEV(');
  });
});

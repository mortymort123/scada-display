import { describe, it, expect } from 'vitest';
import { validateRawQuery } from '@/lib/query-validation';

describe('validateRawQuery', () => {
  it('accepts a simple SELECT', () => {
    expect(validateRawQuery('SELECT value FROM sensor_readings WHERE sensor_id = \'X\' ORDER BY ts DESC LIMIT 1')).toEqual({ valid: true });
  });

  it('accepts a WITH (CTE) query', () => {
    expect(validateRawQuery('WITH latest AS (SELECT * FROM t) SELECT value FROM latest')).toEqual({ valid: true });
  });

  it('rejects UPDATE', () => {
    const r = validateRawQuery('UPDATE sensor_readings SET value = 1');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/UPDATE/i);
  });

  it('rejects DELETE', () => {
    expect(validateRawQuery('DELETE FROM sensor_readings').valid).toBe(false);
  });

  it('rejects DROP inside a SELECT', () => {
    expect(validateRawQuery('SELECT * FROM t; DROP TABLE t').valid).toBe(false);
  });

  it('rejects PG_SLEEP', () => {
    expect(validateRawQuery('SELECT pg_sleep(10)').valid).toBe(false);
  });

  it('rejects INSERT', () => {
    expect(validateRawQuery('INSERT INTO t VALUES (1)').valid).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(validateRawQuery('select value from t where id = \'x\'').valid).toBe(true);
    expect(validateRawQuery('select * from t; delete from t').valid).toBe(false);
  });

  it('rejects empty string', () => {
    expect(validateRawQuery('').valid).toBe(false);
  });

  it('rejects statement starting with INSERT even if SELECT appears later', () => {
    expect(validateRawQuery('INSERT INTO t SELECT * FROM t').valid).toBe(false);
  });
});

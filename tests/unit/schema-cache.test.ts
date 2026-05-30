import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: { getPool: vi.fn() },
}));

import { dataSourceManager } from '@/lib/data-source-manager';
import { getSchema, invalidateSchema } from '@/lib/schema-cache';

const ROWS = [
  { table_name: 'sensor_readings', column_name: 'id', data_type: 'uuid' },
  { table_name: 'sensor_readings', column_name: 'value', data_type: 'numeric' },
  { table_name: 'sensor_readings', column_name: 'recorded_at', data_type: 'timestamp with time zone' },
];

function makePool(rows = ROWS) {
  return {
    connect: vi.fn().mockResolvedValue({
      query: vi.fn().mockResolvedValue({ rows }),
      release: vi.fn(),
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  invalidateSchema('ds-1');
});

describe('getSchema', () => {
  it('queries information_schema.columns and returns structured result', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool() as any);

    const schema = await getSchema('ds-1');

    expect(schema.tables['sensor_readings']).toEqual([
      { name: 'id', type: 'uuid' },
      { name: 'value', type: 'numeric' },
      { name: 'recorded_at', type: 'timestamp with time zone' },
    ]);
  });

  it('returns cached result on second call without hitting the DB again', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool() as any);

    await getSchema('ds-1');
    await getSchema('ds-1');

    expect(dataSourceManager.getPool).toHaveBeenCalledTimes(1);
  });

  it('re-fetches after invalidateSchema', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool() as any);

    await getSchema('ds-1');
    invalidateSchema('ds-1');
    await getSchema('ds-1');

    expect(dataSourceManager.getPool).toHaveBeenCalledTimes(2);
  });

  it('returns empty tables object when no rows', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool([]) as any);
    const schema = await getSchema('ds-1');
    expect(schema.tables).toEqual({});
  });
});

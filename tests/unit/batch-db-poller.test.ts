import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: { getPool: vi.fn() },
}));

import { dataSourceManager } from '@/lib/data-source-manager';
import { BatchDbPoller, type TagBindingRow } from '@/lib/batch-db-poller';

const BUILDER_BINDING: TagBindingRow = {
  tagId: 'tag-1',
  dataSourceId: 'ds-1',
  queryMode: 'builder',
  queryBuilder: {
    table: 'sensor_readings',
    valueColumn: 'value',
    timeColumn: 'recorded_at',
    filterColumn: 'sensor_id',
    filterValue: 'TEMP-001',
  },
  queryText: null,
  transform: null,
};

const RAW_BINDING: TagBindingRow = {
  tagId: 'tag-raw',
  dataSourceId: 'ds-1',
  queryMode: 'raw',
  queryBuilder: null,
  queryText: "SELECT value FROM sensor_readings WHERE sensor_id = 'RAW-001' ORDER BY recorded_at DESC LIMIT 1",
  transform: null,
};

function makeClient(rows: unknown[]) {
  return {
    query: vi.fn()
      .mockResolvedValueOnce(undefined)  // BEGIN READ ONLY
      .mockResolvedValueOnce(undefined)  // SET LOCAL statement_timeout
      .mockResolvedValue({ rows }),
    release: vi.fn(),
  };
}

beforeEach(() => vi.clearAllMocks());

describe('BatchDbPoller (per-display)', () => {
  it('polls builder group and emits good update', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 42.5 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', value: 42.5, quality: 'good' }),
    );
  });

  it('emits error quality on builder group poll failure', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockRejectedValue(new Error('pool error'));

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', quality: 'error' }),
    );
  });

  it('two builder bindings on same (ds, table, columns) share one group and both emit', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([
        { filter_val: 'S1', value: 10 },
        { filter_val: 'S2', value: 20 },
      ])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([
      { ...BUILDER_BINDING, tagId: 'tag-a', queryBuilder: { ...BUILDER_BINDING.queryBuilder!, filterValue: 'S1' } },
      { ...BUILDER_BINDING, tagId: 'tag-b', queryBuilder: { ...BUILDER_BINDING.queryBuilder!, filterValue: 'S2' } },
    ], 5);

    expect(poller.activeGroupCount()).toBe(1);
    expect(dataSourceManager.getPool).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-a', value: 10 }));
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-b', value: 20 }));
  });

  it('polls raw binding and emits value from rows[0].value', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ value: 99 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([RAW_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-raw', value: 99, quality: 'good' }),
    );
  });

  it('emits error quality on raw binding poll failure', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockRejectedValue(new Error('db error'));

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([RAW_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-raw', quality: 'error' }),
    );
  });

  it('getBatchUpdate returns cached values', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 99 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);
    const batch = poller.getBatchUpdate(['tag-1']);

    expect(batch).toHaveLength(1);
    expect(batch[0].value).toBe(99);
  });

  it('stop() clears all groups and cache', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING, RAW_BINDING], 5);
    poller.stop();

    expect(poller.activeGroupCount()).toBe(0);
    expect(poller.activeRawCount()).toBe(0);
    expect(poller.getBatchUpdate(['tag-1', 'tag-raw'])).toHaveLength(0);
  });

  it('pollNow() triggers an immediate poll without requiring the timer', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 77 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 60); // long interval
    emit.mockClear(); // clear the initial poll emit
    await poller.pollNow();

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', value: 77, quality: 'good' }),
    );
  });

  it('handles mixed builder + raw bindings in same display', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool)
      .mockResolvedValueOnce({ // builder group pool
        connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 42 }])),
      } as any)
      .mockResolvedValueOnce({ // raw binding pool
        connect: vi.fn().mockResolvedValue(makeClient([{ value: 55 }])),
      } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING, RAW_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-1', value: 42 }));
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-raw', value: 55 }));
  });

  it('builder update timestamp matches sensor row.ts (Date)', async () => {
    const sensorDate = new Date('2025-06-01T10:00:00Z');
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([
        { filter_val: 'TEMP-001', value: 42.5, ts: sensorDate },
      ])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', timestamp: sensorDate.getTime() }),
    );
  });

  it('builder update timestamp matches sensor row.ts (number epoch)', async () => {
    const epoch = 1748779200000;
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([
        { filter_val: 'TEMP-001', value: 42.5, ts: epoch },
      ])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', timestamp: epoch }),
    );
  });

  it('raw binding timestamp is approximately Date.now()', async () => {
    const before = Date.now();
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ value: 99 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([RAW_BINDING], 5);
    const after = Date.now();

    const call = emit.mock.calls[0][0] as { timestamp: number };
    expect(call.timestamp).toBeGreaterThanOrEqual(before);
    expect(call.timestamp).toBeLessThanOrEqual(after);
  });

  it('builder timestamp falls back to Date.now() when row.ts is null', async () => {
    const before = Date.now();
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([
        { filter_val: 'TEMP-001', value: 42.5, ts: null },
      ])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);
    const after = Date.now();

    const call = emit.mock.calls[0][0] as { timestamp: number };
    expect(call.timestamp).toBeGreaterThanOrEqual(before);
    expect(call.timestamp).toBeLessThanOrEqual(after);
  });
});

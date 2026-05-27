import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: { getPool: vi.fn() },
}));

import { dataSourceManager } from '@/lib/data-source-manager';
import { BatchDbPoller } from '@/lib/batch-db-poller';

const BINDING = {
  tagId: 'tag-1',
  dataSourceId: 'ds-1',
  queryBuilder: {
    table: 'sensor_readings',
    valueColumn: 'value',
    timeColumn: 'recorded_at',
    filterColumn: 'sensor_id',
    filterValue: 'TEMP-001',
  },
  pollInterval: 5,
  transform: null,
};

beforeEach(() => vi.clearAllMocks());

describe('BatchDbPoller', () => {
  it('groups bindings by (dataSourceId, table, pollInterval)', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn()
        .mockResolvedValueOnce(undefined) // BEGIN READ ONLY
        .mockResolvedValueOnce(undefined) // SET LOCAL statement_timeout
        .mockResolvedValue({ rows: [{ filter_val: 'TEMP-001', value: 42.5 }] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);

    expect(dataSourceManager.getPool).toHaveBeenCalledWith('ds-1');
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', value: 42.5, quality: 'good' }),
    );
  });

  it('emits error quality on poll failure', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockRejectedValue(new Error('pool error'));

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', quality: 'error' }),
    );
  });

  it('getBatchUpdate returns cached values', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockResolvedValue({ rows: [{ filter_val: 'TEMP-001', value: 99 }] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);
    const batch = poller.getBatchUpdate(['tag-1']);

    expect(batch).toHaveLength(1);
    expect(batch[0].value).toBe(99);
  });

  it('stopForDisplay removes tags and cleans empty groups', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);
    poller.stopForDisplay('disp-1');

    expect(poller.activeGroupCount()).toBe(0);
  });

  it('two bindings on the same (ds, table, interval) share one group and both emit', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn()
        .mockResolvedValueOnce(undefined) // BEGIN READ ONLY
        .mockResolvedValueOnce(undefined) // SET LOCAL
        .mockResolvedValue({ rows: [
          { filter_val: 'S1', value: 10 },
          { filter_val: 'S2', value: 20 },
        ] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [
      { ...BINDING, tagId: 'tag-a', queryBuilder: { ...BINDING.queryBuilder, filterValue: 'S1' } },
      { ...BINDING, tagId: 'tag-b', queryBuilder: { ...BINDING.queryBuilder, filterValue: 'S2' } },
    ]);

    expect(poller.activeGroupCount()).toBe(1);
    expect(dataSourceManager.getPool).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-a', value: 10 }));
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-b', value: 20 }));
  });

  it('two bindings with different pollInterval produce two groups', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [
      { ...BINDING, tagId: 'tag-a', pollInterval: 5 },
      { ...BINDING, tagId: 'tag-b', pollInterval: 10 },
    ]);

    expect(poller.activeGroupCount()).toBe(2);
  });

  it('startForDisplay called again for same display cleans up stale tags', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);
    // Call again with a different binding — old tag should be gone
    await poller.startForDisplay('disp-1', [
      { ...BINDING, tagId: 'tag-new', queryBuilder: { ...BINDING.queryBuilder, filterValue: 'NEW' } },
    ]);

    // Only 1 group should exist
    expect(poller.activeGroupCount()).toBe(1);
    // tag-1 should not be in cache (it was cleaned up)
    const batch = poller.getBatchUpdate(['tag-1', 'tag-new']);
    const tagIds = batch.map((b) => b.tagId);
    expect(tagIds).not.toContain('tag-1');
  });
});

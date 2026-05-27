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
});

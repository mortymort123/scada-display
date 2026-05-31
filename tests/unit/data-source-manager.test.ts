import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock pg before importing the module under test
vi.mock('pg', () => {
  const mockClient = {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  };
  const MockPool = vi.fn().mockImplementation(() => ({
    connect: vi.fn().mockResolvedValue(mockClient),
    end: vi.fn().mockResolvedValue(undefined),
    _mockClient: mockClient,
  }));
  return { default: { Pool: MockPool } };
});

vi.mock('@/lib/db/client', () => ({ getDb: vi.fn() }));
vi.mock('@/lib/crypto', () => ({ decrypt: vi.fn().mockReturnValue('plaintext-pw') }));

import pg from 'pg';

const { Pool: MockPool } = pg as unknown as { Pool: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DataSourceManager', () => {
  it('createPool builds a Pool with decrypted credentials', async () => {
    const { getDb } = await import('@/lib/db/client');
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{
              id: 'ds-1',
              host: 'db.example.com',
              port: 5432,
              database: 'process_db',
              schema: 'public',
              username: 'reader',
              passwordEnc: 'encrypted',
              sslMode: 'require',
            }]),
          }),
        }),
      }),
    } as any);

    const { DataSourceManager } = await import('@/lib/data-source-manager');
    const mgr = new DataSourceManager();
    await mgr.getPool('ds-1');

    expect(MockPool).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'db.example.com',
        port: 5432,
        database: 'process_db',
        user: 'reader',
        password: 'plaintext-pw',
      }),
    );
  });

  it('returns the same pool on second call (cached)', async () => {
    const { getDb } = await import('@/lib/db/client');
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{
              id: 'ds-2', host: 'h', port: 5432, database: 'd',
              schema: 'public', username: 'u', passwordEnc: 'enc', sslMode: 'disable',
            }]),
          }),
        }),
      }),
    } as any);

    const { DataSourceManager } = await import('@/lib/data-source-manager');
    const mgr = new DataSourceManager();
    const p1 = await mgr.getPool('ds-2');
    const p2 = await mgr.getPool('ds-2');
    expect(p1).toBe(p2);
    expect(MockPool).toHaveBeenCalledTimes(1);
  });

  it('testConnection runs a read-only probe and ends the pool', async () => {
    const { getDb } = await import('@/lib/db/client');
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{
              id: 'ds-3', host: 'h', port: 5432, database: 'd',
              schema: 'public', username: 'u', passwordEnc: 'enc', sslMode: 'require',
            }]),
          }),
        }),
      }),
    } as any);

    const { DataSourceManager } = await import('@/lib/data-source-manager');
    const mgr = new DataSourceManager();
    await mgr.testConnection('ds-3');

    const instance = MockPool.mock.results[0].value;
    const client = instance._mockClient;
    expect(client.query).toHaveBeenCalledWith('BEGIN READ ONLY');
    expect(client.query).toHaveBeenCalledWith('SELECT 1');
    expect(instance.end).toHaveBeenCalled();
  });

  it('testWithConfig runs a read-only probe without DB lookup', async () => {
    const { DataSourceManager } = await import('@/lib/data-source-manager');
    const mgr = new DataSourceManager();
    await mgr.testWithConfig({
      host: 'db.example.com',
      port: 5432,
      database: 'process_db',
      username: 'reader',
      password: 'plaintext-pw',
      sslMode: 'require',
    });

    const instance = MockPool.mock.results[0].value;
    const client = instance._mockClient;
    expect(client.query).toHaveBeenCalledWith('BEGIN READ ONLY');
    expect(client.query).toHaveBeenCalledWith('SELECT 1');
    expect(instance.end).toHaveBeenCalled();

    const { getDb } = await import('@/lib/db/client');
    expect(vi.mocked(getDb)).not.toHaveBeenCalled();
  });
});

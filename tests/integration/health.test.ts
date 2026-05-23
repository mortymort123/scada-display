import { describe, it, expect, afterEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { GET } from '@/app/api/health/route';
import { closeDb } from '@/lib/db/client';

describe('GET /api/health', () => {
  afterEach(async () => {
    // Always restore a working pool pointing at the test container so other test
    // files don't inherit a poisoned DATABASE_URL.
    await closeDb();
    const ctx = await startTestDb();
    process.env.DATABASE_URL = ctx.container.getConnectionUri();
  });

  it('returns 200 with db ok when reachable', async () => {
    await startTestDb();
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.db).toBe('ok');
    expect(typeof body.uptimeSec).toBe('number');
  });

  it('returns 503 with db error when pool fails', async () => {
    process.env.DATABASE_URL = 'postgres://x:y@127.0.0.1:1/none';
    await closeDb(); // drop the cached good pool so getDb() rebuilds with the bad URL
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe('error');
    expect(body.db).toBe('error');
  });
});

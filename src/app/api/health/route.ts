import { sql } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logger';

export async function GET(): Promise<Response> {
  const start = Date.now();
  try {
    await getDb().execute(sql`SELECT 1`);
    return Response.json({
      status: 'ok',
      db: 'ok',
      latencyMs: Date.now() - start,
      uptimeSec: Math.floor(process.uptime()),
    });
  } catch (e) {
    logger.error({ err: (e as Error).message }, 'health check failed');
    return Response.json(
      { status: 'error', db: 'error', error: 'db_unreachable' },
      { status: 503 },
    );
  }
}

import { afterAll, beforeAll, afterEach } from 'vitest';
import { startTestDb, stopTestDb, truncateAll } from './helpers/db';

// These MUST be set before any production module loads — `lib/logger.ts` calls
// `env()` at module-load time which validates them.
process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET ?? 'a'.repeat(48);
process.env.NEXTAUTH_URL = process.env.NEXTAUTH_URL ?? 'http://localhost:3000';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'error';

let pool: Awaited<ReturnType<typeof startTestDb>>['pool'];

beforeAll(async () => {
  const ctx = await startTestDb();
  pool = ctx.pool;
  // startTestDb() sets process.env.DATABASE_URL so production getDb() works.
});

afterEach(async () => {
  if (pool) await truncateAll(pool);
});

afterAll(async () => {
  await stopTestDb();
});

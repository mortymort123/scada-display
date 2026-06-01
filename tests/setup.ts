import { afterAll, beforeAll, afterEach } from 'vitest';
import { startTestDb, stopTestDb, truncateAll } from './helpers/db';

// These MUST be set before any production module loads — `lib/logger.ts` calls
// `env()` at module-load time which validates them.
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test';
process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET ?? 'a'.repeat(48);
process.env.NEXTAUTH_URL = process.env.NEXTAUTH_URL ?? 'http://localhost:3000';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'error';
process.env.DATA_SOURCE_SECRET =
  process.env.DATA_SOURCE_SECRET ??
  Buffer.from('a'.repeat(32)).toString('base64');

beforeAll(async () => {
  const { pool } = await startTestDb();
  // Ensure each fork starts with empty tables regardless of previous runs.
  await truncateAll(pool);
});

afterEach(async () => {
  // Re-fetch the pool each time: a local test may have called stopTestDb(),
  // which ends the pool and nulls it out. startTestDb() recreates it.
  try {
    const { pool } = await startTestDb();
    await truncateAll(pool);
  } catch {
    // pool was stopped locally; next beforeEach/beforeAll will restart it
  }
});

afterAll(async () => {
  await stopTestDb();
});

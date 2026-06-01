import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test';

// Runs once in the main process before any test forks start.
// This prevents the concurrent-migration race where multiple forks
// try to CREATE TYPE simultaneously (no IF NOT EXISTS for PG enums).
export async function setup() {
  const pool = new Pool({ connectionString: TEST_DB_URL });
  try {
    await pool.query('CREATE SCHEMA IF NOT EXISTS scada_app');
    const db = drizzle(pool);
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const migrationsFolder = path.resolve(__dirname, '../drizzle');
    await migrate(db, { migrationsFolder });
  } catch (err) {
    // If DB is not available (e.g., running pure unit tests), log but don't fail.
    // This allows running isolated unit tests without a full DB setup.
    const error = err as { code?: string };
    if (error.code === 'ECONNREFUSED') {
      console.warn('Database not available for global setup; continuing for unit-only tests.');
    } else {
      throw err;
    }
  } finally {
    try {
      await pool.end();
    } catch {
      // pool may already be ended
    }
  }
}

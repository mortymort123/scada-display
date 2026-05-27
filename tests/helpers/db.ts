import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '@/lib/db/schema';

const { Pool } = pg;

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test';

type PoolInstance = InstanceType<typeof Pool>;

let pool: PoolInstance | null = null;
let db: NodePgDatabase<typeof schema> | null = null;

export async function startTestDb() {
  if (pool) return { pool: pool!, db: db! };

  process.env.DATABASE_URL = TEST_DB_URL;

  pool = new Pool({ connectionString: TEST_DB_URL });
  db = drizzle(pool, { schema });

  return { pool, db };
}

export async function stopTestDb() {
  try {
    const mod = await import('@/lib/db/client');
    await mod.closeDb();
  } catch {
    // module not present
  }
  if (pool) await pool.end();
  pool = null;
  db = null;
  delete process.env.DATABASE_URL;
}

export async function truncateAll(p: PoolInstance) {
  await p.query(`
    TRUNCATE TABLE scada_app.tag_bindings,
                   scada_app.tags,
                   scada_app.data_sources,
                   scada_app.display_connectors,
                   scada_app.display_elements,
                   scada_app.display_uploads,
                   scada_app.display_layers,
                   scada_app.displays,
                   scada_app.audit_log,
                   scada_app.sessions,
                   scada_app.users
    RESTART IDENTITY CASCADE
  `);
}

import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import path from 'node:path';
import fs from 'node:fs';
import * as schema from '@/lib/db/schema';

let container: StartedPostgreSqlContainer | null = null;
let pool: Pool | null = null;
let db: NodePgDatabase<typeof schema> | null = null;

export async function startTestDb() {
  if (container) return { container, pool: pool!, db: db! };
  container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('scada_test')
    .withUsername('test_user')
    .withPassword('test_pass')
    .start();

  const uri = container.getConnectionUri();
  // Expose the container URL to production code via env, so getDb() in route
  // handlers connects to the same Postgres.
  process.env.DATABASE_URL = uri;

  pool = new Pool({ connectionString: uri });
  // Pre-create the scada_app schema and pgcrypto (init.sql equivalent)
  await pool.query(`CREATE SCHEMA IF NOT EXISTS scada_app`);
  await pool.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
  await pool.query(`SET search_path TO scada_app, public`);

  db = drizzle(pool, { schema });
  const migrationsFolder = path.resolve(__dirname, '../../drizzle');
  // Migrations folder ships in Plan Task 4. Skip silently until then so this
  // helper is usable from the moment it lands.
  if (fs.existsSync(path.join(migrationsFolder, 'meta', '_journal.json'))) {
    await migrate(db, { migrationsFolder });
  }
  return { container, pool, db };
}

export async function stopTestDb() {
  // Reset the production cached pool so other test files don't reuse a closed handle.
  // The client module ships in Plan Task 5; tolerate its absence until then.
  try {
    const mod = await import('@/lib/db/client');
    await mod.closeDb();
  } catch {
    // Module not present yet — fine.
  }
  if (pool) await pool.end();
  if (container) await container.stop();
  pool = null;
  container = null;
  db = null;
  delete process.env.DATABASE_URL;
}

export async function truncateAll(pool: Pool) {
  await pool.query(`
    TRUNCATE TABLE scada_app.audit_log,
                   scada_app.sessions,
                   scada_app.users
    RESTART IDENTITY CASCADE
  `);
}

import { describe, it, expect } from 'vitest';
import { startTestDb } from '../helpers/db';

describe('initial migration', () => {
  it('creates users, sessions, audit_log tables in scada_app', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ table_name: string }>(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'scada_app'
      ORDER BY table_name
    `);
    const names = rows.map((r) => r.table_name);
    expect(names).toEqual([
      'audit_log',
      'data_sources',
      'display_connectors',
      'display_elements',
      'display_layers',
      'display_uploads',
      'displays',
      'sessions',
      'tag_bindings',
      'tags',
      'users',
    ]);
  });

  it('creates user_role enum', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ enumlabel: string }>(`
      SELECT enumlabel FROM pg_enum e
      JOIN pg_type t ON e.enumtypid = t.oid
      JOIN pg_namespace n ON t.typnamespace = n.oid
      WHERE n.nspname = 'scada_app' AND t.typname = 'user_role'
      ORDER BY enumsortorder
    `);
    expect(rows.map((r) => r.enumlabel)).toEqual(['admin', 'designer', 'viewer']);
  });
});

import { describe, it, expect } from 'vitest';
import { startTestDb } from '../helpers/db';

describe('Phase 4 schema changes', () => {
  it('tag_bindings has unit_config and enum_map columns', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'scada_app' AND table_name = 'tag_bindings'
      ORDER BY column_name
    `);
    const cols = rows.map((r) => r.column_name);
    expect(cols).toContain('unit_config');
    expect(cols).toContain('enum_map');
  });

  it('tags does not have unit or decimal_places columns', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'scada_app' AND table_name = 'tags'
      ORDER BY column_name
    `);
    const cols = rows.map((r) => r.column_name);
    expect(cols).not.toContain('unit');
    expect(cols).not.toContain('decimal_places');
  });
});

describe('Phase 6 schema changes', () => {
  it('tag_bindings has max_age_minutes column', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'scada_app' AND table_name = 'tag_bindings'
      ORDER BY column_name
    `);
    expect(rows.map((r) => r.column_name)).toContain('max_age_minutes');
  });
});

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

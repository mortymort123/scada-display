import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { startTestDb, stopTestDb } from '../helpers/db';
import { bootstrapDefaultAdmin } from '@/lib/db/bootstrap';
import { verifyPassword } from '@/lib/password';

const ORIG = { ...process.env };

describe('bootstrapDefaultAdmin', () => {
  beforeEach(async () => {
    await startTestDb();
    process.env = { ...ORIG };
  });
  afterEach(async () => {
    process.env = { ...ORIG };
    await stopTestDb();
  });

  it('throws when ADMIN_PASSWORD is unset and users table is empty', async () => {
    const { db } = await startTestDb();
    delete process.env.ADMIN_PASSWORD;
    await expect(bootstrapDefaultAdmin(db)).rejects.toThrow(/ADMIN_PASSWORD/);
  });

  it('throws when ADMIN_PASSWORD is too short', async () => {
    const { db } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'short';
    await expect(bootstrapDefaultAdmin(db)).rejects.toThrow(/12/);
  });

  it('creates the default admin with bcrypt-hashed password', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await bootstrapDefaultAdmin(db);
    const { rows } = await pool.query<{
      username: string;
      role: string;
      password_hash: string;
    }>(`SELECT username, role, password_hash FROM scada_app.users`);
    expect(rows).toHaveLength(1);
    expect(rows[0].username).toBe('admin');
    expect(rows[0].role).toBe('admin');
    expect(await verifyPassword('longenoughpassword', rows[0].password_hash)).toBe(true);
  });

  it('is idempotent: second run does not create another admin', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await bootstrapDefaultAdmin(db);
    await bootstrapDefaultAdmin(db);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM scada_app.users`);
    expect(rows[0].n).toBe(1);
  });

  it('does not require ADMIN_PASSWORD on a re-boot when users already exist', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await bootstrapDefaultAdmin(db);
    delete process.env.ADMIN_PASSWORD;
    await expect(bootstrapDefaultAdmin(db)).resolves.not.toThrow();
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM scada_app.users`);
    expect(rows[0].n).toBe(1);
  });

  it('race-safe: two concurrent runs produce exactly one admin', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await Promise.all([bootstrapDefaultAdmin(db), bootstrapDefaultAdmin(db)]);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM scada_app.users`);
    expect(rows[0].n).toBe(1);
  });
});

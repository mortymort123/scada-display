import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { startTestDb, stopTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

// Prevent next-auth from importing next/server (not available outside Next.js runtime)
vi.mock('next-auth', () => ({
  default: vi.fn(() => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() })),
}));
vi.mock('next-auth/providers/credentials', () => ({ default: vi.fn() }));

import { authorizeCredentials } from '@/lib/auth';

const ORIG = { ...process.env };

async function seedUser(opts: {
  username: string;
  password: string;
  role: 'admin' | 'designer' | 'viewer';
  active?: boolean;
}) {
  const { pool } = await startTestDb();
  const hash = await hashPassword(opts.password);
  await pool.query(
    `INSERT INTO scada_app.users (username, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, $5)`,
    [opts.username, `${opts.username}@x`, hash, opts.role, opts.active ?? true],
  );
}

describe('authorizeCredentials', () => {
  beforeEach(async () => {
    await startTestDb();
    process.env = { ...ORIG };
  });
  afterEach(async () => {
    process.env = { ...ORIG };
    await stopTestDb();
  });

  it('returns user on correct credentials and writes login.success audit', async () => {
    await seedUser({ username: 'alice', password: 'pw1234567', role: 'designer' });
    const result = await authorizeCredentials(
      { username: 'alice', password: 'pw1234567' },
      '1.2.3.4',
    );
    expect(result).not.toBeNull();
    expect(result!.role).toBe('designer');

    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT action FROM scada_app.audit_log WHERE action = 'login.success'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('returns null on wrong password and writes login.failure', async () => {
    await seedUser({ username: 'alice', password: 'pw1234567', role: 'viewer' });
    const result = await authorizeCredentials({ username: 'alice', password: 'wrong' }, '1.2.3.4');
    expect(result).toBeNull();
    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT action, details FROM scada_app.audit_log WHERE action = 'login.failure'`,
    );
    expect(rows[0].details).toEqual({ username: 'alice' });
  });

  it('returns null for unknown username and writes login.failure', async () => {
    const result = await authorizeCredentials({ username: 'ghost', password: 'x' }, null);
    expect(result).toBeNull();
    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM scada_app.audit_log WHERE action = 'login.failure'`,
    );
    expect(rows[0].n).toBe(1);
  });

  it('refuses inactive users', async () => {
    await seedUser({
      username: 'bob',
      password: 'pw1234567',
      role: 'viewer',
      active: false,
    });
    const result = await authorizeCredentials({ username: 'bob', password: 'pw1234567' }, null);
    expect(result).toBeNull();
  });

  it('updates last_login on success', async () => {
    await seedUser({ username: 'alice', password: 'pw1234567', role: 'admin' });
    await authorizeCredentials({ username: 'alice', password: 'pw1234567' }, null);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT last_login FROM scada_app.users WHERE username='alice'`,
    );
    expect(rows[0].last_login).not.toBeNull();
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { logAudit } from '@/lib/audit';

describe('logAudit', () => {
  beforeEach(async () => {
    await startTestDb();
  });

  it('inserts a row with all fields', async () => {
    const { db, pool } = await startTestDb();
    // Seed a user so the FK is satisfied
    const userId = (
      await pool.query<{ id: string }>(
        `INSERT INTO scada_app.users (username, email, password_hash, role)
       VALUES ('u', 'u@x', 'h', 'admin') RETURNING id`,
      )
    ).rows[0].id;

    await logAudit({
      db,
      userId,
      action: 'user.create',
      resourceType: 'user',
      resourceId: userId,
      details: { username: 'u', role: 'admin' },
      ipAddress: '127.0.0.1',
    });

    const { rows } = await pool.query(
      `SELECT user_id, action, resource_type, resource_id, details, host(ip_address) AS ip
       FROM scada_app.audit_log WHERE action = 'user.create'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('user.create');
    expect(rows[0].resource_type).toBe('user');
    expect(rows[0].details).toEqual({ username: 'u', role: 'admin' });
    expect(rows[0].ip).toBe('127.0.0.1');
  });

  it('accepts null userId (for login.failure)', async () => {
    const { db, pool } = await startTestDb();
    await logAudit({
      db,
      userId: null,
      action: 'login.failure',
      resourceType: 'user',
      resourceId: null,
      details: { username: 'ghost' },
      ipAddress: null,
    });
    const { rows } = await pool.query(`SELECT user_id, action FROM scada_app.audit_log`);
    expect(rows[0].user_id).toBeNull();
    expect(rows[0].action).toBe('login.failure');
  });
});

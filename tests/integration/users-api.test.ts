import { describe, it, expect, beforeEach, vi } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'admin' } }),
}));

import { auth } from '@/lib/auth';
import { GET, POST } from '@/app/api/users/route';
import { PATCH } from '@/app/api/users/[id]/route';
import { wouldRemoveLastAdmin } from '@/lib/admin-guards';

async function seedAdmin() {
  const { pool } = await startTestDb();
  const hash = await hashPassword('adminpassword');
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ('admin','a@x',$1,'admin') RETURNING id`,
    [hash],
  );
  // Make audit FKs valid by pointing the mocked session at the real admin id.
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    user: { id: rows[0].id, role: 'admin' },
  });
  return rows[0].id;
}

function adminReq(body?: unknown) {
  return new Request('http://localhost/api/users', {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('GET /api/users', () => {
  beforeEach(async () => {
    await startTestDb();
  });

  it('returns the user list sorted by createdAt desc and excludes password hash', async () => {
    await seedAdmin();
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].username).toBe('admin');
    expect(body[0]).not.toHaveProperty('passwordHash');
  });
});

describe('POST /api/users', () => {
  beforeEach(async () => {
    await startTestDb();
  });

  it('creates a user and writes audit', async () => {
    await seedAdmin();
    const res = await POST(
      adminReq({ username: 'alice', email: 'alice@example.com', password: 'pw1234567', role: 'designer' }),
    );
    expect(res.status).toBe(201);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT username, role FROM scada_app.users WHERE username='alice'`,
    );
    expect(rows[0].role).toBe('designer');
    const { rows: audit } = await pool.query(
      `SELECT details FROM scada_app.audit_log WHERE action='user.create'`,
    );
    expect(audit[0].details.username).toBe('alice');
    expect(audit[0].details.role).toBe('designer');
  });

  it('rejects short passwords with 400', async () => {
    await seedAdmin();
    const res = await POST(
      adminReq({ username: 'b', email: 'b@x', password: 'x', role: 'viewer' }),
    );
    expect(res.status).toBe(400);
  });

  it('rejects invalid username with 400', async () => {
    await seedAdmin();
    const res = await POST(
      adminReq({ username: 'AB', email: 'b@x', password: 'pw1234567', role: 'viewer' }),
    );
    expect(res.status).toBe(400);
  });

  it('rejects invalid role with 400', async () => {
    await seedAdmin();
    const res = await POST(
      adminReq({ username: 'b', email: 'b@x', password: 'pw1234567', role: 'root' }),
    );
    expect(res.status).toBe(400);
  });

  it('returns 409 on duplicate username', async () => {
    await seedAdmin();
    const body = { username: 'alice', email: 'alice@example.com', password: 'pw1234567', role: 'viewer' };
    await POST(adminReq(body));
    const res = await POST(adminReq({ ...body, email: 'alice2@example.com' }));
    expect(res.status).toBe(409);
  });
});

function patchReq(id: string, body: unknown) {
  return new Request(`http://localhost/api/users/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function seedExtraAdmin(username: string) {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw1234567');
  return (
    await pool.query<{ id: string }>(
      `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin') RETURNING id`,
      [username, `${username}@x`, hash],
    )
  ).rows[0].id;
}

async function seedDesigner(username = 'alice') {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw1234567');
  return (
    await pool.query<{ id: string }>(
      `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, 'designer') RETURNING id`,
      [username, `${username}@x`, hash],
    )
  ).rows[0].id;
}

describe('PATCH /api/users/:id', () => {
  beforeEach(async () => {
    await startTestDb();
  });

  it('changes role and writes audit', async () => {
    const adminId = await seedAdmin();
    const targetId = await seedDesigner();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(patchReq(targetId, { role: 'admin' }), {
      params: Promise.resolve({ id: targetId }),
    });
    expect(res.status).toBe(200);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(`SELECT role FROM scada_app.users WHERE id=$1`, [targetId]);
    expect(rows[0].role).toBe('admin');
    const { rows: a } = await pool.query(
      `SELECT details FROM scada_app.audit_log WHERE action='user.role_change'`,
    );
    expect(a[0].details).toEqual({ before: 'designer', after: 'admin' });
  });

  it('deactivates a user and writes audit', async () => {
    const adminId = await seedAdmin();
    const targetId = await seedDesigner();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(patchReq(targetId, { isActive: false }), {
      params: Promise.resolve({ id: targetId }),
    });
    expect(res.status).toBe(200);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(`SELECT is_active FROM scada_app.users WHERE id=$1`, [
      targetId,
    ]);
    expect(rows[0].is_active).toBe(false);
  });

  it('rejects self-deactivation with 400', async () => {
    const adminId = await seedAdmin();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(patchReq(adminId, { isActive: false }), {
      params: Promise.resolve({ id: adminId }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects self role change with 400', async () => {
    const adminId = await seedAdmin();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(patchReq(adminId, { role: 'designer' }), {
      params: Promise.resolve({ id: adminId }),
    });
    expect(res.status).toBe(400);
  });

  it('returns 409 when demoting the only other active admin', async () => {
    // Caller is admin A (we mark A inactive in the DB), target is admin B.
    // Removing B leaves zero active admins → 409.
    const callerId = await seedAdmin();
    const targetId = await seedExtraAdmin('admin2');
    const { pool } = await startTestDb();
    await pool.query(`UPDATE scada_app.users SET is_active = false WHERE id = $1`, [callerId]);
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: callerId, role: 'admin' },
    });
    const res = await PATCH(patchReq(targetId, { role: 'designer' }), {
      params: Promise.resolve({ id: targetId }),
    });
    expect(res.status).toBe(409);
  });

  it('returns 409 when deactivating the only active admin', async () => {
    const callerId = await seedAdmin();
    const targetId = await seedExtraAdmin('admin2');
    const { pool } = await startTestDb();
    await pool.query(`UPDATE scada_app.users SET is_active = false WHERE id = $1`, [callerId]);
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: callerId, role: 'admin' },
    });
    const res = await PATCH(patchReq(targetId, { isActive: false }), {
      params: Promise.resolve({ id: targetId }),
    });
    expect(res.status).toBe(409);
  });

  it('returns 404 for unknown target id', async () => {
    const callerId = await seedAdmin();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: callerId, role: 'admin' },
    });
    const fake = '00000000-0000-0000-0000-000000000000';
    const res = await PATCH(patchReq(fake, { role: 'designer' }), {
      params: Promise.resolve({ id: fake }),
    });
    expect(res.status).toBe(404);
  });
});

describe('wouldRemoveLastAdmin (pure helper)', () => {
  beforeEach(async () => {
    await startTestDb();
  });

  it('returns true when target is the only active admin and change demotes them', async () => {
    const { db } = await startTestDb();
    const onlyAdmin = await seedAdmin();
    expect(await wouldRemoveLastAdmin(db, onlyAdmin, { role: 'designer' })).toBe(true);
    expect(await wouldRemoveLastAdmin(db, onlyAdmin, { isActive: false })).toBe(true);
  });

  it('returns false when another active admin exists', async () => {
    const { db } = await startTestDb();
    const a = await seedAdmin();
    await seedExtraAdmin('admin2');
    expect(await wouldRemoveLastAdmin(db, a, { role: 'designer' })).toBe(false);
  });

  it('returns false when target is not an active admin', async () => {
    const { db } = await startTestDb();
    const designerId = await seedDesigner('not_admin');
    expect(await wouldRemoveLastAdmin(db, designerId, { role: 'viewer' })).toBe(false);
  });

  it('returns false when the change keeps the target an active admin', async () => {
    const { db } = await startTestDb();
    const a = await seedAdmin();
    expect(await wouldRemoveLastAdmin(db, a, { role: 'admin' })).toBe(false);
    expect(await wouldRemoveLastAdmin(db, a, { isActive: true })).toBe(false);
  });
});

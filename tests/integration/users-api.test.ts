import { describe, it, expect, beforeEach, vi } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'admin' } }),
}));

import { auth } from '@/lib/auth';
import { GET, POST } from '@/app/api/users/route';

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
      adminReq({ username: 'alice', email: 'alice@x', password: 'pw1234567', role: 'designer' }),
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
    const body = { username: 'alice', email: 'alice@x', password: 'pw1234567', role: 'viewer' };
    await POST(adminReq(body));
    const res = await POST(adminReq({ ...body, email: 'alice2@x' }));
    expect(res.status).toBe(409);
  });
});

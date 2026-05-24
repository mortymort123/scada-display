import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'designer' } }),
}));

import { auth } from '@/lib/auth';
import { GET, POST } from '@/app/api/displays/route';

async function seedUser(role: string = 'designer') {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw12345678');
  const username = `user_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [u] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [username, `${username}@x.com`, hash, role],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: u.id, role } } as any);
  return u.id;
}

function postReq(body: unknown) {
  return new Request('http://localhost/api/displays', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GET /api/displays', () => {
  beforeEach(() => startTestDb());

  it('returns empty array when no displays exist', async () => {
    await seedUser('viewer');
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('returns displays with baseLayerId null when no layer exists', async () => {
    const userId = await seedUser();
    const { pool } = await startTestDb();
    await pool.query(
      `INSERT INTO scada_app.displays (name, slug, created_by, updated_by)
       VALUES ('Plant', 'plant', $1, $1)`,
      [userId],
    );
    const res = await GET();
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].name).toBe('Plant');
    expect(body[0].baseLayerId).toBeNull();
  });

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });
});

describe('POST /api/displays', () => {
  beforeEach(() => startTestDb());

  it('creates a display with auto-generated slug', async () => {
    await seedUser();
    const res = await POST(postReq({ name: 'Chiller Plant' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.slug).toBe('chiller-plant');
    expect(body.name).toBe('Chiller Plant');
    expect(body.status).toBe('draft');
  });

  it('accepts a custom slug override', async () => {
    await seedUser();
    const res = await POST(postReq({ name: 'Test', slug: 'my-custom-slug' }));
    expect(res.status).toBe(201);
    expect((await res.json()).slug).toBe('my-custom-slug');
  });

  it('returns 409 when slug already taken', async () => {
    await seedUser();
    await POST(postReq({ name: 'Duplicate', slug: 'dup' }));
    const res = await POST(postReq({ name: 'Other', slug: 'dup' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('slug_taken');
  });

  it('returns 403 for viewer role', async () => {
    await seedUser('viewer');
    const res = await POST(postReq({ name: 'Forbidden' }));
    expect(res.status).toBe(403);
  });

  it('returns 400 for missing name', async () => {
    await seedUser();
    const res = await POST(postReq({ description: 'oops' }));
    expect(res.status).toBe(400);
  });
});

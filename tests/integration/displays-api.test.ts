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
    vi.mocked(auth).mockResolvedValueOnce(null as any);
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

  it('POST sets diagram_width=1920 and diagram_height=1080 by default', async () => {
    await seedUser('designer');
    const res = await POST(
      new Request('http://localhost/api/displays', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Canvas Size Default Test' }),
      }) as any,
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.diagramWidth).toBe(1920);
    expect(body.diagramHeight).toBe(1080);
  });
});

import { GET as getById, PUT, DELETE } from '@/app/api/displays/[id]/route';

async function seedDisplay(userId: string, name = 'Test Display', slug = 'test-display') {
  const { pool } = await startTestDb();
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by)
     VALUES ($1, $2, $3, $3) RETURNING id`,
    [name, slug, userId],
  );
  return d.id;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('GET /api/displays/[id]', () => {
  beforeEach(() => startTestDb());

  it('returns display by slug with empty layers array', async () => {
    const userId = await seedUser();
    await seedDisplay(userId, 'Pump Room', 'pump-room');
    const res = await getById(new Request('http://localhost') as any, ctx('pump-room'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.slug).toBe('pump-room');
    expect(body.layers).toEqual([]);
  });

  it('returns display by UUID', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId, 'Boiler', 'boiler');
    const res = await getById(new Request('http://localhost') as any, ctx(displayId));
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(displayId);
  });

  it('returns 404 for unknown slug', async () => {
    await seedUser();
    const res = await getById(new Request('http://localhost') as any, ctx('no-such-slug'));
    expect(res.status).toBe(404);
  });
});

describe('PUT /api/displays/[id]', () => {
  beforeEach(() => startTestDb());

  it('updates display name and slug', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    const req = new Request('http://localhost', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed', slug: 'renamed' }),
    });
    const res = await PUT(req as any, ctx(displayId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Renamed');
    expect(body.slug).toBe('renamed');
  });

  it('returns 403 for viewer', async () => {
    await seedUser('viewer');
    const req = new Request('http://localhost', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'X' }),
    });
    const res = await PUT(req as any, ctx('any-id'));
    expect(res.status).toBe(403);
  });

  it('PUT updates canvasWidth and canvasHeight', async () => {
    const userId = await seedUser('designer');
    const displayId = await seedDisplay(userId);
    const res = await PUT(
      new Request(`http://localhost/api/displays/${displayId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ canvasWidth: 2560, canvasHeight: 1440 }),
      }) as any,
      ctx(displayId),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.diagramWidth).toBe(2560);
    expect(body.diagramHeight).toBe(1440);
  });

  it('PUT rejects canvasWidth below 100', async () => {
    const userId = await seedUser('designer');
    const displayId = await seedDisplay(userId);
    const res = await PUT(
      new Request(`http://localhost/api/displays/${displayId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ canvasWidth: 50 }),
      }) as any,
      ctx(displayId),
    );
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/displays/[id]', () => {
  beforeEach(() => startTestDb());

  it('deletes display and returns 204', async () => {
    const userId = await seedUser('admin');
    const displayId = await seedDisplay(userId);
    const res = await DELETE(new Request('http://localhost') as any, ctx(displayId));
    expect(res.status).toBe(204);
    const { pool } = await startTestDb();
    const { rows } = await pool.query('SELECT id FROM scada_app.displays WHERE id=$1', [displayId]);
    expect(rows).toHaveLength(0);
  });

  it('returns 403 for designer (admin-only endpoint)', async () => {
    await seedUser('designer');
    const res = await DELETE(new Request('http://localhost') as any, ctx('any-id'));
    expect(res.status).toBe(403);
  });

  it('returns 404 for unknown id', async () => {
    await seedUser('admin');
    const res = await DELETE(
      new Request('http://localhost') as any,
      ctx('00000000-0000-0000-0000-000000000000'),
    );
    expect(res.status).toBe(404);
  });
});

import { POST as postLayer } from '@/app/api/displays/[id]/layers/route';
import { access as fsAccess } from 'fs/promises';

// Mock fs so layer creation can check file existence without hitting disk
// Note: Vitest 2.1.5 only propagates mocks to named imports, not default namespace
// imports (import fs from 'fs/promises'). Using named import `access as fsAccess`
// instead so vi.mocked() works correctly.
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return { ...actual, access: vi.fn().mockResolvedValue(undefined) };
});

describe('POST /api/displays/[id]/layers', () => {
  beforeEach(async () => {
    await startTestDb();
    vi.clearAllMocks();
    vi.mocked(fsAccess).mockResolvedValue(undefined); // file exists by default
  });

  it('creates a base layer and updates displays.diagram_url', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    const fileId = '11111111-1111-1111-1111-111111111111';
    const req = new Request('http://localhost', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileId, format: 'svg', width: 800, height: 600 }),
    });
    const res = await postLayer(req as any, ctx(displayId));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.isBase).toBe(true);
    expect(body.diagramFormat).toBe('svg');

    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      'SELECT diagram_width, diagram_height FROM scada_app.displays WHERE id=$1',
      [displayId],
    );
    expect(rows[0].diagram_width).toBe(800);
    expect(rows[0].diagram_height).toBe(600);
  });

  it('returns 404 when upload file does not exist on disk', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    vi.mocked(fsAccess).mockRejectedValueOnce(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    const req = new Request('http://localhost', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', format: 'svg' }),
    });
    const res = await postLayer(req as any, ctx(displayId));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('upload_not_found');
  });

  it('returns 403 for viewer', async () => {
    await seedUser('viewer');
    const req = new Request('http://localhost', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', format: 'svg' }),
    });
    const res = await postLayer(req as any, ctx('any-id'));
    expect(res.status).toBe(403);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'admin' } }),
}));
vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: {
    testConnection: vi.fn().mockResolvedValue(undefined),
    testWithConfig: vi.fn().mockResolvedValue(undefined),
    destroyPool: vi.fn(),
  },
}));

import { auth } from '@/lib/auth';
import { GET, POST } from '@/app/api/admin/data-sources/route';
import {
  GET as GET_ONE,
  PUT,
  DELETE as DELETE_ONE,
} from '@/app/api/admin/data-sources/[id]/route';
import { POST as TEST_CONN } from '@/app/api/admin/data-sources/[id]/test/route';
import { POST as TEST_ANON } from '@/app/api/admin/data-sources/test/route';

async function seedAdmin() {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw12345678');
  const u = `admin_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [admin] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin') RETURNING id`,
    [u, `${u}@x.com`, hash],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: admin.id, role: 'admin' } } as any);
  return admin.id;
}

const VALID_BODY = {
  name: 'Plant DB',
  host: 'db.example.com',
  port: 5432,
  database: 'process',
  schema: 'public',
  username: 'reader',
  password: 's3cr3t',
  sslMode: 'require',
};

function req(method: string, body?: unknown, url = 'http://localhost') {
  return new Request(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('GET /api/admin/data-sources', () => {
  beforeEach(() => startTestDb());

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('returns 403 for designer', async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: 'x', role: 'designer' } } as any);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('returns empty array when none exist', async () => {
    await seedAdmin();
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('never returns password_enc in response', async () => {
    await seedAdmin();
    await POST(req('POST', VALID_BODY));
    const res = await GET();
    const body = await res.json();
    expect(body[0]).not.toHaveProperty('passwordEnc');
    expect(body[0]).not.toHaveProperty('password_enc');
  });
});

describe('POST /api/admin/data-sources', () => {
  beforeEach(() => startTestDb());

  it('creates a data source and returns it without password', async () => {
    await seedAdmin();
    const res = await POST(req('POST', VALID_BODY));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.name).toBe('Plant DB');
    expect(body.host).toBe('db.example.com');
    expect(body).not.toHaveProperty('passwordEnc');
  });

  it('returns 400 for missing required fields', async () => {
    await seedAdmin();
    const res = await POST(req('POST', { name: 'No host' }));
    expect(res.status).toBe(400);
  });
});

describe('PUT /api/admin/data-sources/:id', () => {
  beforeEach(() => startTestDb());

  it('updates name without changing password when password omitted', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await PUT(req('PUT', { name: 'Updated Name' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Updated Name');
  });

  it('never returns passwordEnc in PUT response', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await PUT(req('PUT', { name: 'Renamed' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).not.toHaveProperty('passwordEnc');
    expect(body).not.toHaveProperty('password_enc');
  });
});

describe('DELETE /api/admin/data-sources/:id', () => {
  beforeEach(() => startTestDb());

  it('deletes the data source', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await DELETE_ONE(req('DELETE'), ctx);
    expect(res.status).toBe(204);
  });

  it('returns 404 for unknown id', async () => {
    await seedAdmin();
    const ctx = { params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000000' }) };
    const res = await DELETE_ONE(req('DELETE'), ctx);
    expect(res.status).toBe(404);
  });

  it('returns 400 when data source has tag bindings', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    // Seed a tag binding directly via SQL
    const { pool } = await startTestDb();
    // First we need a display and tag
    const { rows: [adminRow] } = await pool.query<{ id: string }>(
      `SELECT id FROM scada_app.users WHERE role = 'admin' LIMIT 1`,
    );
    const { rows: [display] } = await pool.query<{ id: string }>(
      `INSERT INTO scada_app.displays (name, slug, created_by, updated_by, diagram_width, diagram_height)
       VALUES ('Test', 'test-dsapi-${Math.random().toString(36).slice(2,6)}', $1, $1, 1920, 1080) RETURNING id`,
      [adminRow.id],
    );
    const { rows: [tag] } = await pool.query<{ id: string }>(
      `INSERT INTO scada_app.tags (display_id, label, x, y) VALUES ($1, 'T', 10, 10) RETURNING id`,
      [display.id],
    );
    await pool.query(
      `INSERT INTO scada_app.tag_bindings (tag_id, data_source_id, query_builder, query_mode)
       VALUES ($1, $2, '{"table":"t","valueColumn":"v","timeColumn":"ts","filterColumn":"f","filterValue":"x"}'::jsonb, 'builder')`,
      [tag.id, created.id],
    );
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await DELETE_ONE(req('DELETE'), ctx);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('has_tag_bindings');
  });
});

describe('POST /api/admin/data-sources/:id/test', () => {
  beforeEach(() => startTestDb());

  it('returns ok:true when connection succeeds', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await TEST_CONN(req('POST'), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('returns ok:false with HTTP 200 when connection fails', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const { dataSourceManager: dsm } = await import('@/lib/data-source-manager');
    vi.mocked(dsm.testConnection).mockRejectedValueOnce(new Error('connection refused'));
    const res = await TEST_CONN(req('POST'), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toBe('connection refused');
  });
});

describe('POST /api/admin/data-sources/test', () => {
  beforeEach(() => startTestDb());

  it('returns ok:true when testWithConfig succeeds', async () => {
    await seedAdmin();
    const body = { host: 'h', port: 5432, database: 'd', username: 'u', password: 'pw', sslMode: 'require' };
    const res = await TEST_ANON(req('POST', body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('returns ok:false with HTTP 200 when testWithConfig throws', async () => {
    await seedAdmin();
    const { dataSourceManager: dsm } = await import('@/lib/data-source-manager');
    vi.mocked(dsm.testWithConfig).mockRejectedValueOnce(new Error('connect timeout'));
    const body = { host: 'bad', port: 5432, database: 'd', username: 'u', password: 'pw', sslMode: 'require' };
    const res = await TEST_ANON(req('POST', body));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error).toBe('connect timeout');
  });

  it('returns 403 for designer', async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: 'x', role: 'designer' } } as any);
    const body = { host: 'h', port: 5432, database: 'd', username: 'u', password: 'pw', sslMode: 'require' };
    const res = await TEST_ANON(req('POST', body));
    expect(res.status).toBe(403);
  });

  it('returns 400 when password is missing', async () => {
    await seedAdmin();
    const res = await TEST_ANON(req('POST', { host: 'h', port: 5432, database: 'd', username: 'u', sslMode: 'require' }));
    expect(res.status).toBe(400);
  });
});

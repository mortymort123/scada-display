import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'placeholder', role: 'designer' } }),
}));

vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return {
    ...actual,
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn().mockResolvedValue(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect/></svg>'),
    ),
    unlink: vi.fn().mockResolvedValue(undefined),
  };
});

import { auth } from '@/lib/auth';
import { POST as uploadsPost } from '@/app/api/displays/[id]/uploads/route';
import { GET as uploadGet, DELETE as uploadDelete } from '@/app/api/displays/[id]/uploads/[uploadId]/route';

const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect/></svg>';

async function seedDesigner() {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw12345678');
  const username = `u_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [u] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, 'designer') RETURNING id`,
    [username, `${username}@x.com`, hash],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: u.id, role: 'designer' } } as any);
  return u.id;
}

async function seedDisplay(userId: string) {
  const { pool } = await startTestDb();
  const slug = `d-${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by, diagram_width, diagram_height)
     VALUES ('Test', $1, $2, $2, 1920, 1080) RETURNING id`,
    [slug, userId],
  );
  return d.id;
}

function ctx(id: string) { return { params: Promise.resolve({ id }) }; }
function ctxUpload(id: string, uploadId: string) { return { params: Promise.resolve({ id, uploadId }) }; }

function makeSvgReq(displayId: string, svg = VALID_SVG) {
  const form = new FormData();
  form.append('file', new File([svg], 'test.svg', { type: 'image/svg+xml' }));
  return new Request(`http://localhost/api/displays/${displayId}/uploads`, { method: 'POST', body: form });
}

describe('POST /api/displays/:id/uploads', () => {
  beforeEach(() => startTestDb());

  it('creates upload record and returns uploadId + dimensions', async () => {
    const userId = await seedDesigner();
    const displayId = await seedDisplay(userId);
    const res = await uploadsPost(makeSvgReq(displayId) as any, ctx(displayId));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toHaveProperty('uploadId');
    expect(body.format).toBe('svg');
    expect(body.width).toBe(800);
    expect(body.height).toBe(600);
  });

  it('returns 403 for viewer role', async () => {
    const { pool } = await startTestDb();
    const hash = await hashPassword('pw12345678');
    const { rows: [u] } = await pool.query<{ id: string }>(
      `INSERT INTO scada_app.users (username, email, password_hash, role)
       VALUES ('viewer1', 'v1@x.com', $1, 'viewer') RETURNING id`,
      [hash],
    );
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: u.id, role: 'viewer' } } as any);
    const res = await uploadsPost(makeSvgReq('any') as any, ctx('any'));
    expect(res.status).toBe(403);
  });

  it('returns 400 for unsupported format', async () => {
    const userId = await seedDesigner();
    const displayId = await seedDisplay(userId);
    const form = new FormData();
    form.append('file', new File([Buffer.from([0x00, 0x01, 0x02])], 'bad.bin', { type: 'application/octet-stream' }));
    const req = new Request(`http://localhost/api/displays/${displayId}/uploads`, { method: 'POST', body: form });
    const res = await uploadsPost(req as any, ctx(displayId));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('unsupported_format');
  });

  it('returns 401 for unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await uploadsPost(makeSvgReq('any') as any, ctx('any'));
    expect(res.status).toBe(401);
  });
});

describe('GET /api/displays/:id/uploads/:uploadId', () => {
  beforeEach(() => startTestDb());

  it('returns 404 for unknown uploadId', async () => {
    await seedDesigner();
    const res = await uploadGet(
      new Request('http://localhost') as any,
      ctxUpload('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001'),
    );
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/displays/:id/uploads/:uploadId', () => {
  beforeEach(() => startTestDb());

  it('returns 404 for unknown uploadId', async () => {
    await seedDesigner();
    const res = await uploadDelete(
      new Request('http://localhost') as any,
      ctxUpload('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001'),
    );
    expect(res.status).toBe(404);
  });

  it('returns 403 for viewer', async () => {
    const { pool } = await startTestDb();
    const hash = await hashPassword('pw12345678');
    const { rows: [u] } = await pool.query<{ id: string }>(
      `INSERT INTO scada_app.users (username, email, password_hash, role)
       VALUES ('viewer2', 'v2@x.com', $1, 'viewer') RETURNING id`,
      [hash],
    );
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: u.id, role: 'viewer' } } as any);
    const res = await uploadDelete(new Request('http://localhost') as any, ctxUpload('any', 'any'));
    expect(res.status).toBe(403);
  });
});

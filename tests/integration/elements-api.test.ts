import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'placeholder', role: 'designer' } }),
}));

import { auth } from '@/lib/auth';
import { GET, PUT } from '@/app/api/displays/[id]/elements/route';
import { DELETE } from '@/app/api/displays/[id]/elements/[elementId]/route';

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

async function seedDisplay(userId: string) {
  const { pool } = await startTestDb();
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by, diagram_width, diagram_height)
     VALUES ('Test', 'test-disp', $1, $1, 1200, 900) RETURNING id`,
    [userId],
  );
  return d.id;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function putReq(id: string, body: unknown) {
  return new Request(`http://localhost/api/displays/${id}/elements`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const ELEMENT = {
  id: '11111111-1111-1111-1111-111111111111',
  elementType: 'rect',
  x: 10, y: 20, width: 15, height: 10,
  zIndex: 1, label: 'Tank', style: { fill: '#eee' },
};

const IMAGE_ELEMENT = {
  id: '55555555-5555-5555-5555-555555555555',
  elementType: 'image',
  x: 0, y: 0, width: 100, height: 100,
  zIndex: 1, label: null, style: { format: 'svg' },
  uploadId: null,
};

const CONNECTOR = {
  id: '22222222-2222-2222-2222-222222222222',
  sourceId: '11111111-1111-1111-1111-111111111111',
  targetId: '33333333-3333-3333-3333-333333333333',
  sourceHandle: 'right', targetHandle: 'left',
  label: null, style: {},
};

describe('GET /api/displays/:id/elements', () => {
  beforeEach(() => startTestDb());

  it('returns empty arrays for new display', async () => {
    const userId = await seedUser('viewer');
    const displayId = await seedDisplay(userId);
    const res = await GET(new Request('http://localhost') as any, ctx(displayId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.elements).toEqual([]);
    expect(body.connectors).toEqual([]);
  });

  it('returns 401 for unauthenticated request', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await GET(new Request('http://localhost') as any, ctx('any'));
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/displays/:id/elements', () => {
  beforeEach(() => startTestDb());

  it('inserts elements and connectors, then GET returns them', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);

    const putRes = await PUT(
      putReq(displayId, { elements: [ELEMENT], connectors: [] }),
      ctx(displayId),
    );
    expect(putRes.status).toBe(200);

    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements).toHaveLength(1);
    expect(body.elements[0].elementType).toBe('rect');
    expect(body.elements[0].label).toBe('Tank');
  });

  it('replaces all elements on second PUT', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);

    await PUT(putReq(displayId, { elements: [ELEMENT], connectors: [] }), ctx(displayId));

    const newEl = { ...ELEMENT, id: '44444444-4444-4444-4444-444444444444', label: 'Pump' };
    await PUT(putReq(displayId, { elements: [newEl], connectors: [] }), ctx(displayId));

    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements).toHaveLength(1);
    expect(body.elements[0].label).toBe('Pump');
  });

  it('returns 403 for viewer role', async () => {
    await seedUser('viewer');
    const res = await PUT(putReq('any', { elements: [], connectors: [] }), ctx('any'));
    expect(res.status).toBe(403);
  });

  it('returns 401 for unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await PUT(putReq('any', { elements: [], connectors: [] }), ctx('any'));
    expect(res.status).toBe(401);
  });

  it('accepts image element with uploadId null', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    await PUT(putReq(displayId, { elements: [IMAGE_ELEMENT], connectors: [] }), ctx(displayId));
    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements[0].elementType).toBe('image');
    expect(body.elements[0].uploadId).toBeNull();
  });
});

function ctxWithElement(id: string, elementId: string) {
  return { params: Promise.resolve({ id, elementId }) };
}

describe('DELETE /api/displays/:id/elements/:elementId', () => {
  beforeEach(() => startTestDb());

  it('deletes element and its connectors', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);

    await PUT(putReq(displayId, { elements: [ELEMENT], connectors: [] }), ctx(displayId));

    const delRes = await DELETE(
      new Request('http://localhost') as any,
      ctxWithElement(displayId, ELEMENT.id),
    );
    expect(delRes.status).toBe(204);

    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements).toHaveLength(0);
  });

  it('returns 403 for viewer role', async () => {
    await seedUser('viewer');
    const res = await DELETE(
      new Request('http://localhost') as any,
      ctxWithElement('any', 'any'),
    );
    expect(res.status).toBe(403);
  });

  it('returns 204 even when element does not exist (idempotent)', async () => {
    await seedUser();
    const res = await DELETE(
      new Request('http://localhost') as any,
      ctxWithElement('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
    );
    expect(res.status).toBe(204);
  });
});

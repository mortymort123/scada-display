import { describe, it, expect, vi, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'designer' } }),
}));
vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: {
    getPool: vi.fn().mockResolvedValue({
      connect: vi.fn().mockResolvedValue({
        query: vi.fn()
          .mockResolvedValueOnce(undefined)  // BEGIN READ ONLY
          .mockResolvedValueOnce(undefined)  // SET LOCAL statement_timeout
          .mockResolvedValue({ rows: [{ value: 72.4, ts: new Date('2026-01-01') }] }),
        release: vi.fn(),
      }),
    }),
  },
}));

import { auth } from '@/lib/auth';
import { GET as GET_DISPLAY } from '@/app/api/displays/[id]/route';
import { GET, POST } from '@/app/api/displays/[id]/tags/route';
import { PUT as PUT_TAGS } from '@/app/api/displays/[id]/tags/route';
import { PUT, DELETE } from '@/app/api/tags/[id]/route';
import { PUT as PUT_BINDING } from '@/app/api/tags/[id]/binding/route';
import { POST as TEST_BINDING } from '@/app/api/tags/[id]/test/route';
import { POST as TEST_BINDING_ANON } from '@/app/api/tags/test/route';

async function seedDesigner(role = 'designer') {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw');
  const u = `user_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [user] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [u, `${u}@x.com`, hash, role],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: user.id, role } } as any);
  return user.id;
}

async function seedDisplay(userId: string) {
  const { pool } = await startTestDb();
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by, diagram_width, diagram_height)
     VALUES ('Test', 'test-display-${Math.random().toString(36).slice(2,6)}', $1, $1, 1920, 1080) RETURNING id`,
    [userId],
  );
  return d.id;
}

async function seedDataSource() {
  const { pool } = await startTestDb();
  const { rows: [ds] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.data_sources (name, host, port, database, schema, username, password_enc, ssl_mode)
     VALUES ('DS', 'h', 5432, 'd', 'public', 'u', 'enc.enc.enc', 'require') RETURNING id`,
  );
  return ds.id;
}

async function seedTagWithBinding(displayId: string, dsId: string, maxAgeMinutes: number | null) {
  const { pool } = await startTestDb();
  const { rows: [tag] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.tags (display_id, label, x, y)
     VALUES ($1, 'Temp', 10, 10) RETURNING id`,
    [displayId],
  );
  await pool.query(
    `INSERT INTO scada_app.tag_bindings
       (tag_id, data_source_id, query_mode, query_builder, max_age_minutes)
     VALUES ($1, $2, 'builder',
       '{"table":"t","valueColumn":"v","timeColumn":"ts","filterColumn":"f","filterValue":"x"}'::jsonb,
       $3)`,
    [tag.id, dsId, maxAgeMinutes],
  );
  return tag.id;
}

const TAG_BODY = { label: 'Zone Temp', x: 25.0, y: 30.0 };

function req(method: string, body?: unknown) {
  return new Request('http://localhost', {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('GET /api/displays/:id/tags', () => {
  beforeEach(() => startTestDb());

  it('returns empty array when no tags exist', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await GET(req('GET'), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });
});

describe('POST /api/displays/:id/tags', () => {
  beforeEach(() => startTestDb());

  it('creates a tag and returns it', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await POST(req('POST', TAG_BODY), ctx);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.label).toBe('Zone Temp');
    expect(body.x).toBeCloseTo(25.0);
    expect(body.binding).toBeNull();
  });

  it('returns 403 for viewer', async () => {
    const uid = await seedDesigner('viewer');
    const did = await seedDisplay(uid);
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: uid, role: 'viewer' } } as any);
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await POST(req('POST', TAG_BODY), ctx);
    expect(res.status).toBe(403);
  });
});

describe('PUT /api/tags/:id', () => {
  beforeEach(() => startTestDb());

  it('updates label and position', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await PUT(req('PUT', { label: 'Updated', x: 50.0, y: 60.0 }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.label).toBe('Updated');
    expect(body.x).toBeCloseTo(50.0);
  });
});

describe('DELETE /api/tags/:id', () => {
  beforeEach(() => startTestDb());

  it('deletes a tag', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await DELETE(req('DELETE'), ctx);
    expect(res.status).toBe(204);
  });
});

describe('PUT /api/tags/:id/binding', () => {
  beforeEach(() => startTestDb());

  it('creates a binding for a tag', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const bindingBody = {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: {
        table: 'sensor_readings',
        valueColumn: 'value',
        timeColumn: 'recorded_at',
        filterColumn: 'sensor_id',
        filterValue: 'TEMP-001',
      },
    };
    const res = await PUT_BINDING(req('PUT', bindingBody), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.dataSourceId).toBe(dsId);
  });
});

describe('POST /api/tags/:id/test', () => {
  beforeEach(() => startTestDb());

  it('returns value from mocked data source', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const tagCtx = { params: Promise.resolve({ id: created.id }) };
    await PUT_BINDING(req('PUT', {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
    }), tagCtx);
    const res = await TEST_BINDING(req('POST'), tagCtx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.value).toBe(72.4);
  });
});

describe('PUT /api/tags/:id/binding — upsert', () => {
  beforeEach(() => startTestDb());

  it('replaces existing binding on second PUT (no duplicate rows)', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const bindingBase = {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
    };
    await PUT_BINDING(req('PUT', bindingBase), ctx);
    const res2 = await PUT_BINDING(req('PUT', { ...bindingBase }), ctx);
    expect(res2.status).toBe(200);
    // Verify only one binding row exists
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM scada_app.tag_bindings WHERE tag_id = $1`,
      [created.id],
    );
    expect(rows[0].count).toBe('1');
  });
});

describe('404 cases', () => {
  beforeEach(() => startTestDb());

  it('PUT /api/tags/:id returns 404 for unknown tag', async () => {
    await seedDesigner();
    const ctx = { params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000000' }) };
    const res = await PUT(req('PUT', { label: 'x' }), ctx);
    expect(res.status).toBe(404);
  });

  it('DELETE /api/tags/:id returns 404 for unknown tag', async () => {
    await seedDesigner();
    const ctx = { params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000000' }) };
    const res = await DELETE(req('DELETE'), ctx);
    expect(res.status).toBe(404);
  });

  it('POST /api/tags/:id/test returns 404 when no binding exists', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await TEST_BINDING(req('POST'), ctx);
    expect(res.status).toBe(404);
  });
});

describe('GET /api/displays/:id includes tags', () => {
  beforeEach(() => startTestDb());

  it('includes tags array in display GET response', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) });
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await GET_DISPLAY(req('GET'), ctx);
    const body = await res.json();
    expect(body.tags).toHaveLength(1);
    expect(body.tags[0].label).toBe('Zone Temp');
  });
});

describe('PUT /api/displays/:id/tags', () => {
  beforeEach(() => startTestDb());

  it('replaces all existing tags with the new payload', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const ctx = { params: Promise.resolve({ id: did }) };
    await POST(req('POST', TAG_BODY), ctx);

    const newTag = {
      id: '00000000-0000-0000-0000-000000000001',
      label: 'New Tag',
      x: 50, y: 50,
      thresholds: [],
      binding: null,
    };
    const res = await PUT_TAGS(req('PUT', { tags: [newTag] }), ctx);
    expect(res.status).toBe(200);

    const getRes = await GET(req('GET'), ctx);
    const body = await getRes.json();
    expect(body).toHaveLength(1);
    expect(body[0].label).toBe('New Tag');
    expect(body[0].id).toBe('00000000-0000-0000-0000-000000000001');
  });

  it('deletes all tags when payload is empty', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const ctx = { params: Promise.resolve({ id: did }) };
    await POST(req('POST', TAG_BODY), ctx);

    const res = await PUT_TAGS(req('PUT', { tags: [] }), ctx);
    expect(res.status).toBe(200);

    const getRes = await GET(req('GET'), ctx);
    expect(await getRes.json()).toEqual([]);
  });

  it('saves a tag with an embedded binding', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const ctx = { params: Promise.resolve({ id: did }) };

    const tagWithBinding = {
      id: '00000000-0000-0000-0000-000000000002',
      label: 'Temp',
      x: 10, y: 10,
      thresholds: [],
      binding: {
        dataSourceId: dsId,
        queryMode: 'builder',
        queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
        transform: null,
        unitConfig: null,
        enumMap: null,
      },
    };
    const res = await PUT_TAGS(req('PUT', { tags: [tagWithBinding] }), ctx);
    expect(res.status).toBe(200);

    const getRes = await GET(req('GET'), ctx);
    const body = await getRes.json();
    expect(body[0].binding).not.toBeNull();
    expect(body[0].binding.dataSourceId).toBe(dsId);
  });

  it('returns 403 for viewer', async () => {
    const uid = await seedDesigner('viewer');
    const did = await seedDisplay(uid);
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: uid, role: 'viewer' } } as any);
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await PUT_TAGS(req('PUT', { tags: [] }), ctx);
    expect(res.status).toBe(403);
  });
});

describe('PUT /api/tags/:id/binding — unitConfig and enumMap', () => {
  beforeEach(() => startTestDb());

  it('saves and returns unitConfig on a binding', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };

    const bindingBody = {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
      unitConfig: { category: 'temperature', detail: 'celsius', decimals: 1 },
    };
    const res = await PUT_BINDING(req('PUT', bindingBody), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unitConfig).toEqual({ category: 'temperature', detail: 'celsius', decimals: 1 });
  });

  it('saves and returns enumMap on a binding', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };

    const bindingBody = {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
      enumMap: { '0': 'Stopped', '1': 'Running', '2': 'Fault' },
    };
    const res = await PUT_BINDING(req('PUT', bindingBody), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.enumMap).toEqual({ '0': 'Stopped', '1': 'Running', '2': 'Fault' });
  });

  it('returns 400 for unitConfig missing category', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };

    const bindingBody = {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
      unitConfig: { detail: 'celsius' }, // missing category
    };
    const res = await PUT_BINDING(req('PUT', bindingBody), ctx);
    expect(res.status).toBe(400);
  });
});

describe('POST /api/tags/test (body-supplied config)', () => {
  beforeEach(() => startTestDb());

  it('returns value from mocked data source using body config', async () => {
    const uid = await seedDesigner();
    const dsId = await seedDataSource();
    vi.mocked(auth).mockResolvedValue({ user: { id: uid, role: 'designer' } } as any);

    const body = {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
    };
    const res = await TEST_BINDING_ANON(req('POST', body));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.value).toBe(72.4);
  });

  it('returns 400 for SQL-injection attempt in table name', async () => {
    const uid = await seedDesigner();
    const dsId = await seedDataSource();
    vi.mocked(auth).mockResolvedValue({ user: { id: uid, role: 'designer' } } as any);

    const body = {
      queryMode: 'builder',
      dataSourceId: dsId,
      queryBuilder: { table: 'sr; DROP TABLE users', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
    };
    const res = await TEST_BINDING_ANON(req('POST', body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_input');
  });

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await TEST_BINDING_ANON(req('POST', {}));
    expect(res.status).toBe(401);
  });
});

describe('GET /api/displays/:id/tags — maxAgeMinutes', () => {
  beforeEach(() => startTestDb());

  it('returns maxAgeMinutes from binding (null when unset)', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    await seedTagWithBinding(did, dsId, null);
    const res = await GET(req('GET'), { params: Promise.resolve({ id: did }) });
    const [tag] = await res.json();
    expect(tag.binding.maxAgeMinutes).toBeNull();
  });

  it('returns maxAgeMinutes from binding when set', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    await seedTagWithBinding(did, dsId, 10);
    const res = await GET(req('GET'), { params: Promise.resolve({ id: did }) });
    const [tag] = await res.json();
    expect(tag.binding.maxAgeMinutes).toBe(10);
  });
});

describe('PUT /api/displays/:id/tags — maxAgeMinutes', () => {
  beforeEach(() => startTestDb());

  it('saves maxAgeMinutes from binding payload', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const tagId = randomUUID();
    const ctx = { params: Promise.resolve({ id: did }) };
    const payload = {
      tags: [{
        id: tagId, label: 'T', x: 10, y: 10, thresholds: [],
        binding: {
          dataSourceId: dsId,
          queryMode: 'builder' as const,
          queryBuilder: { table: 't', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'f', filterValue: 'x' },
          queryText: null,
          transform: null,
          unitConfig: null,
          enumMap: null,
          maxAgeMinutes: 15,
        },
      }],
    };
    await PUT_TAGS(req('PUT', payload), ctx);
    const getRes = await GET(req('GET'), ctx);
    const [tag] = await getRes.json();
    expect(tag.binding.maxAgeMinutes).toBe(15);
  });

  it('saves null maxAgeMinutes when omitted', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const tagId = randomUUID();
    const ctx = { params: Promise.resolve({ id: did }) };
    const payload = {
      tags: [{
        id: tagId, label: 'T', x: 10, y: 10, thresholds: [],
        binding: {
          dataSourceId: dsId,
          queryMode: 'builder' as const,
          queryBuilder: { table: 't', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'f', filterValue: 'x' },
          queryText: null,
          transform: null,
          unitConfig: null,
          enumMap: null,
        },
      }],
    };
    await PUT_TAGS(req('PUT', payload), ctx);
    const getRes = await GET(req('GET'), ctx);
    const [tag] = await getRes.json();
    expect(tag.binding.maxAgeMinutes).toBeNull();
  });
});

describe('POST /api/tags/test (anonymous) — rowCount', () => {
  beforeEach(() => startTestDb());

  it('returns rowCount alongside value', async () => {
    const uid = await seedDesigner();
    await seedDisplay(uid);
    const dsId = await seedDataSource();
    const body = {
      dataSourceId: dsId,
      queryMode: 'builder',
      queryBuilder: {
        table: 'sensor_readings',
        valueColumn: 'value',
        timeColumn: 'ts',
        filterColumn: 'sensor_id',
        filterValue: 'TEMP-001',
      },
      transform: null,
    };
    const res = await TEST_BINDING_ANON(req('POST', body));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveProperty('rowCount');
    expect(typeof json.rowCount).toBe('number');
  });
});

describe('POST /api/tags/:id/test (saved binding) — rowCount', () => {
  beforeEach(() => startTestDb());

  it('returns rowCount alongside value', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const tagId = await seedTagWithBinding(did, dsId, null);
    const ctx = { params: Promise.resolve({ id: tagId }) };
    const res = await TEST_BINDING(req('POST'), ctx);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveProperty('rowCount');
    expect(typeof json.rowCount).toBe('number');
  });
});

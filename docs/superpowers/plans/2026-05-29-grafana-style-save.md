# Grafana-Style Save + Property Panel Fix + Data Source Test

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Grafana-style deferred save for the canvas editor, fix the shape/tag property panel editing bug, and add data source connection testing before saving.

**Architecture:** All canvas mutations (shapes, connectors, tags, bindings) write into React Flow state immediately for live preview but no API calls fire until the designer clicks Save. Save sends two sequential PUT requests: one for elements/connectors (existing endpoint) and one for tags+bindings (new full-replace endpoint). The stale-snapshot bug is fixed by replacing `selectedNode: Node | null` state with `selectedNodeId: string | null` and deriving the node from the live `nodes` array.

**Tech Stack:** Next.js App Router, React Flow, Vitest (unit + integration tests), Drizzle ORM, Zod, pg (postgres)

---

## File Map

| File | Action | What changes |
|---|---|---|
| `src/lib/data-source-manager.ts` | Modify | Add `testWithConfig(config)` public method |
| `src/app/api/admin/data-sources/test/route.ts` | Create | `POST /api/admin/data-sources/test` — test credentials without saving |
| `src/app/admin/data-sources/_components/DataSourceDialog.tsx` | Modify | Always show Test button; creation mode calls new endpoint |
| `src/app/api/displays/[id]/tags/route.ts` | Modify | Add `PUT` handler — full replace tags + bindings in one transaction |
| `src/app/api/tags/test/route.ts` | Create | `POST /api/tags/test` — test query with body-supplied config |
| `src/app/displays/[slug]/canvas/useCanvasSave.ts` | Modify | Return `save` directly (returns `boolean`); remove `scheduleSave` |
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Modify | `selectedNodeId` pattern; remove auto-save effect; Save button; local `placeTag`; remove drag-stop API call; background click clears panel |
| `src/app/displays/[slug]/canvas/PropertyPanel.tsx` | Modify | `TagConfigPanel` writes directly into node data via `setNodes`; uses new `/api/tags/test` endpoint |
| `src/app/displays/[slug]/DisplayViewer.tsx` | Modify | `onToggleEdit` → `onEnterEdit` + `onSaveComplete` |
| `tests/unit/data-source-manager.test.ts` | Modify | Add test for `testWithConfig` |
| `tests/integration/data-sources-api.test.ts` | Modify | Add tests for new `POST /api/admin/data-sources/test` |
| `tests/integration/tags-api.test.ts` | Modify | Add tests for `PUT /api/displays/:id/tags` and `POST /api/tags/test` |

---

## Task 1: `DataSourceManager.testWithConfig()`

**Files:**
- Modify: `src/lib/data-source-manager.ts`
- Test: `tests/unit/data-source-manager.test.ts`

- [ ] **Step 1: Write the failing test**

Add inside the existing `describe('DataSourceManager', ...)` block in `tests/unit/data-source-manager.test.ts`:

```ts
it('testWithConfig runs a read-only probe without DB lookup', async () => {
  const { DataSourceManager } = await import('@/lib/data-source-manager');
  const mgr = new DataSourceManager();
  await mgr.testWithConfig({
    host: 'db.example.com',
    port: 5432,
    database: 'process_db',
    username: 'reader',
    password: 'plaintext-pw',
    sslMode: 'require',
  });

  const instance = MockPool.mock.results[0].value;
  const client = instance._mockClient;
  expect(client.query).toHaveBeenCalledWith('BEGIN READ ONLY');
  expect(client.query).toHaveBeenCalledWith('SELECT 1');
  expect(instance.end).toHaveBeenCalled();

  const { getDb } = await import('@/lib/db/client');
  expect(vi.mocked(getDb)).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd /home/sortigosa/scada-display && npx vitest run tests/unit/data-source-manager.test.ts
```

Expected: FAIL — `mgr.testWithConfig is not a function`

- [ ] **Step 3: Implement `testWithConfig` in `src/lib/data-source-manager.ts`**

Add this method after `testConnection`, before `destroyPool`:

```ts
async testWithConfig(config: {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  sslMode: 'disable' | 'require' | 'verify-full';
}): Promise<void> {
  const pool = this.buildPool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.username,
    password: config.password,
    ssl:
      config.sslMode === 'disable'
        ? false
        : { rejectUnauthorized: config.sslMode === 'verify-full' },
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query('SELECT 1');
    await client.query('ROLLBACK');
  } finally {
    client.release();
    await pool.end();
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run tests/unit/data-source-manager.test.ts
```

Expected: all tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/data-source-manager.ts tests/unit/data-source-manager.test.ts
git commit -m "feat: add DataSourceManager.testWithConfig for credential-only connection test"
```

---

## Task 2: `POST /api/admin/data-sources/test` + Dialog Update

**Files:**
- Create: `src/app/api/admin/data-sources/test/route.ts`
- Modify: `src/app/admin/data-sources/_components/DataSourceDialog.tsx`
- Test: `tests/integration/data-sources-api.test.ts`

- [ ] **Step 1: Write failing integration tests**

In `tests/integration/data-sources-api.test.ts`:

1. Add `testWithConfig` to the existing `vi.mock('@/lib/data-source-manager', ...)` factory:

```ts
vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: {
    testConnection: vi.fn().mockResolvedValue(undefined),
    testWithConfig: vi.fn().mockResolvedValue(undefined),
    destroyPool: vi.fn(),
  },
}));
```

2. Add import after the existing imports block:

```ts
import { POST as TEST_ANON } from '@/app/api/admin/data-sources/test/route';
```

3. Add test suite at the end of the file:

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run tests/integration/data-sources-api.test.ts
```

Expected: FAIL — module not found for `test/route`

- [ ] **Step 3: Create `src/app/api/admin/data-sources/test/route.ts`**

```ts
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';

const Body = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  database: z.string().min(1),
  username: z.string().min(1),
  password: z.string().min(1),
  sslMode: z.enum(['disable', 'require', 'verify-full']),
});

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  if (!hasRole(session.user.role as 'admin' | 'designer' | 'viewer', 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await dataSourceManager.testWithConfig(parsed.data);
    return Response.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return Response.json({ ok: false, error: message });
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run tests/integration/data-sources-api.test.ts
```

Expected: all tests PASS

- [ ] **Step 5: Update `DataSourceDialog` — always show Test button**

In `src/app/admin/data-sources/_components/DataSourceDialog.tsx`:

Replace the `testConn` function:

```ts
async function testConn() {
  setTestResult('Testing…');
  if (existing) {
    const res = await fetch(`/api/admin/data-sources/${existing.id}/test`, { method: 'POST' });
    const json = await res.json();
    setTestResult(json.ok ? '✓ Connected' : `✗ ${json.error}`);
  } else {
    const res = await fetch('/api/admin/data-sources/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(form),
    });
    const json = await res.json();
    setTestResult(json.ok ? '✓ Connected' : `✗ ${json.error}`);
  }
}
```

Replace the bottom button row (currently wraps the Test button in `{existing && (...)}`) with:

```tsx
<div className="mt-4 flex justify-between">
  <div className="flex gap-2">
    <button onClick={save} disabled={saving}
      className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
      {saving ? 'Saving…' : 'Save'}
    </button>
    <button onClick={onClose} className="rounded border px-3 py-1.5 text-sm text-gray-700">Cancel</button>
  </div>
  <button
    onClick={testConn}
    disabled={!existing && !form.password}
    className="rounded border px-3 py-1.5 text-sm text-gray-600 disabled:opacity-40"
  >
    Test connection
  </button>
</div>
```

- [ ] **Step 6: Commit**

```bash
git add src/app/api/admin/data-sources/test/route.ts \
        src/app/admin/data-sources/_components/DataSourceDialog.tsx \
        tests/integration/data-sources-api.test.ts
git commit -m "feat: add pre-save data source connection test endpoint and update dialog"
```

---

## Task 3: `PUT /api/displays/{id}/tags` — Full Replace

**Files:**
- Modify: `src/app/api/displays/[id]/tags/route.ts`
- Test: `tests/integration/tags-api.test.ts`

- [ ] **Step 1: Write failing integration tests**

In `tests/integration/tags-api.test.ts`:

1. Add import after the existing imports block:

```ts
import { PUT as PUT_TAGS } from '@/app/api/displays/[id]/tags/route';
```

2. Add test suite at the end of the file:

```ts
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
      unit: null, decimalPlaces: 1, thresholds: [],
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
      unit: '°C', decimalPlaces: 1, thresholds: [],
      binding: {
        dataSourceId: dsId,
        queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
        pollInterval: 10,
        transform: null,
      },
    };
    const res = await PUT_TAGS(req('PUT', { tags: [tagWithBinding] }), ctx);
    expect(res.status).toBe(200);

    const getRes = await GET(req('GET'), ctx);
    const body = await getRes.json();
    expect(body[0].binding).not.toBeNull();
    expect(body[0].binding.pollInterval).toBe(10);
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
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run tests/integration/tags-api.test.ts
```

Expected: FAIL — `PUT_TAGS is not a function` (PUT not exported yet)

- [ ] **Step 3: Implement `PUT` in `src/app/api/displays/[id]/tags/route.ts`**

Add these imports at the top (after existing imports):

```ts
import { eq } from 'drizzle-orm';
```

(Note: `eq` and `inArray` are already imported — check and add only what's missing.)

Add the Zod schemas and handler at the end of the file:

```ts
const QueryBuilderSchema = z.object({
  table: z.string(),
  valueColumn: z.string(),
  timeColumn: z.string(),
  filterColumn: z.string(),
  filterValue: z.string(),
});

const TagUpsertSchema = z.object({
  id: z.string().uuid(),
  label: z.string().min(1).max(255),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  unit: z.string().max(50).nullable(),
  decimalPlaces: z.number().int().min(0).max(4),
  thresholds: z.array(z.object({
    min: z.number(),
    max: z.number().nullable(),
    color: z.string(),
  })),
  binding: z.object({
    dataSourceId: z.string().uuid(),
    queryBuilder: QueryBuilderSchema,
    pollInterval: z.number().int().min(1),
    transform: z.object({ expression: z.string() }).nullable(),
  }).nullable(),
});

const PutTagsBody = z.object({
  tags: z.array(TagUpsertSchema).max(500),
});

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id: displayId } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = PutTagsBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(tags).where(eq(tags.displayId, displayId));

    if (parsed.data.tags.length > 0) {
      await tx.insert(tags).values(
        parsed.data.tags.map((t) => ({
          id: t.id,
          displayId,
          label: t.label,
          x: t.x,
          y: t.y,
          unit: t.unit,
          decimalPlaces: t.decimalPlaces,
          thresholds: t.thresholds,
        })),
      );

      const tagsWithBinding = parsed.data.tags.filter((t) => t.binding !== null);
      if (tagsWithBinding.length > 0) {
        await tx.insert(tagBindings).values(
          tagsWithBinding.map((t) => ({
            tagId: t.id,
            dataSourceId: t.binding!.dataSourceId,
            queryBuilder: t.binding!.queryBuilder,
            pollInterval: t.binding!.pollInterval,
            transform: t.binding!.transform,
          })),
        );
      }
    }
  });

  return Response.json({ ok: true });
}
```

Note: `tag_bindings` has `onDelete: 'cascade'` on `tag_id`, so `DELETE tags WHERE display_id = $id` automatically removes bindings. The explicit `DELETE tags` is all that's needed before re-inserting.

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run tests/integration/tags-api.test.ts
```

Expected: all tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/api/displays/[id]/tags/route.ts tests/integration/tags-api.test.ts
git commit -m "feat: add PUT /api/displays/:id/tags full-replace endpoint for batch tag save"
```

---

## Task 4: `POST /api/tags/test` — Body-Supplied Config

**Files:**
- Create: `src/app/api/tags/test/route.ts`
- Test: `tests/integration/tags-api.test.ts`

Note: Next.js App Router gives static segments precedence over dynamic ones. `/api/tags/test` routes to this new file, not to `/api/tags/[id]`.

- [ ] **Step 1: Write failing integration tests**

In `tests/integration/tags-api.test.ts`, add import:

```ts
import { POST as TEST_BINDING_ANON } from '@/app/api/tags/test/route';
```

Add test suite at the end of the file:

```ts
describe('POST /api/tags/test (body-supplied config)', () => {
  beforeEach(() => startTestDb());

  it('returns value from mocked data source using body config', async () => {
    const uid = await seedDesigner();
    const dsId = await seedDataSource();
    vi.mocked(auth).mockResolvedValue({ user: { id: uid, role: 'designer' } } as any);

    const body = {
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
      dataSourceId: dsId,
      queryBuilder: { table: 'sr; DROP TABLE users', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
    };
    const res = await TEST_BINDING_ANON(req('POST', body));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_query_config');
  });

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await TEST_BINDING_ANON(req('POST', {}));
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run tests/integration/tags-api.test.ts
```

Expected: FAIL — module not found

- [ ] **Step 3: Create `src/app/api/tags/test/route.ts`**

```ts
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';

const Body = z.object({
  dataSourceId: z.string().uuid(),
  queryBuilder: z.object({
    table: z.string(),
    valueColumn: z.string(),
    timeColumn: z.string(),
    filterColumn: z.string(),
    filterValue: z.string(),
  }),
  transform: z.object({ expression: z.string() }).nullable().optional(),
});

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const { dataSourceId, queryBuilder: qb } = parsed.data;

  const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;
  if (![qb.table, qb.valueColumn, qb.timeColumn, qb.filterColumn].every((s) => IDENT_RE.test(s))) {
    return Response.json({ error: 'invalid_query_config' }, { status: 400 });
  }

  let client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>; release: () => void } | null = null;
  try {
    const pool = await dataSourceManager.getPool(dataSourceId);
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '3000ms'");
    const result = await client.query(
      `SELECT ${qb.valueColumn} AS value, ${qb.timeColumn} AS ts FROM ${qb.table} WHERE ${qb.filterColumn} = $1 ORDER BY ${qb.timeColumn} DESC LIMIT 1`,
      [qb.filterValue],
    );
    const row = (result.rows as Array<{ value: unknown; ts: unknown }>)[0];
    return Response.json({ value: row?.value ?? null, timestamp: row?.ts ?? null });
  } catch {
    return Response.json({ error: 'query_failed' });
  } finally {
    client?.release();
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run tests/integration/tags-api.test.ts
```

Expected: all tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/api/tags/test/route.ts tests/integration/tags-api.test.ts
git commit -m "feat: add POST /api/tags/test endpoint accepting binding config in body"
```

---

## Task 5: `useCanvasSave` — Expose `save()` Returning `boolean`

**Files:**
- Modify: `src/app/displays/[slug]/canvas/useCanvasSave.ts`

- [ ] **Step 1: Update `useCanvasSave.ts`**

Replace the entire file content:

```ts
import { useCallback, useState } from 'react';
import type { Node, Edge } from '@xyflow/react';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const BACKGROUND_NODE_ID = '__background__';

export function useCanvasSave(
  displayId: string,
  canvasWidth: number,
  canvasHeight: number,
) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');

  const save = useCallback(
    async (nodes: Node[], edges: Edge[]): Promise<boolean> => {
      const elementNodes = nodes.filter(
        (n) => n.id !== BACKGROUND_NODE_ID && n.type !== 'tag',
      );
      const elements = elementNodes.map((n) => nodeToDbElement(n, canvasWidth, canvasHeight));
      const connectors = edges.map((e) => edgeToDbConnector(e));

      setSaveStatus('saving');
      try {
        const res = await fetch(`/api/displays/${displayId}/elements`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ elements, connectors }),
        });
        setSaveStatus(res.ok ? 'saved' : 'error');
        return res.ok;
      } catch {
        setSaveStatus('error');
        return false;
      }
    },
    [displayId, canvasWidth, canvasHeight],
  );

  return { saveStatus, save };
}
```

Changes from original: `save` now returns `Promise<boolean>`; `scheduleSave`, `timerRef`, `DEBOUNCE_MS`, and the cleanup `useEffect` are all removed.

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd /home/sortigosa/scada-display && npx tsc --noEmit 2>&1 | head -30
```

Expected: no errors (DiagramCanvas still imports `scheduleSave` — it will break until Task 6; that's fine)

- [ ] **Step 3: Commit**

```bash
git add src/app/displays/[slug]/canvas/useCanvasSave.ts
git commit -m "refactor: useCanvasSave exposes save() returning boolean, removes scheduleSave"
```

---

## Task 6: `DiagramCanvas` — All Canvas Changes

**Files:**
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

Changes in this task:
1. Props: `onToggleEdit` → `onEnterEdit` + `onSaveComplete`
2. State: `selectedNode` → `selectedNodeId` (derived pattern)
3. Background node click clears selection
4. Remove auto-save `useEffect`
5. `placeTag` becomes synchronous local-only (no API call)
6. Remove `onNodeDragStop` handler
7. Add `handleSave` that saves elements + tags then calls `onSaveComplete`
8. Button: "Edit"/"Save" labels

- [ ] **Step 1: Replace the `DiagramCanvasProps` interface and inner component signature**

In `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`, replace:

```ts
interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  displayDescription: string;
  canvasWidth: number;
  canvasHeight: number;
  userRole: string;
  editMode: boolean;
  onToggleEdit: () => void;
}
```

with:

```ts
interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  displayDescription: string;
  canvasWidth: number;
  canvasHeight: number;
  userRole: string;
  editMode: boolean;
  onEnterEdit: () => void;
  onSaveComplete: () => void;
}
```

Update the destructuring in `DiagramCanvasInner`:

```ts
function DiagramCanvasInner({
  displayId,
  displayName,
  displayDescription,
  canvasWidth,
  canvasHeight,
  userRole,
  editMode,
  onEnterEdit,
  onSaveComplete,
}: DiagramCanvasProps) {
```

- [ ] **Step 2: Add `TagNodeData` import and swap state/derives**

Add `TagNodeData` to the import from `db-to-flow`:

```ts
import { dbElementToNode, dbConnectorToEdge, dbTagToNode, type ElementNodeData, type TagRow, type TagNodeData } from '@/lib/canvas/db-to-flow';
```

Remove `OnNodeDrag` from the `@xyflow/react` import (it's no longer used).

Replace:

```ts
const [selectedNode, setSelectedNode] = useState<Node<ElementNodeData> | null>(null);
```

with:

```ts
const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
```

Add this derived line immediately after the `useNodesState` / `useEdgesState` declarations (before the first `useCallback`):

```ts
const selectedNode = (nodes.find((n) => n.id === selectedNodeId) ?? null) as Node<ElementNodeData> | null;
```

- [ ] **Step 3: Update `useCanvasSave` usage**

Replace:

```ts
const { saveStatus, scheduleSave } = useCanvasSave(displayId, localCanvasWidth, localCanvasHeight);
```

with:

```ts
const { saveStatus, save } = useCanvasSave(displayId, localCanvasWidth, localCanvasHeight);
```

- [ ] **Step 4: Remove the auto-save `useEffect`**

Delete this entire block:

```ts
useEffect(() => {
  if (!editMode || !hasLoadedRef.current) return;
  scheduleSave(nodes, edges);
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [nodes, edges, editMode]);
```

- [ ] **Step 5: Replace `placeTag` with local-only version**

Replace the entire `placeTag` `useCallback`:

```ts
const placeTag = useCallback(
  (xPct: number, yPct: number) => {
    const x = Math.min(100, Math.max(0, xPct));
    const y = Math.min(100, Math.max(0, yPct));
    const newTag: TagRow = {
      id: uuid(),
      label: 'New Tag',
      x,
      y,
      unit: null,
      decimalPlaces: 1,
      thresholds: [],
      binding: null,
    };
    setNodes((nds) => [...nds, dbTagToNode(newTag, localCanvasWidth, localCanvasHeight)]);
  },
  [localCanvasWidth, localCanvasHeight, setNodes],
);
```

- [ ] **Step 6: Fix `onNodeClick` — clear selection on background click**

Replace the beginning of the `onNodeClick` callback:

```ts
const onNodeClick: NodeMouseHandler = useCallback(
  (_e, node) => {
    if (node.id === BACKGROUND_NODE_ID) return;
```

with:

```ts
const onNodeClick: NodeMouseHandler = useCallback(
  (_e, node) => {
    if (node.id === BACKGROUND_NODE_ID) {
      setSelectedNodeId(null);
      setSelectedEdge(null);
      return;
    }
```

Then replace `setSelectedNode(node as Node<ElementNodeData>)` with `setSelectedNodeId(node.id)`.

- [ ] **Step 7: Update remaining `setSelectedNode` calls**

In the keyboard handler `useEffect`, replace:

```ts
setNodes((ns) => ns.filter((n) => n.id !== selectedNode.id));
setEdges((es) => es.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
setSelectedNode(null);
```

with:

```ts
setNodes((ns) => ns.filter((n) => n.id !== selectedNode.id));
setEdges((es) => es.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
setSelectedNodeId(null);
```

In `handlePaneClick`:

```ts
const handlePaneClick = useCallback(
  () => {
    setSelectedNodeId(null);
    setSelectedEdge(null);
  },
  [],
);
```

In `onPaneMouseUp` (shape draw completion), replace `setSelectedNode(newNode)` with `setSelectedNodeId(finalId)`.

- [ ] **Step 8: Remove `onNodeDragStop`**

Delete the entire `onNodeDragStop` `useCallback` block.

Remove `onNodeDragStop` from the `<ReactFlow>` component props.

Remove `OnNodeDrag` from the `@xyflow/react` import if it's now unused.

- [ ] **Step 9: Add `handleSave`**

Add this function after `handlePaneClick`:

```ts
async function handleSave() {
  const elementsOk = await save(nodes, edges);
  if (!elementsOk) return;

  const tagNodes = nodes.filter((n) => n.type === 'tag');
  const tagsPayload = tagNodes.map((n) => {
    const d = n.data as TagNodeData;
    const pos = pixelsToPercent(n.position.x, n.position.y, localCanvasWidth, localCanvasHeight);
    return {
      id: n.id,
      label: d.label,
      x: pos.x,
      y: pos.y,
      unit: d.unit ?? null,
      decimalPlaces: d.decimalPlaces,
      thresholds: d.thresholds,
      binding: d.binding
        ? {
            dataSourceId: d.binding.dataSourceId,
            queryBuilder: d.binding.queryBuilder,
            pollInterval: d.binding.pollInterval,
            transform: d.binding.transform,
          }
        : null,
    };
  });

  try {
    const res = await fetch(`/api/displays/${displayId}/tags`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tags: tagsPayload }),
    });
    if (res.ok) onSaveComplete();
  } catch { /* stay in edit mode on network error */ }
}
```

- [ ] **Step 10: Update the Edit/Save button**

In the JSX, find the Edit/Editing toggle button and replace:

```tsx
<button
  onClick={onToggleEdit}
  className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
    editMode ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
  }`}
>
  {editMode ? 'Editing' : 'Edit'}
</button>
```

with:

```tsx
<button
  onClick={editMode ? handleSave : onEnterEdit}
  className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
    editMode ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
  }`}
>
  {editMode ? 'Save' : 'Edit'}
</button>
```

- [ ] **Step 11: Verify TypeScript compiles**

```bash
npx tsc --noEmit 2>&1 | head -40
```

Fix any remaining type errors before proceeding.

- [ ] **Step 12: Commit**

```bash
git add src/app/displays/[slug]/canvas/DiagramCanvas.tsx
git commit -m "feat: grafana-style save in DiagramCanvas — selectedNodeId pattern, Save button, local tag placement"
```

---

## Task 7: `PropertyPanel` + `TagConfigPanel` — Direct Node Writes

**Files:**
- Modify: `src/app/displays/[slug]/canvas/PropertyPanel.tsx`

`TagConfigPanel` is rewritten to read all state from `node.data` (no local state for tag fields) and write back via `setNodes`. The "Apply binding" button is removed. The Test button calls the new `/api/tags/test` endpoint with the current binding config.

The shape/connector panel code is unchanged — the stale-state bug is already fixed by the `selectedNodeId` pattern in `DiagramCanvas`. Only `TagConfigPanel` needs rewrites here.

- [ ] **Step 1: Replace the entire `TagConfigPanel` function**

In `src/app/displays/[slug]/canvas/PropertyPanel.tsx`, replace the full `TagConfigPanel` function (lines 37–206 in the original) with:

```tsx
function TagConfigPanel({ node }: { node: Node }) {
  const data = node.data as TagNodeData;
  const { setNodes } = useReactFlow();
  const [dataSources, setDataSources] = useState<Array<{ id: string; name: string }>>([]);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testLoading, setTestLoading] = useState(false);

  useEffect(() => {
    fetch('/api/admin/data-sources')
      .then((r) => r.ok ? r.json() : [])
      .then(setDataSources)
      .catch(() => {});
  }, []);

  function updateTagData(fields: Partial<TagNodeData>) {
    setNodes((nds) =>
      nds.map((n) => n.id === node.id ? { ...n, data: { ...n.data, ...fields } } : n),
    );
  }

  function updateBinding(fields: Partial<NonNullable<TagNodeData['binding']>>) {
    const base: NonNullable<TagNodeData['binding']> = data.binding ?? {
      id: '',
      dataSourceId: '',
      queryBuilder: { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' },
      pollInterval: 5,
      transform: null,
    };
    updateTagData({ binding: { ...base, ...fields } });
  }

  function updateQb(field: keyof NonNullable<TagNodeData['binding']>['queryBuilder'], value: string) {
    const qb = data.binding?.queryBuilder ?? { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' };
    updateBinding({ queryBuilder: { ...qb, [field]: value } });
  }

  async function runTest() {
    if (!data.binding?.dataSourceId) return;
    setTestLoading(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/tags/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          dataSourceId: data.binding.dataSourceId,
          queryBuilder: data.binding.queryBuilder,
          transform: data.binding.transform,
        }),
      });
      const json = await res.json();
      setTestResult(json.error ? `Error: ${json.error}` : `Value: ${json.value}`);
    } catch {
      setTestResult('Network error');
    } finally {
      setTestLoading(false);
    }
  }

  function deleteTag() {
    setNodes((nds) => nds.filter((n) => n.id !== node.id));
  }

  const qb = data.binding?.queryBuilder ?? { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' };
  const noDataSources = dataSources.length === 0;

  return (
    <div className="absolute right-3 top-14 z-50 w-72 rounded-lg border bg-white p-3 shadow-lg text-xs space-y-3 overflow-y-auto max-h-[80vh]">
      <div className="font-semibold text-gray-700">Tag Config</div>

      <label className="block">
        <span className="text-gray-500">Label</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={data.label}
          onChange={(e) => updateTagData({ label: e.target.value })} />
      </label>

      <label className="block">
        <span className="text-gray-500">Unit</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={data.unit ?? ''}
          onChange={(e) => updateTagData({ unit: e.target.value || null })} />
      </label>

      <label className="block">
        <span className="text-gray-500">Decimal places</span>
        <input type="number" min={0} max={4} className="mt-0.5 w-20 rounded border px-2 py-1"
          value={data.decimalPlaces}
          onChange={(e) => updateTagData({ decimalPlaces: Number(e.target.value) })} />
      </label>

      <div>
        <div className="text-gray-500 mb-1">Thresholds</div>
        <div className="space-y-1">
          {data.thresholds.map((t, i) => (
            <ThresholdRow key={i} threshold={t}
              onChange={(v) => {
                const next = data.thresholds.map((x, j) => j === i ? v : x);
                updateTagData({ thresholds: next });
              }}
              onRemove={() => {
                updateTagData({ thresholds: data.thresholds.filter((_, j) => j !== i) });
              }} />
          ))}
        </div>
        <button
          onClick={() => updateTagData({ thresholds: [...data.thresholds, { min: 0, max: null, color: '#22c55e' }] })}
          className="mt-1 text-blue-600 hover:underline">
          + Add threshold
        </button>
      </div>

      <div className="border-t pt-2">
        <div className="font-semibold text-gray-700 mb-1">Data Binding</div>
        {noDataSources ? (
          <p className="text-gray-400 italic">No data sources configured — ask an admin to add one.</p>
        ) : (
          <div className="space-y-1">
            <label className="block">
              <span className="text-gray-500">Data source</span>
              <select className="mt-0.5 w-full rounded border px-2 py-1"
                value={data.binding?.dataSourceId ?? ''}
                onChange={(e) => {
                  const ds = e.target.value;
                  if (!ds) { updateTagData({ binding: null }); return; }
                  updateBinding({ dataSourceId: ds });
                }}>
                <option value="">— select —</option>
                {dataSources.map((ds) => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
              </select>
            </label>
            {(['table', 'valueColumn', 'timeColumn', 'filterColumn', 'filterValue'] as const).map((field) => (
              <label key={field} className="block">
                <span className="text-gray-500">{field}</span>
                <input className="mt-0.5 w-full rounded border px-2 py-1"
                  value={qb[field] ?? ''}
                  onChange={(e) => updateQb(field, e.target.value)} />
              </label>
            ))}
            <label className="block">
              <span className="text-gray-500">Poll interval (s)</span>
              <input type="number" min={1} className="mt-0.5 w-20 rounded border px-2 py-1"
                value={data.binding?.pollInterval ?? 5}
                onChange={(e) => updateBinding({ pollInterval: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-gray-500">Transform (optional)</span>
              <input className="mt-0.5 w-full rounded border px-2 py-1" placeholder="value * 0.01"
                value={data.binding?.transform?.expression ?? ''}
                onChange={(e) => updateBinding({ transform: e.target.value ? { expression: e.target.value } : null })} />
            </label>
            <div className="pt-1">
              <button onClick={runTest}
                disabled={testLoading || !data.binding?.dataSourceId}
                className="rounded bg-gray-100 px-2 py-1 text-gray-700 hover:bg-gray-200 disabled:opacity-50">
                {testLoading ? '…' : 'Test'}
              </button>
            </div>
            {testResult && <p className="text-gray-700 break-all">{testResult}</p>}
          </div>
        )}
      </div>

      <button onClick={deleteTag}
        className="w-full rounded border border-red-300 py-1 text-red-600 hover:bg-red-50">
        Delete tag
      </button>
    </div>
  );
}
```

- [ ] **Step 2: Update `PropertyPanel` component signature to pass full `Node`**

The `PropertyPanel` function receives `selectedNode` which is now always fresh (derived in `DiagramCanvas`). Update the tag branch to pass the full node:

```ts
if (selectedNode?.type === 'tag') {
  return <TagConfigPanel node={selectedNode as unknown as Node} />;
}
```

- [ ] **Step 3: Update imports in `PropertyPanel.tsx`**

Ensure these imports are present (add `TagNodeData` and `Node` if not already imported):

```ts
import { type Node, type Edge, useReactFlow } from '@xyflow/react';
import type { ElementNodeData, TagNodeData } from '@/lib/canvas/db-to-flow';
```

Remove unused imports: `TagNodeData` was imported before but if not used elsewhere, keep it for the new `TagConfigPanel`.

- [ ] **Step 4: Verify TypeScript compiles**

```bash
npx tsc --noEmit 2>&1 | head -40
```

Fix any type errors before committing.

- [ ] **Step 5: Commit**

```bash
git add src/app/displays/[slug]/canvas/PropertyPanel.tsx
git commit -m "feat: PropertyPanel writes directly to node data, removes Apply binding and onBlur saves"
```

---

## Task 8: `DisplayViewer` — Update Prop Interface

**Files:**
- Modify: `src/app/displays/[slug]/DisplayViewer.tsx`

- [ ] **Step 1: Update `DisplayViewer.tsx`**

Replace:

```tsx
<DiagramCanvas
  displayId={display.id}
  displayName={display.name}
  displayDescription={display.description ?? ''}
  canvasWidth={display.diagramWidth ?? 1920}
  canvasHeight={display.diagramHeight ?? 1080}
  userRole={userRole}
  editMode={editMode}
  onToggleEdit={() => setEditMode((e) => !e)}
/>
```

with:

```tsx
<DiagramCanvas
  displayId={display.id}
  displayName={display.name}
  displayDescription={display.description ?? ''}
  canvasWidth={display.diagramWidth ?? 1920}
  canvasHeight={display.diagramHeight ?? 1080}
  userRole={userRole}
  editMode={editMode}
  onEnterEdit={() => setEditMode(true)}
  onSaveComplete={() => setEditMode(false)}
/>
```

- [ ] **Step 2: Verify TypeScript compiles clean**

```bash
npx tsc --noEmit 2>&1 | head -20
```

Expected: no errors

- [ ] **Step 3: Run full test suite**

```bash
npx vitest run
```

Expected: all tests PASS

- [ ] **Step 4: Commit**

```bash
git add src/app/displays/[slug]/DisplayViewer.tsx
git commit -m "feat: wire onEnterEdit and onSaveComplete in DisplayViewer"
```

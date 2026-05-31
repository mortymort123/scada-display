# Phase 5: DB Query Binding + Batched Polling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace manual text inputs in the query builder UI with schema-driven dropdowns, add an admin raw-SQL path, and move the poll cycle from per-tag to per-display with a viewer-controllable refresh interval.

**Architecture:** Per-display `BatchDbPoller` instances replace the global singleton; each instance is driven by a single display-level timer. A `SchemaCache` module (5-minute TTL) powers schema-driven dropdowns. Raw SQL bindings poll individually within the same per-display timer tick.

**Tech Stack:** Next.js API routes, Drizzle ORM, Socket.io, Vitest, React

---

## File Map

| File | Action | Purpose |
|---|---|---|
| `src/lib/query-validation.ts` | Create | `validateRawQuery` shared by API routes and TagConfigPanel |
| `src/lib/schema-cache.ts` | Create | Per-data-source schema cache with 5-min TTL |
| `src/app/api/data-sources/[id]/schema/route.ts` | Create | `GET` — returns table/column schema for dropdowns |
| `src/app/api/admin/data-sources/[id]/schema/refresh/route.ts` | Create | `POST` — admin-only manual cache invalidation + re-fetch |
| `src/lib/db/schema.ts` | Modify | Add `refreshInterval` to displays; add `queryMode`/`queryText`, drop `pollInterval` from tagBindings |
| `src/lib/batch-db-poller.ts` | Rewrite | Per-display (no displayId param), single timer, `pollNow()`, `setInterval()`, `stop()`, raw SQL path |
| `src/lib/canvas/db-to-flow.ts` | Modify | Replace `pollInterval` with `queryMode`/`queryText` in binding type |
| `server.ts` | Modify | Per-display poller registry, viewer interval tracking, new WS handlers |
| `src/app/api/tags/[id]/binding/route.ts` | Modify | Remove `pollInterval`, add `queryMode`/`queryText`, admin guard for raw mode |
| `src/app/api/tags/test/route.ts` | Modify | Add raw SQL branch |
| `src/app/api/displays/[id]/route.ts` | Modify | Add `refreshInterval` to PUT body and response |
| `src/app/api/displays/[id]/tags/route.ts` | Modify | Remove `pollInterval` from schema and response |
| `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx` | Modify | Schema-driven dropdowns, generated query preview, raw SQL admin mode |
| `src/app/displays/[slug]/DisplayViewer.tsx` | Modify | Add `refreshInterval` to `DisplayData` type, pass as prop to `DiagramCanvas` |
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Modify | Add `refreshInterval` prop, move socket to `useRef`, pass to subscribe, refresh toolbar |
| `src/app/displays/[slug]/canvas/PropertyPanel.tsx` | Modify | Add `userRole` prop, pass to `TagConfigPanel` |
| `src/app/displays/[slug]/canvas/DisplaySettingsPanel.tsx` | Modify | Add `refreshInterval` field |
| `tests/unit/query-validation.test.ts` | Create | Unit tests for `validateRawQuery` |
| `tests/unit/schema-cache.test.ts` | Create | Unit tests for `getSchema` / `invalidateSchema` |
| `tests/unit/batch-db-poller.test.ts` | Rewrite | Update for new API (no pollInterval, `stop()`, `pollNow()`, raw mode) |
| `docs/operations.md` | Modify | Add `scada_reader` role setup section |

---

## Task 1: DB Schema + ORM Changes

**Files:**
- Modify: `src/lib/db/schema.ts`
- Run: `pnpm migrate:generate` (produces two new files under `drizzle/`)

- [ ] **Step 1: Update Drizzle ORM schema**

In `src/lib/db/schema.ts`, make three changes:

**(a) Add `refreshInterval` to the `displays` table** — find the existing `displays` table definition and add:
```ts
refreshInterval: integer('refresh_interval').notNull().default(10),
```
Place it after the `canvasConfig` column.

**(b) Add `queryMode` and `queryText` to `tagBindings`** — find the existing `tagBindings` table definition and add:
```ts
queryMode: varchar('query_mode', { length: 20 }).notNull().default('builder'),
queryText: text('query_text'),
```
Place them after `queryBuilder`.

**(c) Remove `pollInterval` from `tagBindings`** — delete this line:
```ts
pollInterval: integer('poll_interval').notNull().default(5),
```

Also update the inferred types block at the bottom if there is one — the `TagBinding` and `NewTagBinding` types are derived via `$inferSelect` / `$inferInsert` so they update automatically.

- [ ] **Step 2: Generate migrations**

```bash
pnpm migrate:generate
```

Two new files will appear in `drizzle/` (e.g. `0006_*.sql`, `0007_*.sql`). Open them to confirm:
- Migration 6 contains: `ALTER TABLE "scada_app"."displays" ADD COLUMN "refresh_interval" integer NOT NULL DEFAULT 10`
- Migration 7 contains: `ADD COLUMN "query_mode"`, `ADD COLUMN "query_text"`, `DROP COLUMN "poll_interval"`

If drizzle-kit generates them as one file, that is also fine.

- [ ] **Step 3: Verify TypeScript compiles**

```bash
pnpm tsc --noEmit
```

Expected: errors mentioning `pollInterval` on `TagBindingRow` (in `batch-db-poller.ts`), `db-to-flow.ts`, `DiagramCanvas.tsx`, `TagConfigPanel.tsx`, and API routes. These are the files we fix in later tasks — the schema change is correct.

- [ ] **Step 4: Commit**

```bash
git add src/lib/db/schema.ts drizzle/
git commit -m "feat: add refresh_interval to displays, add query_mode/query_text to tag_bindings, drop poll_interval"
```

---

## Task 2: Query Validation Module

**Files:**
- Create: `src/lib/query-validation.ts`
- Create: `tests/unit/query-validation.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/query-validation.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { validateRawQuery } from '@/lib/query-validation';

describe('validateRawQuery', () => {
  it('accepts a simple SELECT', () => {
    expect(validateRawQuery('SELECT value FROM sensor_readings WHERE sensor_id = \'X\' ORDER BY ts DESC LIMIT 1')).toEqual({ valid: true });
  });

  it('accepts a WITH (CTE) query', () => {
    expect(validateRawQuery('WITH latest AS (SELECT * FROM t) SELECT value FROM latest')).toEqual({ valid: true });
  });

  it('rejects UPDATE', () => {
    const r = validateRawQuery('UPDATE sensor_readings SET value = 1');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/UPDATE/i);
  });

  it('rejects DELETE', () => {
    expect(validateRawQuery('DELETE FROM sensor_readings').valid).toBe(false);
  });

  it('rejects DROP inside a SELECT', () => {
    expect(validateRawQuery('SELECT * FROM t; DROP TABLE t').valid).toBe(false);
  });

  it('rejects PG_SLEEP', () => {
    expect(validateRawQuery('SELECT pg_sleep(10)').valid).toBe(false);
  });

  it('rejects INSERT', () => {
    expect(validateRawQuery('INSERT INTO t VALUES (1)').valid).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(validateRawQuery('select value from t where id = \'x\'').valid).toBe(true);
    expect(validateRawQuery('select * from t; delete from t').valid).toBe(false);
  });

  it('rejects empty string', () => {
    expect(validateRawQuery('').valid).toBe(false);
  });

  it('rejects statement starting with INSERT even if SELECT appears later', () => {
    expect(validateRawQuery('INSERT INTO t SELECT * FROM t').valid).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
pnpm test tests/unit/query-validation.test.ts
```

Expected: FAIL — `Cannot find module '@/lib/query-validation'`

- [ ] **Step 3: Implement the module**

Create `src/lib/query-validation.ts`:

```ts
export function validateRawQuery(sql: string): { valid: boolean; error?: string } {
  const trimmed = sql.trim();
  if (!trimmed) return { valid: false, error: 'Query must not be empty' };

  const normalized = trimmed.toUpperCase();

  if (!normalized.startsWith('SELECT') && !normalized.startsWith('WITH')) {
    return { valid: false, error: 'Query must start with SELECT or WITH' };
  }

  const forbidden = [
    'INSERT ', 'UPDATE ', 'DELETE ', 'DROP ', 'ALTER ',
    'TRUNCATE ', 'CREATE ', 'GRANT ', 'REVOKE ', 'COPY ', 'EXECUTE ',
    'PG_SLEEP', 'PG_READ_FILE', 'LO_IMPORT', 'LO_EXPORT',
  ];

  for (const kw of forbidden) {
    if (normalized.includes(kw)) {
      return { valid: false, error: `Query must not contain ${kw.trim()}` };
    }
  }

  return { valid: true };
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
pnpm test tests/unit/query-validation.test.ts
```

Expected: all 10 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/query-validation.ts tests/unit/query-validation.test.ts
git commit -m "feat: add query validation module with raw SQL blocklist"
```

---

## Task 3: SchemaCache Module

**Files:**
- Create: `src/lib/schema-cache.ts`
- Create: `tests/unit/schema-cache.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/schema-cache.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: { getPool: vi.fn() },
}));

import { dataSourceManager } from '@/lib/data-source-manager';
import { getSchema, invalidateSchema } from '@/lib/schema-cache';

const ROWS = [
  { table_name: 'sensor_readings', column_name: 'id', data_type: 'uuid' },
  { table_name: 'sensor_readings', column_name: 'value', data_type: 'numeric' },
  { table_name: 'sensor_readings', column_name: 'recorded_at', data_type: 'timestamp with time zone' },
];

function makePool(rows = ROWS) {
  return {
    connect: vi.fn().mockResolvedValue({
      query: vi.fn().mockResolvedValue({ rows }),
      release: vi.fn(),
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  invalidateSchema('ds-1');
});

describe('getSchema', () => {
  it('queries information_schema.columns and returns structured result', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool() as any);

    const schema = await getSchema('ds-1');

    expect(schema.tables['sensor_readings']).toEqual([
      { name: 'id', type: 'uuid' },
      { name: 'value', type: 'numeric' },
      { name: 'recorded_at', type: 'timestamp with time zone' },
    ]);
  });

  it('returns cached result on second call without hitting the DB again', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool() as any);

    await getSchema('ds-1');
    await getSchema('ds-1');

    expect(dataSourceManager.getPool).toHaveBeenCalledTimes(1);
  });

  it('re-fetches after invalidateSchema', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool() as any);

    await getSchema('ds-1');
    invalidateSchema('ds-1');
    await getSchema('ds-1');

    expect(dataSourceManager.getPool).toHaveBeenCalledTimes(2);
  });

  it('returns empty tables object when no rows', async () => {
    vi.mocked(dataSourceManager.getPool).mockResolvedValue(makePool([]) as any);
    const schema = await getSchema('ds-1');
    expect(schema.tables).toEqual({});
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
pnpm test tests/unit/schema-cache.test.ts
```

Expected: FAIL — `Cannot find module '@/lib/schema-cache'`

- [ ] **Step 3: Implement the module**

Create `src/lib/schema-cache.ts`:

```ts
import { dataSourceManager } from './data-source-manager';

export interface Column { name: string; type: string; }
export interface SchemaInfo { tables: Record<string, Column[]>; }

const cache = new Map<string, { data: SchemaInfo; fetchedAt: number }>();
const TTL_MS = 5 * 60 * 1000;

export async function getSchema(dataSourceId: string): Promise<SchemaInfo> {
  const entry = cache.get(dataSourceId);
  if (entry && Date.now() - entry.fetchedAt < TTL_MS) return entry.data;

  const pool = await dataSourceManager.getPool(dataSourceId);
  const client = await pool.connect();
  try {
    const result = await client.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position
    `);

    const tables: Record<string, Column[]> = {};
    for (const row of result.rows as Array<{ table_name: string; column_name: string; data_type: string }>) {
      if (!tables[row.table_name]) tables[row.table_name] = [];
      tables[row.table_name].push({ name: row.column_name, type: row.data_type });
    }

    const data: SchemaInfo = { tables };
    cache.set(dataSourceId, { data, fetchedAt: Date.now() });
    return data;
  } finally {
    client.release();
  }
}

export function invalidateSchema(dataSourceId: string): void {
  cache.delete(dataSourceId);
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
pnpm test tests/unit/schema-cache.test.ts
```

Expected: all 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/schema-cache.ts tests/unit/schema-cache.test.ts
git commit -m "feat: add SchemaCache module with 5-min TTL for process DB schema introspection"
```

---

## Task 4: Schema Introspection API Endpoints

**Files:**
- Create: `src/app/api/data-sources/[id]/schema/route.ts`
- Create: `src/app/api/admin/data-sources/[id]/schema/refresh/route.ts`

- [ ] **Step 1: Create the GET schema endpoint**

Create `src/app/api/data-sources/[id]/schema/route.ts`:

```ts
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { getSchema } from '@/lib/schema-cache';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;

  try {
    const schema = await getSchema(id);
    return Response.json(schema);
  } catch {
    return Response.json({ error: 'schema_fetch_failed' }, { status: 500 });
  }
}
```

- [ ] **Step 2: Create the admin schema refresh endpoint**

Create `src/app/api/admin/data-sources/[id]/schema/refresh/route.ts`:

```ts
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { invalidateSchema, getSchema } from '@/lib/schema-cache';

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;

  try {
    invalidateSchema(id);
    const schema = await getSchema(id);
    return Response.json(schema);
  } catch {
    return Response.json({ error: 'schema_fetch_failed' }, { status: 500 });
  }
}
```

- [ ] **Step 3: Verify TypeScript compiles cleanly for these files**

```bash
pnpm tsc --noEmit 2>&1 | grep -E "data-sources.*schema"
```

Expected: no errors on the new files (errors from other Task 1 changes are still expected)

- [ ] **Step 4: Commit**

```bash
git add src/app/api/data-sources/[id]/schema/route.ts src/app/api/admin/data-sources/[id]/schema/refresh/route.ts
git commit -m "feat: add schema introspection API endpoints for query builder dropdowns"
```

---

## Task 5: Rewrite BatchDbPoller

**Files:**
- Rewrite: `src/lib/batch-db-poller.ts`
- Rewrite: `tests/unit/batch-db-poller.test.ts`

- [ ] **Step 1: Write the new failing tests**

Replace the entire contents of `tests/unit/batch-db-poller.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: { getPool: vi.fn() },
}));

import { dataSourceManager } from '@/lib/data-source-manager';
import { BatchDbPoller, type TagBindingRow } from '@/lib/batch-db-poller';

const BUILDER_BINDING: TagBindingRow = {
  tagId: 'tag-1',
  dataSourceId: 'ds-1',
  queryMode: 'builder',
  queryBuilder: {
    table: 'sensor_readings',
    valueColumn: 'value',
    timeColumn: 'recorded_at',
    filterColumn: 'sensor_id',
    filterValue: 'TEMP-001',
  },
  queryText: null,
  transform: null,
};

const RAW_BINDING: TagBindingRow = {
  tagId: 'tag-raw',
  dataSourceId: 'ds-1',
  queryMode: 'raw',
  queryBuilder: null,
  queryText: "SELECT value FROM sensor_readings WHERE sensor_id = 'RAW-001' ORDER BY recorded_at DESC LIMIT 1",
  transform: null,
};

function makeClient(rows: unknown[]) {
  return {
    query: vi.fn()
      .mockResolvedValueOnce(undefined)  // BEGIN READ ONLY
      .mockResolvedValueOnce(undefined)  // SET LOCAL statement_timeout
      .mockResolvedValue({ rows }),
    release: vi.fn(),
  };
}

beforeEach(() => vi.clearAllMocks());

describe('BatchDbPoller (per-display)', () => {
  it('polls builder group and emits good update', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 42.5 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', value: 42.5, quality: 'good' }),
    );
  });

  it('emits error quality on builder group poll failure', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockRejectedValue(new Error('pool error'));

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', quality: 'error' }),
    );
  });

  it('two builder bindings on same (ds, table, columns) share one group and both emit', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([
        { filter_val: 'S1', value: 10 },
        { filter_val: 'S2', value: 20 },
      ])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([
      { ...BUILDER_BINDING, tagId: 'tag-a', queryBuilder: { ...BUILDER_BINDING.queryBuilder!, filterValue: 'S1' } },
      { ...BUILDER_BINDING, tagId: 'tag-b', queryBuilder: { ...BUILDER_BINDING.queryBuilder!, filterValue: 'S2' } },
    ], 5);

    expect(poller.activeGroupCount()).toBe(1);
    expect(dataSourceManager.getPool).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-a', value: 10 }));
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-b', value: 20 }));
  });

  it('polls raw binding and emits value from rows[0].value', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ value: 99 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([RAW_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-raw', value: 99, quality: 'good' }),
    );
  });

  it('emits error quality on raw binding poll failure', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockRejectedValue(new Error('db error'));

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([RAW_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-raw', quality: 'error' }),
    );
  });

  it('getBatchUpdate returns cached values', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 99 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 5);
    const batch = poller.getBatchUpdate(['tag-1']);

    expect(batch).toHaveLength(1);
    expect(batch[0].value).toBe(99);
  });

  it('stop() clears all groups and cache', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING, RAW_BINDING], 5);
    poller.stop();

    expect(poller.activeGroupCount()).toBe(0);
    expect(poller.activeRawCount()).toBe(0);
    expect(poller.getBatchUpdate(['tag-1', 'tag-raw'])).toHaveLength(0);
  });

  it('pollNow() triggers an immediate poll without requiring the timer', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 77 }])),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING], 60); // long interval
    emit.mockClear(); // clear the initial poll emit
    await poller.pollNow();

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', value: 77, quality: 'good' }),
    );
  });

  it('handles mixed builder + raw bindings in same display', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool)
      .mockResolvedValueOnce({ // builder group pool
        connect: vi.fn().mockResolvedValue(makeClient([{ filter_val: 'TEMP-001', value: 42 }])),
      } as any)
      .mockResolvedValueOnce({ // raw binding pool
        connect: vi.fn().mockResolvedValue(makeClient([{ value: 55 }])),
      } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay([BUILDER_BINDING, RAW_BINDING], 5);

    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-1', value: 42 }));
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-raw', value: 55 }));
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
pnpm test tests/unit/batch-db-poller.test.ts
```

Expected: FAIL — `queryMode`, `queryText`, `stop`, `pollNow`, `activeRawCount` don't exist yet

- [ ] **Step 3: Rewrite the BatchDbPoller**

Replace the entire contents of `src/lib/batch-db-poller.ts`:

```ts
import { evaluate } from 'mathjs';
import { dataSourceManager } from './data-source-manager';

export interface TagBindingRow {
  tagId: string;
  dataSourceId: string;
  queryMode: 'builder' | 'raw';
  queryBuilder: {
    table: string;
    valueColumn: string;
    timeColumn: string;
    filterColumn: string;
    filterValue: string;
  } | null;
  queryText: string | null;
  transform: { expression: string } | null;
}

export interface TagUpdate {
  tagId: string;
  value: unknown;
  timestamp: number;
  quality: 'good' | 'error';
}

interface BuilderGroup {
  dataSourceId: string;
  table: string;
  valueColumn: string;
  timeColumn: string;
  filterColumn: string;
  tags: Map<string, { filterValue: string; transform: { expression: string } | null }>;
}

interface RawBinding {
  tagId: string;
  dataSourceId: string;
  queryText: string;
}

export class BatchDbPoller {
  private builderGroups = new Map<string, BuilderGroup>();
  private rawBindings = new Map<string, RawBinding>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private cache = new Map<string, { value: unknown; timestamp: number; quality: 'good' | 'error' }>();

  constructor(private readonly emit: (update: TagUpdate) => void) {}

  async startForDisplay(bindings: TagBindingRow[], intervalSeconds: number): Promise<void> {
    for (const b of bindings) {
      if (b.queryMode === 'builder' && b.queryBuilder) {
        const qb = b.queryBuilder;
        const key = `${b.dataSourceId}:${qb.table}:${qb.filterColumn}:${qb.valueColumn}:${qb.timeColumn}`;
        if (!this.builderGroups.has(key)) {
          this.builderGroups.set(key, {
            dataSourceId: b.dataSourceId,
            table: qb.table,
            valueColumn: qb.valueColumn,
            timeColumn: qb.timeColumn,
            filterColumn: qb.filterColumn,
            tags: new Map(),
          });
        }
        this.builderGroups.get(key)!.tags.set(b.tagId, {
          filterValue: qb.filterValue,
          transform: b.transform,
        });
      } else if (b.queryMode === 'raw' && b.queryText) {
        this.rawBindings.set(b.tagId, {
          tagId: b.tagId,
          dataSourceId: b.dataSourceId,
          queryText: b.queryText,
        });
      }
    }

    const timer = setInterval(() => { void this.pollNow(); }, intervalSeconds * 1000);
    if (typeof (timer as NodeJS.Timer).unref === 'function') (timer as NodeJS.Timer).unref();
    this.timer = timer;

    await this.pollNow();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.builderGroups.clear();
    this.rawBindings.clear();
    this.cache.clear();
  }

  setInterval(intervalSeconds: number): void {
    if (this.timer) clearInterval(this.timer);
    const timer = setInterval(() => { void this.pollNow(); }, intervalSeconds * 1000);
    if (typeof (timer as NodeJS.Timer).unref === 'function') (timer as NodeJS.Timer).unref();
    this.timer = timer;
  }

  async pollNow(): Promise<void> {
    await Promise.all([
      ...[...this.builderGroups.entries()].map(([key, group]) => this.pollBuilderGroup(key, group)),
      ...[...this.rawBindings.values()].map((rb) => this.pollRawBinding(rb)),
    ]);
  }

  getBatchUpdate(tagIds: string[]): TagUpdate[] {
    return tagIds.flatMap((id) => {
      const c = this.cache.get(id);
      return c ? [{ tagId: id, ...c }] : [];
    });
  }

  activeGroupCount(): number {
    return this.builderGroups.size;
  }

  activeRawCount(): number {
    return this.rawBindings.size;
  }

  private async pollBuilderGroup(_key: string, group: BuilderGroup): Promise<void> {
    const tagEntries = [...group.tags.entries()];
    if (!tagEntries.length) return;

    const filterValues = tagEntries.map(([, t]) => t.filterValue);

    try {
      const pool = await dataSourceManager.getPool(group.dataSourceId);
      const client = await pool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        await client.query("SET LOCAL statement_timeout = '5000ms'");
        const result = await client.query(
          `SELECT DISTINCT ON (${group.filterColumn})
             ${group.filterColumn} AS filter_val,
             ${group.valueColumn} AS value
           FROM ${group.table}
           WHERE ${group.filterColumn} = ANY($1)
           ORDER BY ${group.filterColumn}, ${group.timeColumn} DESC`,
          [filterValues],
        );
        await client.query('COMMIT');

        for (const row of result.rows as Array<{ filter_val: string; value: unknown }>) {
          for (const [tagId, info] of group.tags) {
            if (info.filterValue !== row.filter_val) continue;
            let value: unknown = row.value;
            if (info.transform?.expression && typeof value === 'number') {
              try {
                const r = evaluate(info.transform.expression, { value });
                if (typeof r === 'number' && isFinite(r)) value = r;
              } catch { /* use raw */ }
            }
            const update: TagUpdate = { tagId, value, timestamp: Date.now(), quality: 'good' };
            this.cache.set(tagId, update);
            this.emit(update);
          }
        }
      } catch (innerErr) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        throw innerErr;
      } finally {
        client.release();
      }
    } catch {
      const ts = Date.now();
      for (const [tagId] of group.tags) {
        const update: TagUpdate = { tagId, value: null, timestamp: ts, quality: 'error' };
        this.cache.set(tagId, update);
        this.emit(update);
      }
    }
  }

  private async pollRawBinding(rb: RawBinding): Promise<void> {
    try {
      const pool = await dataSourceManager.getPool(rb.dataSourceId);
      const client = await pool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        await client.query("SET LOCAL statement_timeout = '5000ms'");
        const result = await client.query(rb.queryText);
        await client.query('COMMIT');

        const row = (result.rows as Array<{ value: unknown }>)[0];
        const value = row?.value ?? null;
        const update: TagUpdate = { tagId: rb.tagId, value, timestamp: Date.now(), quality: 'good' };
        this.cache.set(rb.tagId, update);
        this.emit(update);
      } catch (innerErr) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        throw innerErr;
      } finally {
        client.release();
      }
    } catch {
      const update: TagUpdate = { tagId: rb.tagId, value: null, timestamp: Date.now(), quality: 'error' };
      this.cache.set(rb.tagId, update);
      this.emit(update);
    }
  }
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
pnpm test tests/unit/batch-db-poller.test.ts
```

Expected: all 8 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/batch-db-poller.ts tests/unit/batch-db-poller.test.ts
git commit -m "feat: rewrite BatchDbPoller — per-display timer, raw SQL path, pollNow(), stop()"
```

---

## Task 6: server.ts — Per-Display Poller Registry

**Files:**
- Modify: `server.ts`

- [ ] **Step 1: Update imports**

At the top of `server.ts`, find the existing imports and make these changes:

Remove the `tagToDisplay` Map declaration (it will be gone).

The existing imports include `displays` and `tagBindings`. Add `refreshInterval` to the display select. No new imports needed — `BatchDbPoller` and `TagBindingRow` are already imported.

- [ ] **Step 2: Replace the global poller with a per-display registry**

Find the block starting at:
```ts
const poller = new BatchDbPoller((update) => {
```

Replace from that line through the end of `loadBindingsForDisplay` with:

```ts
  const pollers = new Map<string, BatchDbPoller>();
  // viewerIntervals: displayId → Map<socket.id, intervalSeconds>
  const viewerIntervals = new Map<string, Map<string, number>>();

  function effectiveInterval(displayId: string): number {
    const map = viewerIntervals.get(displayId);
    if (!map || map.size === 0) return 10;
    return Math.min(...map.values());
  }

  async function loadBindingsForDisplay(displayId: string): Promise<TagBindingRow[]> {
    const db = getDb();
    const tagRows = await db.select({ id: tagsTable.id }).from(tagsTable).where(eq(tagsTable.displayId, displayId));
    if (!tagRows.length) return [];
    const tagIds = tagRows.map((t) => t.id);
    const bindings = await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagIds));
    return bindings.map((b) => ({
      tagId: b.tagId,
      dataSourceId: b.dataSourceId,
      queryMode: (b.queryMode ?? 'builder') as 'builder' | 'raw',
      queryBuilder: b.queryBuilder as TagBindingRow['queryBuilder'],
      queryText: b.queryText ?? null,
      transform: b.transform as { expression: string } | null,
    }));
  }
```

- [ ] **Step 3: Update `cleanupDisplay`**

Find:
```ts
    function cleanupDisplay(displayId: string) {
      // Only stop polling if room is empty after this socket leaves
      const remaining = io.sockets.adapter.rooms.get(displayId)?.size ?? 0;
      if (remaining === 0) {
        poller.stopForDisplay(displayId);
        for (const [tagId, did] of tagToDisplay) {
          if (did === displayId) tagToDisplay.delete(tagId);
        }
      }
    }
```

Replace with:
```ts
    function cleanupDisplay(displayId: string) {
      const remaining = io.sockets.adapter.rooms.get(displayId)?.size ?? 0;
      if (remaining === 0) {
        pollers.get(displayId)?.stop();
        pollers.delete(displayId);
        viewerIntervals.delete(displayId);
      } else {
        // Remove this viewer's interval preference and adjust poller rate
        viewerIntervals.get(displayId)?.delete(socket.id);
        const poller = pollers.get(displayId);
        if (poller) poller.setInterval(effectiveInterval(displayId));
      }
    }
```

- [ ] **Step 4: Update the `subscribe` handler**

Find:
```ts
    socket.on('subscribe', async ({ displayId }: { displayId: string }) => {
```

The handler currently fetches only `{ id: displays.id }`. Update the display select to also fetch `refreshInterval`, and replace the poller calls:

Find this block inside the subscribe handler:
```ts
      const [display] = await db.select({ id: displays.id }).from(displays).where(eq(displays.id, displayId)).limit(1);
      if (!display) return socket.emit('error', { message: 'display not found' });
```

Replace with:
```ts
      const [display] = await db
        .select({ id: displays.id, refreshInterval: displays.refreshInterval })
        .from(displays)
        .where(eq(displays.id, displayId))
        .limit(1);
      if (!display) return socket.emit('error', { message: 'display not found' });
```

Then find:
```ts
      try {
        const bindings = await loadBindingsForDisplay(displayId);
        if (bindings.length) {
          await poller.startForDisplay(displayId, bindings);
          for (const b of bindings) tagToDisplay.set(b.tagId, displayId);
          const tagIds = bindings.map((b) => b.tagId);
          const batch = poller.getBatchUpdate(tagIds);
          if (batch.length) socket.emit('batch_update', { updates: batch });
        }
      } catch (err) {
        logger.error({ err, displayId }, 'subscribe failed');
        socket.emit('error', { message: 'subscribe failed' });
      }
```

Replace with:
```ts
      // Register this viewer's interval preference (use display default)
      if (!viewerIntervals.has(displayId)) viewerIntervals.set(displayId, new Map());
      viewerIntervals.get(displayId)!.set(socket.id, display.refreshInterval);

      try {
        const bindings = await loadBindingsForDisplay(displayId);
        if (bindings.length) {
          if (!pollers.has(displayId)) {
            const poller = new BatchDbPoller((update) => {
              io.to(displayId).emit('tag_update', update);
            });
            await poller.startForDisplay(bindings, effectiveInterval(displayId));
            pollers.set(displayId, poller);
          } else {
            // Adjust interval in case new viewer has a faster preference
            pollers.get(displayId)!.setInterval(effectiveInterval(displayId));
          }
          const tagIds = bindings.map((b) => b.tagId);
          const batch = pollers.get(displayId)!.getBatchUpdate(tagIds);
          if (batch.length) socket.emit('batch_update', { updates: batch });
        }
      } catch (err) {
        logger.error({ err, displayId }, 'subscribe failed');
        socket.emit('error', { message: 'subscribe failed' });
      }
```

- [ ] **Step 5: Add new WebSocket handlers**

After the `socket.on('unsubscribe', ...)` handler, add:

```ts
    socket.on('setRefreshInterval', ({ displayId, interval }: { displayId: string; interval: number }) => {
      if (!displayId || typeof interval !== 'number') return;
      const clampedInterval = Math.max(1, Math.min(3600, interval));
      const map = viewerIntervals.get(displayId);
      if (!map) return;
      if (interval === 0) {
        map.delete(socket.id);
      } else {
        map.set(socket.id, clampedInterval);
      }
      const poller = pollers.get(displayId);
      if (poller && map.size > 0) poller.setInterval(effectiveInterval(displayId));
      else if (poller && map.size === 0) poller.setInterval(60); // no active viewers, slow down
    });

    socket.on('refreshNow', ({ displayId }: { displayId: string }) => {
      if (!displayId) return;
      const poller = pollers.get(displayId);
      if (poller) void poller.pollNow();
    });
```

- [ ] **Step 6: Verify TypeScript compiles for server.ts**

```bash
pnpm tsc --noEmit 2>&1 | grep "server.ts"
```

Expected: no errors on `server.ts`

- [ ] **Step 7: Commit**

```bash
git add server.ts
git commit -m "feat: replace global BatchDbPoller singleton with per-display registry, add setRefreshInterval + refreshNow WS handlers"
```

---

## Task 7: Binding API Updates

**Files:**
- Modify: `src/app/api/tags/[id]/binding/route.ts`
- Modify: `src/app/api/displays/[id]/tags/route.ts`
- Modify: `src/lib/canvas/db-to-flow.ts`

- [ ] **Step 1: Update the binding PUT route**

Replace the entire contents of `src/app/api/tags/[id]/binding/route.ts`:

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tags, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { validateRawQuery } from '@/lib/query-validation';

const identifier = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]*$/).min(1).max(128);

const BuilderConfig = z.object({
  table: identifier,
  valueColumn: identifier,
  timeColumn: identifier,
  filterColumn: identifier,
  filterValue: z.string().min(1).max(500),
});

const BindingBody = z.discriminatedUnion('queryMode', [
  z.object({
    queryMode: z.literal('builder'),
    dataSourceId: z.string().uuid(),
    queryBuilder: BuilderConfig,
    transform: z.object({ expression: z.string().min(1) }).nullable().optional(),
    unitConfig: z.object({
      category: z.string().min(1),
      detail: z.string().min(1),
      decimals: z.number().int().min(0).max(6).optional(),
      prefix: z.string().max(20).optional(),
      suffix: z.string().max(20).optional(),
    }).nullable().optional(),
    enumMap: z.record(z.string(), z.string()).nullable().optional(),
  }),
  z.object({
    queryMode: z.literal('raw'),
    dataSourceId: z.string().uuid(),
    queryText: z.string().min(1),
    transform: z.object({ expression: z.string().min(1) }).nullable().optional(),
    unitConfig: z.object({
      category: z.string().min(1),
      detail: z.string().min(1),
      decimals: z.number().int().min(0).max(6).optional(),
      prefix: z.string().max(20).optional(),
      suffix: z.string().max(20).optional(),
    }).nullable().optional(),
    enumMap: z.record(z.string(), z.string()).nullable().optional(),
  }),
]);

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id: tagId } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = BindingBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  // Raw mode requires admin role
  if (parsed.data.queryMode === 'raw' && !hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  // Server-side raw SQL validation
  if (parsed.data.queryMode === 'raw') {
    const validation = validateRawQuery(parsed.data.queryText);
    if (!validation.valid) {
      return Response.json({ error: 'invalid_query', message: validation.error }, { status: 400 });
    }
  }

  const db = getDb();
  const [tagRow] = await db.select({ id: tags.id }).from(tags).where(eq(tags.id, tagId)).limit(1);
  if (!tagRow) return Response.json({ error: 'not_found' }, { status: 404 });

  const isBuilder = parsed.data.queryMode === 'builder';
  const values = {
    tagId,
    dataSourceId: parsed.data.dataSourceId,
    queryMode: parsed.data.queryMode,
    queryBuilder: isBuilder ? (parsed.data as { queryBuilder: object }).queryBuilder : null,
    queryText: !isBuilder ? (parsed.data as { queryText: string }).queryText : null,
    transform: parsed.data.transform ?? null,
    unitConfig: parsed.data.unitConfig ?? null,
    enumMap: parsed.data.enumMap ?? null,
  };

  const [result] = await db
    .insert(tagBindings)
    .values(values)
    .onConflictDoUpdate({ target: tagBindings.tagId, set: values })
    .returning();

  return Response.json(result);
}
```

- [ ] **Step 2: Update the bulk tags route**

In `src/app/api/displays/[id]/tags/route.ts`, find the `QueryBuilderSchema` and the line that returns `pollInterval`. Remove `pollInterval` from the schema and from the returned binding object.

Find:
```ts
const QueryBuilderSchema = z.object({
```
and the full schema object it defines — remove `pollInterval: z.number().int().min(1),` from it.

Find:
```ts
            pollInterval: t.binding!.pollInterval,
```
and delete that line.

- [ ] **Step 3: Update db-to-flow.ts binding type**

In `src/lib/canvas/db-to-flow.ts`, find the binding type definition (around line 80–95). It currently has `pollInterval: number`. Replace with:

```ts
    queryMode: 'builder' | 'raw';
    queryText: string | null;
```

Also find where `pollInterval` is used in the mapping (around line 90 where the binding object is constructed) and replace `pollInterval: tag.binding.pollInterval` with:
```ts
    queryMode: (tag.binding.queryMode ?? 'builder') as 'builder' | 'raw',
    queryText: tag.binding.queryText ?? null,
```

- [ ] **Step 4: Check TypeScript compiles for these files**

```bash
pnpm tsc --noEmit 2>&1 | grep -E "binding|db-to-flow|tags/route"
```

Expected: errors should now be reduced — remaining errors are in `DiagramCanvas.tsx` and `TagConfigPanel.tsx` (fixed in later tasks)

- [ ] **Step 5: Commit**

```bash
git add src/app/api/tags/[id]/binding/route.ts src/app/api/displays/[id]/tags/route.ts src/lib/canvas/db-to-flow.ts
git commit -m "feat: update binding API — remove pollInterval, add queryMode/queryText, admin guard for raw mode"
```

---

## Task 8: Test Query API — Raw SQL Branch

**Files:**
- Modify: `src/app/api/tags/test/route.ts`
- Modify: `src/app/api/tags/[id]/test/route.ts`

- [ ] **Step 1: Update POST /api/tags/test**

Replace the entire contents of `src/app/api/tags/test/route.ts`:

```ts
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';
import { validateRawQuery } from '@/lib/query-validation';

const identifier = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]*$/).min(1).max(128);

const Body = z.discriminatedUnion('queryMode', [
  z.object({
    queryMode: z.literal('builder'),
    dataSourceId: z.string().uuid(),
    queryBuilder: z.object({
      table: identifier,
      valueColumn: identifier,
      timeColumn: identifier,
      filterColumn: identifier,
      filterValue: z.string(),
    }),
    transform: z.object({ expression: z.string() }).nullable().optional(),
  }),
  z.object({
    queryMode: z.literal('raw'),
    dataSourceId: z.string().uuid(),
    queryText: z.string().min(1),
  }),
]);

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

  if (parsed.data.queryMode === 'raw' && !hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  let client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>; release: () => void } | null = null;
  try {
    const pool = await dataSourceManager.getPool(parsed.data.dataSourceId);
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '3000ms'");

    let value: unknown = null;
    let timestamp: unknown = null;

    if (parsed.data.queryMode === 'builder') {
      const qb = parsed.data.queryBuilder;
      const result = await client.query(
        `SELECT ${qb.valueColumn} AS value, ${qb.timeColumn} AS ts FROM ${qb.table} WHERE ${qb.filterColumn} = $1 ORDER BY ${qb.timeColumn} DESC LIMIT 1`,
        [qb.filterValue],
      );
      const row = (result.rows as Array<{ value: unknown; ts: unknown }>)[0];
      value = row?.value ?? null;
      timestamp = row?.ts ?? null;
    } else {
      const validation = validateRawQuery(parsed.data.queryText);
      if (!validation.valid) {
        return Response.json({ error: 'invalid_query', message: validation.error }, { status: 400 });
      }
      const result = await client.query(parsed.data.queryText);
      const row = (result.rows as Array<{ value: unknown }>)[0];
      value = row?.value ?? null;
    }

    return Response.json({ value, timestamp });
  } catch {
    return Response.json({ error: 'query_failed' }, { status: 500 });
  } finally {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  }
}
```

- [ ] **Step 2: Update POST /api/tags/[id]/test**

In `src/app/api/tags/[id]/test/route.ts`, find the block where `qb` is cast and the query is executed. After `const qb = ...`, add handling for raw mode:

Replace from `const qb = binding.queryBuilder as {` through the end of the try block with:

```ts
  const queryMode = (binding.queryMode ?? 'builder') as 'builder' | 'raw';

  let client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>; release: () => void } | null = null;
  try {
    const pool = await dataSourceManager.getPool(binding.dataSourceId);
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '3000ms'");

    let value: unknown = null;
    let timestamp: unknown = null;

    if (queryMode === 'builder') {
      const qb = binding.queryBuilder as {
        table: string;
        valueColumn: string;
        timeColumn: string;
        filterColumn: string;
        filterValue: string;
      };
      const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;
      if (![qb.table, qb.valueColumn, qb.timeColumn, qb.filterColumn].every((s) => IDENT_RE.test(s))) {
        return Response.json({ error: 'invalid_query_config' }, { status: 400 });
      }
      const result = await client.query(
        `SELECT ${qb.valueColumn} AS value, ${qb.timeColumn} AS ts FROM ${qb.table} WHERE ${qb.filterColumn} = $1 ORDER BY ${qb.timeColumn} DESC LIMIT 1`,
        [qb.filterValue],
      );
      const row = (result.rows as Array<{ value: unknown; ts: unknown }>)[0];
      value = row?.value ?? null;
      timestamp = row?.ts ?? null;
    } else {
      const queryText = binding.queryText as string;
      const result = await client.query(queryText);
      const row = (result.rows as Array<{ value: unknown }>)[0];
      value = row?.value ?? null;
    }

    return Response.json({ value, timestamp });
  } catch {
    return Response.json({ error: 'query_failed' }, { status: 500 });
  } finally {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  }
```

- [ ] **Step 3: Commit**

```bash
git add src/app/api/tags/test/route.ts src/app/api/tags/[id]/test/route.ts
git commit -m "feat: add raw SQL branch to test query API endpoints"
```

---

## Task 9: Display API — refreshInterval

**Files:**
- Modify: `src/app/api/displays/[id]/route.ts`

- [ ] **Step 1: Add refreshInterval to the PUT body schema**

In `src/app/api/displays/[id]/route.ts`, find:
```ts
const UpdateBody = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  displayGroup: z.string().max(255).optional(),
  sortOrder: z.number().int().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
  canvasWidth: z.number().int().min(100).max(10000).optional(),
  canvasHeight: z.number().int().min(100).max(10000).optional(),
});
```

Add `refreshInterval` to the schema:
```ts
  refreshInterval: z.number().int().min(1).max(3600).optional(),
```

- [ ] **Step 2: Include refreshInterval in the update payload**

Find:
```ts
    const { canvasWidth, canvasHeight, ...rest } = parsed.data;
    const updatePayload = {
      ...rest,
      ...(canvasWidth !== undefined && { diagramWidth: canvasWidth }),
      ...(canvasHeight !== undefined && { diagramHeight: canvasHeight }),
      updatedBy: session.user.id,
      updatedAt: new Date(),
    };
```

Replace with:
```ts
    const { canvasWidth, canvasHeight, refreshInterval, ...rest } = parsed.data;
    const updatePayload = {
      ...rest,
      ...(canvasWidth !== undefined && { diagramWidth: canvasWidth }),
      ...(canvasHeight !== undefined && { diagramHeight: canvasHeight }),
      ...(refreshInterval !== undefined && { refreshInterval }),
      updatedBy: session.user.id,
      updatedAt: new Date(),
    };
```

- [ ] **Step 3: Commit**

```bash
git add src/app/api/displays/[id]/route.ts
git commit -m "feat: add refreshInterval to display PUT API"
```

---

## Task 10: TagConfigPanel — Schema-Driven Dropdowns + Query Preview

**Files:**
- Modify: `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx`

This task replaces the five manual text inputs for the query builder with schema-driven dropdowns and adds a generated query preview. It does not yet touch the raw SQL mode (that's Task 11).

- [ ] **Step 1: Add schema state and fetch**

In `TagConfigPanel.tsx`, find the existing state declarations (the block of `useState` calls at the top of the component). Add:

```ts
  const [schemaInfo, setSchemaInfo] = useState<{ tables: Record<string, Array<{ name: string; type: string }>> } | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
```

After the existing `useEffect` that fetches data sources, add a new `useEffect` that fetches schema when dataSourceId changes:

```ts
  useEffect(() => {
    const dsId = data.binding?.dataSourceId;
    if (!dsId) { setSchemaInfo(null); return; }
    setSchemaLoading(true);
    fetch(`/api/data-sources/${dsId}/schema`)
      .then((r) => r.ok ? r.json() : null)
      .then((s) => { setSchemaInfo(s); })
      .catch(() => { setSchemaInfo(null); })
      .finally(() => setSchemaLoading(false));
  }, [data.binding?.dataSourceId]);
```

- [ ] **Step 2: Replace text inputs with dropdowns**

Find the current query builder inputs block:

```tsx
            {(['table', 'valueColumn', 'timeColumn', 'filterColumn', 'filterValue'] as const).map((field) => (
              <label key={field} className="block">
                <span className="text-gray-500">{field}</span>
                <input className="mt-0.5 w-full rounded border px-2 py-1"
                  value={qb[field] ?? ''}
                  onChange={(e) => updateQb(field, e.target.value)} />
              </label>
            ))}
```

Replace with:

```tsx
            {/* Table dropdown */}
            <label className="block">
              <span className="text-gray-500">Table</span>
              <select
                className="mt-0.5 w-full rounded border px-2 py-1 disabled:opacity-50"
                value={qb.table ?? ''}
                disabled={schemaLoading || !schemaInfo}
                onChange={(e) => updateQb('table', e.target.value)}>
                <option value="">{schemaLoading ? 'Loading…' : '— select —'}</option>
                {schemaInfo && Object.keys(schemaInfo.tables).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>

            {/* Column dropdowns — populated from selected table */}
            {(['valueColumn', 'timeColumn', 'filterColumn'] as const).map((field) => {
              const label = { valueColumn: 'Value column', timeColumn: 'Time column', filterColumn: 'Filter column' }[field];
              const cols = (qb.table && schemaInfo?.tables[qb.table]) ?? [];
              return (
                <label key={field} className="block">
                  <span className="text-gray-500">{label}</span>
                  <select
                    className="mt-0.5 w-full rounded border px-2 py-1 disabled:opacity-50"
                    value={qb[field] ?? ''}
                    disabled={!qb.table || cols.length === 0}
                    onChange={(e) => updateQb(field, e.target.value)}>
                    <option value="">— select —</option>
                    {cols.map((c) => (
                      <option key={c.name} value={c.name}>{c.name} ({c.type})</option>
                    ))}
                  </select>
                </label>
              );
            })}

            {/* Filter value — free-form text input */}
            <label className="block">
              <span className="text-gray-500">Filter value</span>
              <input className="mt-0.5 w-full rounded border px-2 py-1"
                placeholder="e.g. TEMP-AHU-01"
                value={qb.filterValue ?? ''}
                onChange={(e) => updateQb('filterValue', e.target.value)} />
            </label>

            {/* Generated query preview */}
            {qb.table && qb.valueColumn && qb.filterColumn && qb.timeColumn ? (
              <div className="rounded bg-gray-50 border p-2">
                <pre className="text-[10px] text-gray-600 whitespace-pre-wrap font-mono">{
                  `SELECT ${qb.valueColumn} FROM ${qb.table}\nWHERE ${qb.filterColumn} = $1\nORDER BY ${qb.timeColumn} DESC LIMIT 1`
                }</pre>
              </div>
            ) : (
              <p className="text-[10px] text-gray-400 italic">Select table and columns to preview query</p>
            )}
```

- [ ] **Step 3: Remove the old poll interval input**

Find and delete:
```tsx
            <label className="block">
              <span className="text-gray-500">Poll interval (s)</span>
              <input type="number" min={1} className="mt-0.5 w-20 rounded border px-2 py-1"
                value={data.binding?.pollInterval ?? 5}
                onChange={(e) => updateBinding({ pollInterval: Number(e.target.value) })} />
            </label>
```

- [ ] **Step 4: Fix the default binding initializer**

Find:
```ts
      dataSourceId: '',
      queryBuilder: { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' },
```

This is inside a function that builds a default binding. Remove `pollInterval: 5` if it appears here (check line ~123 of the original file).

- [ ] **Step 5: Fix TypeScript errors in this file**

Run:
```bash
pnpm tsc --noEmit 2>&1 | grep "TagConfigPanel"
```

The most likely remaining error is `pollInterval` in the default binding initializer. Remove any remaining references.

- [ ] **Step 6: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx
git commit -m "feat: replace query builder text inputs with schema-driven dropdowns and generated query preview"
```

---

## Task 11: TagConfigPanel — Raw SQL Admin Mode

**Files:**
- Modify: `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx`

This task adds the admin-only raw SQL textarea and mode toggle.

- [ ] **Step 1: Thread `userRole` prop to TagConfigPanel**

`TagConfigPanel` is rendered by `PropertyPanel`, which is rendered by `DiagramCanvas`. `DiagramCanvas` already receives `userRole: string` as a prop.

**In `PropertyPanel.tsx`**, update the interface and component:

```ts
interface PropertyPanelProps {
  selectedNode: Node | null;
  selectedEdge: Edge | null;
  userRole: string;   // add this
}

export function PropertyPanel({ selectedNode, selectedEdge, userRole }: PropertyPanelProps) {
  if (selectedNode?.type === 'tag') {
    return <TagConfigPanel node={selectedNode as unknown as Node} userRole={userRole} />;
  }
  // ... rest unchanged
}
```

**In `DiagramCanvas.tsx`**, find where `<PropertyPanel` is rendered and add `userRole={userRole}`.

**In `TagConfigPanel.tsx`**, update the signature:

```ts
export function TagConfigPanel({ node, userRole }: { node: Node; userRole: string }) {
```

**Add raw SQL state** after the existing state declarations:

```ts
  const [queryMode, setQueryModeState] = useState<'builder' | 'raw'>(
    (data.binding?.queryMode ?? 'builder') as 'builder' | 'raw'
  );
```

- [ ] **Step 2: Add mode toggle and raw SQL textarea**

Find the "Data Binding" section heading inside the component. Just before the table dropdown added in Task 10, add the mode toggle (visible only to admins):

```tsx
            {userRole === 'admin' && (
              <div className="flex gap-1 mb-2">
                <button
                  onClick={() => setQueryModeState('builder')}
                  className={`rounded px-2 py-0.5 text-xs border ${queryMode === 'builder' ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>
                  Builder
                </button>
                <button
                  onClick={() => setQueryModeState('raw')}
                  className={`rounded px-2 py-0.5 text-xs border ${queryMode === 'raw' ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>
                  Raw SQL
                </button>
              </div>
            )}
```

Then wrap the entire dropdowns + preview block from Task 10 in `{queryMode === 'builder' && (`:

```tsx
            {queryMode === 'builder' && (
              <>
                {/* Table dropdown */}
                ...
                {/* Generated query preview */}
                ...
              </>
            )}
```

After the closing `)}` of the builder block, add the raw SQL block:

```tsx
            {queryMode === 'raw' && (
              <div className="space-y-1">
                <textarea
                  className="mt-0.5 w-full rounded border px-2 py-1 font-mono text-xs"
                  rows={5}
                  placeholder={`SELECT value FROM sensor_readings\nWHERE sensor_id = 'TEMP-AHU-01'\nORDER BY ts DESC LIMIT 1`}
                  value={data.binding?.queryText ?? ''}
                  onChange={(e) => updateBinding({ queryText: e.target.value })}
                />
                <p className="text-[10px] text-gray-400">Alias your value column as <code>value</code></p>
              </div>
            )}
```

- [ ] **Step 3: Sync queryMode to binding when it changes**

When the user switches mode, update the binding's `queryMode` field. Find the `setQueryModeState` calls above and extend them to also call `updateBinding`:

```tsx
                <button
                  onClick={() => { setQueryModeState('builder'); updateBinding({ queryMode: 'builder' }); }}
                  ...>
                  Builder
                </button>
                <button
                  onClick={() => { setQueryModeState('raw'); updateBinding({ queryMode: 'raw' }); }}
                  ...>
                  Raw SQL
                </button>
```

- [ ] **Step 4: Update the binding save to include queryMode and queryText**

Find the function that saves the binding (calls `PUT /api/tags/[id]/binding`). It currently sends `queryBuilder` and friends. Update it to include `queryMode` and conditionally include `queryText` vs `queryBuilder`.

Look for the `fetch('/api/tags/...')` call and ensure the body now includes:
```ts
queryMode: data.binding.queryMode ?? 'builder',
...(data.binding.queryMode === 'raw'
  ? { queryText: data.binding.queryText }
  : { queryBuilder: data.binding.queryBuilder }),
```

- [ ] **Step 5: Update the TagNodeData type in db-to-flow.ts for queryMode and queryText on binding**

`db-to-flow.ts` was already updated in Task 7. Verify `TagConfigPanel.tsx` now references `data.binding?.queryMode` and `data.binding?.queryText` without TypeScript errors:

```bash
pnpm tsc --noEmit 2>&1 | grep "TagConfigPanel"
```

Expected: no errors

- [ ] **Step 6: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx
git add src/app/displays/[slug]/canvas/PropertyPanel.tsx
git commit -m "feat: add admin raw SQL mode toggle and textarea to TagConfigPanel"
```

---

## Task 12: DiagramCanvas + DisplaySettingsPanel — Refresh Interval

**Files:**
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`
- Modify: `src/app/displays/[slug]/canvas/DisplaySettingsPanel.tsx`

- [ ] **Step 1: Add refreshInterval to the data chain**

**In `DisplayViewer.tsx`**, add `refreshInterval` to the `DisplayData` interface:
```ts
interface DisplayData {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  diagramWidth: number | null;
  diagramHeight: number | null;
  refreshInterval: number;   // add this
  status: string;
}
```

And pass it to `DiagramCanvas`:
```tsx
<DiagramCanvas
  displayId={display.id}
  ...existing props...
  refreshInterval={display.refreshInterval ?? 10}
  userRole={userRole}
/>
```

**In `DiagramCanvas.tsx`**, add `refreshInterval: number` to the props interface (it already has `canvasWidth`, `canvasHeight`, `userRole` — add `refreshInterval` alongside them) and to the destructured props.

Add state for the viewer's session interval:
```ts
  const [viewerInterval, setViewerInterval] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem(`refresh-interval:${displayId}`);
      return stored ? parseInt(stored, 10) : refreshInterval;
    }
    return refreshInterval;
  });
```

- [ ] **Step 2: Move socket to a ref so it's accessible in JSX**

The socket is currently created as `const socket = io(...)` inside a `useEffect`, making it inaccessible in the render scope. Add a ref at the top of the component (with the other refs/state):

```ts
  const socketRef = useRef<ReturnType<typeof io> | null>(null);
```

Inside the existing `useEffect` (around line 381), change:
```ts
    const socket = io({ path: '/api/realtime' });
```
to:
```ts
    const socket = io({ path: '/api/realtime' });
    socketRef.current = socket;
```

The rest of the `useEffect` continues to use the local `socket` variable — no other changes inside the effect.

- [ ] **Step 3: Pass refreshInterval to the subscribe message**

Inside the same `useEffect`, find:
```ts
    socket.emit('subscribe', { displayId });
```

Replace with:
```ts
    socket.emit('subscribe', { displayId, refreshInterval: viewerInterval });
```

- [ ] **Step 4: Add the refresh interval toolbar UI**

After the existing `<EditorToolbar ...>` JSX in the render, add a new absolutely-positioned bar at the top-right:

```tsx
      <div className="absolute top-3 right-3 z-50 flex items-center gap-2 rounded-lg border bg-white px-3 py-1.5 shadow-sm text-xs text-gray-700">
        <span>Refresh:</span>
        <select
          className="rounded border px-1 py-0.5 text-xs"
          value={String(viewerInterval)}
          onChange={(e) => {
            const val = parseInt(e.target.value, 10);
            setViewerInterval(val);
            if (typeof window !== 'undefined') {
              sessionStorage.setItem(`refresh-interval:${displayId}`, String(val));
            }
            socketRef.current?.emit('setRefreshInterval', { displayId, interval: val });
          }}>
          <option value="1">1s</option>
          <option value="5">5s</option>
          <option value="10">10s</option>
          <option value="30">30s</option>
          <option value="60">1m</option>
          <option value="300">5m</option>
          <option value="0">Off</option>
        </select>
        <button
          className="rounded border px-2 py-0.5 hover:bg-gray-50"
          title="Refresh now"
          onClick={() => socketRef.current?.emit('refreshNow', { displayId })}>
          ↺
        </button>
      </div>
```

- [ ] **Step 4: Add refreshInterval to DisplaySettingsPanel**

In `DisplaySettingsPanel.tsx`, add `refreshInterval` and `onSaved` callback:

Add to `DisplaySettingsPanelProps`:
```ts
  refreshInterval: number;
  onSaved: (updates: { name: string; description: string; canvasWidth: number; canvasHeight: number; refreshInterval: number }) => void;
```

Add state:
```ts
  const [interval, setIntervalVal] = useState(String(refreshInterval));
```

Add form field (after canvas height input):
```tsx
        <div className="space-y-1">
          <label className="text-xs text-gray-500">Default refresh interval (s)</label>
          <input
            type="number"
            min={1}
            max={3600}
            value={interval}
            onChange={(e) => setIntervalVal(e.target.value)}
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
```

Include `refreshInterval` in the save body inside `handleSave`:
```ts
      body: JSON.stringify({ name, description: desc || undefined, canvasWidth: w, canvasHeight: h, refreshInterval: parseInt(interval, 10) }),
```

And in the `onSaved` call:
```ts
      onSaved({ name, description: desc, canvasWidth: w, canvasHeight: h, refreshInterval: parseInt(interval, 10) });
```

- [ ] **Step 5: Wire up DisplaySettingsPanel in DiagramCanvas**

Find where `<DisplaySettingsPanel` is rendered (around line 499). Add `refreshInterval={refreshInterval}` (the prop passed from `DisplayViewer`) and update the `onSaved` handler signature to include `refreshInterval` (but the internal state update for it is a no-op for now — the source of truth is the server after save).

- [ ] **Step 6: TypeScript check**

```bash
pnpm tsc --noEmit 2>&1 | grep -E "DiagramCanvas|DisplaySettings"
```

Expected: no errors

- [ ] **Step 7: Commit**

```bash
git add src/app/displays/[slug]/canvas/DiagramCanvas.tsx src/app/displays/[slug]/canvas/DisplaySettingsPanel.tsx
git commit -m "feat: add refresh interval dropdown and manual refresh button to display toolbar"
```

---

## Task 13: Run Full Test Suite + Fix Remaining Errors

**Files:** whatever is still broken

- [ ] **Step 1: Run the full test suite**

```bash
pnpm test
```

Expected: all tests pass. If any fail, the most likely causes are:
- `tags-api.test.ts` expecting `pollInterval` in binding responses — remove those assertions
- `batch-db-poller.test.ts` — should already be fixed in Task 5
- `migrations.test.ts` — should pass once migrations were generated in Task 1

- [ ] **Step 2: Fix any test failures**

For tests that assert on binding shape and include `pollInterval`, remove those assertions. For tests that call `startForDisplay(displayId, bindings)` with three arguments, update to `startForDisplay(bindings, interval)`.

- [ ] **Step 3: TypeScript full check**

```bash
pnpm tsc --noEmit
```

Expected: zero errors

- [ ] **Step 4: Commit any test fixes**

```bash
git add -p  # stage only test/type fixes
git commit -m "fix: update tests for pollInterval removal and new BatchDbPoller API"
```

---

## Task 14: Operational Documentation

**Files:**
- Modify: `docs/operations.md`

- [ ] **Step 1: Add scada_reader role section**

Open `docs/operations.md` and add a new section (near the top-level database setup section if one exists, otherwise append):

```markdown
## Read-Only PostgreSQL Role (`scada_reader`)

The SCADA display server connects to the process database using `PROCESS_DATABASE_URL`. For production deployments, configure this connection to use a read-only role. The application already enforces `BEGIN READ ONLY` and `statement_timeout` at the session level; the `scada_reader` role adds a second layer at the database level.

Run once, as a database superuser, against your process database:

```sql
CREATE ROLE scada_reader LOGIN PASSWORD 'choose-a-strong-password';
GRANT CONNECT ON DATABASE your_process_db TO scada_reader;
GRANT USAGE ON SCHEMA public TO scada_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO scada_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO scada_reader;
ALTER ROLE scada_reader SET statement_timeout = '5s';
```

Then set `PROCESS_DATABASE_URL` to use `scada_reader` credentials:

```
PROCESS_DATABASE_URL=postgres://scada_reader:choose-a-strong-password@host:5432/your_process_db
```

With this role, even a query that bypasses application-level validation cannot write data — the database will refuse it.
```

- [ ] **Step 2: Commit**

```bash
git add docs/operations.md
git commit -m "docs: add scada_reader PostgreSQL role setup to operations guide"
```

# Phase 6: Stale Detection + Connection Health — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tags show a stale indicator when the sensor's last measurement is older than `max_age_minutes`; the WebSocket reconnects seamlessly with visible status.

**Architecture:** Client-side-only stale detection — `BatchDbPoller` now returns the sensor's `timeColumn` timestamp alongside each value; the client stores it as `liveTimestamp` and a per-tag `setInterval` checks freshness. Reconnection config and connection status live entirely in `DiagramCanvas`. No server-side stale push.

**Tech Stack:** Next.js, Drizzle ORM, Socket.io, React, Tailwind CSS, Vitest

---

## File Map

| File | Change |
|------|--------|
| `src/lib/db/schema.ts` | Add `maxAgeMinutes` column to `tagBindings` |
| `drizzle/0008_stale_detection.sql` | Migration: `ALTER TABLE … ADD COLUMN max_age_minutes integer` |
| `tests/integration/migrations.test.ts` | Add Phase 6 migration assertion |
| `src/lib/batch-db-poller.ts` | Select `timeColumn AS ts`; emit sensor timestamp for builder mode |
| `tests/unit/batch-db-poller.test.ts` | Add sensor-timestamp assertions |
| `src/app/api/displays/[id]/tags/route.ts` | Accept + save `maxAgeMinutes` in PUT |
| `tests/integration/tags-api.test.ts` | Add `maxAgeMinutes` GET/PUT assertions |
| `src/lib/format-age.ts` | New: `formatAge(ms)` pure helper |
| `tests/unit/format-age.test.ts` | New: unit tests for `formatAge` |
| `src/lib/canvas/db-to-flow.ts` | Add `liveTimestamp`, `maxAgeMinutes` to `TagNodeData`; update `dbTagToNode` |
| `tests/unit/canvas/db-to-flow.test.ts` | Add `maxAgeMinutes` resolution assertions |
| `src/app/displays/[slug]/canvas/nodes/TagNode.tsx` | Stale check interval + stale rendering branch |
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Reconnection config, socketStatus, re-subscribe on connect, store liveTimestamp, ConnectionStatus |
| `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx` | Stale after (min) input; show `Rows: N — Value: X` in test result |
| `src/app/api/tags/test/route.ts` | Add `rowCount` to response |
| `src/app/api/tags/[id]/test/route.ts` | Add `rowCount` to response |

---

## Task 1: DB Migration — add `max_age_minutes`

**Files:**
- Modify: `src/lib/db/schema.ts`
- Create: `drizzle/0008_stale_detection.sql`
- Modify: `tests/integration/migrations.test.ts`

- [ ] **Step 1: Write the failing migration test**

Add to `tests/integration/migrations.test.ts`:

```ts
describe('Phase 6 schema changes', () => {
  it('tag_bindings has max_age_minutes column', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'scada_app' AND table_name = 'tag_bindings'
      ORDER BY column_name
    `);
    expect(rows.map((r) => r.column_name)).toContain('max_age_minutes');
  });
});
```

- [ ] **Step 2: Run test to confirm it fails**

```bash
pnpm test tests/integration/migrations.test.ts
```

Expected: FAIL — `max_age_minutes` not found in columns.

- [ ] **Step 3: Write the migration SQL**

Create `drizzle/0008_stale_detection.sql`:

```sql
ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "max_age_minutes" integer;
```

- [ ] **Step 4: Update the Drizzle schema**

In `src/lib/db/schema.ts`, inside the `tagBindings` table definition, add after `enumMap`:

```ts
maxAgeMinutes: integer('max_age_minutes'),
```

- [ ] **Step 5: Run the migration test**

```bash
pnpm test tests/integration/migrations.test.ts
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add drizzle/0008_stale_detection.sql src/lib/db/schema.ts tests/integration/migrations.test.ts
git commit -m "feat: add max_age_minutes column to tag_bindings"
```

---

## Task 2: BatchDbPoller — emit sensor timestamp

**Files:**
- Modify: `src/lib/batch-db-poller.ts`
- Modify: `tests/unit/batch-db-poller.test.ts`

- [ ] **Step 1: Write the failing sensor-timestamp test**

Add to `tests/unit/batch-db-poller.test.ts`, inside `describe('BatchDbPoller (per-display)')`:

```ts
it('builder update timestamp matches sensor row.ts (Date)', async () => {
  const sensorDate = new Date('2025-06-01T10:00:00Z');
  const emit = vi.fn();
  vi.mocked(dataSourceManager.getPool).mockResolvedValue({
    connect: vi.fn().mockResolvedValue(makeClient([
      { filter_val: 'TEMP-001', value: 42.5, ts: sensorDate },
    ])),
  } as any);

  const poller = new BatchDbPoller(emit);
  await poller.startForDisplay([BUILDER_BINDING], 5);

  expect(emit).toHaveBeenCalledWith(
    expect.objectContaining({ tagId: 'tag-1', timestamp: sensorDate.getTime() }),
  );
});

it('builder update timestamp matches sensor row.ts (number epoch)', async () => {
  const epoch = 1748779200000;
  const emit = vi.fn();
  vi.mocked(dataSourceManager.getPool).mockResolvedValue({
    connect: vi.fn().mockResolvedValue(makeClient([
      { filter_val: 'TEMP-001', value: 42.5, ts: epoch },
    ])),
  } as any);

  const poller = new BatchDbPoller(emit);
  await poller.startForDisplay([BUILDER_BINDING], 5);

  expect(emit).toHaveBeenCalledWith(
    expect.objectContaining({ tagId: 'tag-1', timestamp: epoch }),
  );
});

it('raw binding timestamp is approximately Date.now()', async () => {
  const before = Date.now();
  const emit = vi.fn();
  vi.mocked(dataSourceManager.getPool).mockResolvedValue({
    connect: vi.fn().mockResolvedValue(makeClient([{ value: 99 }])),
  } as any);

  const poller = new BatchDbPoller(emit);
  await poller.startForDisplay([RAW_BINDING], 5);
  const after = Date.now();

  const call = emit.mock.calls[0][0] as { timestamp: number };
  expect(call.timestamp).toBeGreaterThanOrEqual(before);
  expect(call.timestamp).toBeLessThanOrEqual(after);
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
pnpm test tests/unit/batch-db-poller.test.ts
```

Expected: 3 new tests FAIL (timestamp is `Date.now()`, not `sensorDate.getTime()`).

- [ ] **Step 3: Update `pollBuilderGroup` in `src/lib/batch-db-poller.ts`**

Change the SELECT query to also return `ts`, and use `row.ts` as the timestamp.

Replace the entire `pollBuilderGroup` private method:

```ts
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
           ${group.valueColumn} AS value,
           ${group.timeColumn} AS ts
         FROM ${group.table}
         WHERE ${group.filterColumn} = ANY($1)
         ORDER BY ${group.filterColumn}, ${group.timeColumn} DESC`,
        [filterValues],
      );
      await client.query('COMMIT');

      for (const row of result.rows as Array<{ filter_val: string; value: unknown; ts: unknown }>) {
        for (const [tagId, info] of group.tags) {
          if (info.filterValue !== row.filter_val) continue;
          let value: unknown = row.value;
          if (info.transform?.expression && typeof value === 'number') {
            try {
              const r = evaluate(info.transform.expression, { value });
              if (typeof r === 'number' && isFinite(r)) value = r;
            } catch { /* use raw */ }
          }
          const sensorTs = row.ts instanceof Date ? row.ts.getTime() : Number(row.ts);
          const update: TagUpdate = { tagId, value, timestamp: sensorTs, quality: 'good' };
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
```

- [ ] **Step 4: Run the tests**

```bash
pnpm test tests/unit/batch-db-poller.test.ts
```

Expected: all tests PASS including the 3 new ones.

- [ ] **Step 5: Commit**

```bash
git add src/lib/batch-db-poller.ts tests/unit/batch-db-poller.test.ts
git commit -m "feat: emit sensor timestamp from timeColumn in BatchDbPoller builder mode"
```

---

## Task 3: Tags API — accept and save `maxAgeMinutes`

**Files:**
- Modify: `src/app/api/displays/[id]/tags/route.ts`
- Modify: `tests/integration/tags-api.test.ts`

The GET handler needs no explicit change — Drizzle's `db.select().from(tagBindings)` now automatically returns `maxAgeMinutes` since we added it to the schema.

- [ ] **Step 1: Write failing tests**

Add to `tests/integration/tags-api.test.ts`:

```ts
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
    const tagId = crypto.randomUUID();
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
    const tagId = crypto.randomUUID();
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
```

- [ ] **Step 2: Run to confirm they fail**

```bash
pnpm test tests/integration/tags-api.test.ts
```

Expected: the maxAgeMinutes tests FAIL (PUT ignores the field, GET returns it as null always since the INSERT didn't save it).

- [ ] **Step 3: Update `TagUpsertSchema` to accept `maxAgeMinutes`**

In `src/app/api/displays/[id]/tags/route.ts`, inside `TagUpsertSchema.binding`, add:

```ts
maxAgeMinutes: z.number().int().min(0).nullable().optional(),
```

The full binding shape in `TagUpsertSchema` becomes:

```ts
binding: z.object({
  dataSourceId: z.string().uuid(),
  queryMode: z.enum(['builder', 'raw']),
  queryBuilder: QueryBuilderSchema.nullable().optional(),
  queryText: z.string().min(1).nullable().optional(),
  transform: z.object({ expression: z.string().min(1) }).nullable(),
  unitConfig: UnitConfigSchema.optional(),
  enumMap: z.record(z.string(), z.string()).nullable().optional(),
  maxAgeMinutes: z.number().int().min(0).nullable().optional(),
}).nullable(),
```

- [ ] **Step 4: Include `maxAgeMinutes` in the INSERT**

In the `PUT` handler, find the `tagsWithBinding` insert and add `maxAgeMinutes`:

```ts
await tx.insert(tagBindings).values(
  tagsWithBinding.map((t) => ({
    tagId: t.id,
    dataSourceId: t.binding!.dataSourceId,
    queryMode: t.binding!.queryMode,
    queryBuilder: t.binding!.queryBuilder ?? null,
    queryText: t.binding!.queryText ?? null,
    transform: t.binding!.transform,
    unitConfig: t.binding!.unitConfig ?? null,
    enumMap: t.binding!.enumMap ?? null,
    maxAgeMinutes: t.binding!.maxAgeMinutes ?? null,
  })),
);
```

- [ ] **Step 5: Run the tests**

```bash
pnpm test tests/integration/tags-api.test.ts
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/displays/[id]/tags/route.ts tests/integration/tags-api.test.ts
git commit -m "feat: save and return maxAgeMinutes in tags API"
```

---

## Task 4: `formatAge` utility

**Files:**
- Create: `src/lib/format-age.ts`
- Create: `tests/unit/format-age.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/format-age.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { formatAge } from '@/lib/format-age';

describe('formatAge', () => {
  it('returns seconds for durations under 60 seconds', () => {
    expect(formatAge(30_000)).toBe('30s ago');
    expect(formatAge(1_000)).toBe('1s ago');
    expect(formatAge(59_999)).toBe('59s ago');
  });

  it('returns minutes for durations 1–59 minutes', () => {
    expect(formatAge(60_000)).toBe('1m ago');
    expect(formatAge(90_000)).toBe('1m ago');
    expect(formatAge(3_599_999)).toBe('59m ago');
  });

  it('returns hours for durations 60 minutes and over', () => {
    expect(formatAge(3_600_000)).toBe('1h ago');
    expect(formatAge(7_200_000)).toBe('2h ago');
    expect(formatAge(5_400_000)).toBe('1h ago');
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
pnpm test tests/unit/format-age.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement `formatAge`**

Create `src/lib/format-age.ts`:

```ts
export function formatAge(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}
```

- [ ] **Step 4: Run the tests**

```bash
pnpm test tests/unit/format-age.test.ts
```

Expected: all 3 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/format-age.ts tests/unit/format-age.test.ts
git commit -m "feat: add formatAge utility"
```

---

## Task 5: `db-to-flow.ts` — `TagNodeData` + `dbTagToNode` + `maxAgeMinutes` resolution

**Files:**
- Modify: `src/lib/canvas/db-to-flow.ts`
- Modify: `tests/unit/canvas/db-to-flow.test.ts`

- [ ] **Step 1: Write the failing tests**

Add to `tests/unit/canvas/db-to-flow.test.ts`:

```ts
import type { TagNodeData, TagRow } from '@/lib/canvas/db-to-flow';

const BASE_BINDING = {
  id: 'b1',
  dataSourceId: 'ds-1',
  queryMode: 'builder' as const,
  queryText: null,
  queryBuilder: { table: 't', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'f', filterValue: 'x' },
  transform: null,
  unitConfig: null,
  enumMap: null,
};

describe('dbTagToNode — maxAgeMinutes resolution', () => {
  it('resolves null maxAgeMinutes to 30 (default)', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [],
      binding: { ...BASE_BINDING, maxAgeMinutes: null } };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBe(30);
  });

  it('resolves 0 maxAgeMinutes to undefined (disabled)', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [],
      binding: { ...BASE_BINDING, maxAgeMinutes: 0 } };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBeUndefined();
  });

  it('passes through explicit positive maxAgeMinutes', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [],
      binding: { ...BASE_BINDING, maxAgeMinutes: 5 } };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBe(5);
  });

  it('sets maxAgeMinutes to undefined when binding is null', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [], binding: null };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
pnpm test tests/unit/canvas/db-to-flow.test.ts
```

Expected: 4 new tests FAIL — `maxAgeMinutes` not on `TagNodeData`.

- [ ] **Step 3: Update `TagNodeData` and `TagRow` in `src/lib/canvas/db-to-flow.ts`**

Update the `TagNodeData` interface:

```ts
export interface TagNodeData {
  tagId: string;
  label: string;
  thresholds: Array<{ min: number; max: number | null; color: string }>;
  binding: {
    id: string;
    dataSourceId: string;
    queryMode: 'builder' | 'raw';
    queryText: string | null;
    queryBuilder: {
      table: string;
      valueColumn: string;
      timeColumn: string;
      filterColumn: string;
      filterValue: string;
    } | null;
    transform: { expression: string } | null;
    unitConfig: UnitConfig | null;
    enumMap: Record<string, string> | null;
    maxAgeMinutes?: number | null;
  } | null;
  liveValue?: unknown;
  liveTimestamp?: number;
  maxAgeMinutes?: number;
  quality?: 'good' | 'stale' | 'error';
  [key: string]: unknown;
}
```

Update `dbTagToNode` to resolve `maxAgeMinutes`:

```ts
export function dbTagToNode(
  tag: TagRow,
  canvasWidth: number,
  canvasHeight: number,
): Node {
  const position = percentToPixels(tag.x, tag.y, canvasWidth, canvasHeight);
  const maxAgeMinutes = tag.binding?.maxAgeMinutes === 0
    ? undefined
    : (tag.binding?.maxAgeMinutes ?? (tag.binding ? 30 : undefined));
  return {
    id: tag.id,
    type: 'tag',
    position,
    data: {
      tagId: tag.id,
      label: tag.label,
      thresholds: (tag.thresholds as TagNodeData['thresholds']) ?? [],
      binding: tag.binding,
      maxAgeMinutes,
    } satisfies TagNodeData,
    zIndex: 10,
    draggable: true,
    selectable: true,
  };
}
```

- [ ] **Step 4: Run the tests**

```bash
pnpm test tests/unit/canvas/db-to-flow.test.ts
```

Expected: all tests PASS.

- [ ] **Step 5: Run full test suite to catch regressions**

```bash
pnpm test
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/canvas/db-to-flow.ts tests/unit/canvas/db-to-flow.test.ts
git commit -m "feat: add liveTimestamp and maxAgeMinutes to TagNodeData, resolve in dbTagToNode"
```

---

## Task 6: `TagNode` — stale rendering

**Files:**
- Modify: `src/app/displays/[slug]/canvas/nodes/TagNode.tsx`

No unit test (requires jsdom + React Testing Library, not configured). Verified visually in Task 9.

- [ ] **Step 1: Rewrite `TagNode.tsx`**

Replace the entire file content:

```tsx
'use client';
import { memo, useEffect, useState } from 'react';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import { formatValue } from '@/lib/units';
import { formatAge } from '@/lib/format-age';

export function resolveThresholdColor(
  value: number,
  thresholds: TagNodeData['thresholds'],
): string | null {
  for (const t of thresholds) {
    if (value >= t.min && (t.max === null || value < t.max)) return t.color;
  }
  return null;
}

function TagNodeInner({ data }: { data: TagNodeData }) {
  const [isStale, setIsStale] = useState(false);
  const [ageLabel, setAgeLabel] = useState('');

  useEffect(() => {
    if (!data.maxAgeMinutes || !data.liveTimestamp) {
      setIsStale(false);
      return;
    }
    function check() {
      const ageMs = Date.now() - data.liveTimestamp!;
      const stale = ageMs > data.maxAgeMinutes! * 60_000;
      setIsStale(stale);
      if (stale) setAgeLabel(formatAge(ageMs));
    }
    check();
    const id = setInterval(check, 5_000);
    return () => clearInterval(id);
  }, [data.liveTimestamp, data.maxAgeMinutes]);

  if (data.quality === 'error') {
    return (
      <div
        className="min-w-[100px] rounded border-2 bg-white px-2 py-1 text-xs shadow-sm select-none"
        style={{ borderColor: '#ef4444' }}
      >
        <div className="truncate text-gray-500">{data.label}</div>
        <div className="font-mono text-sm text-red-600">ERR</div>
      </div>
    );
  }

  if (isStale) {
    const staleValue = data.liveValue != null
      ? formatValue(Number(data.liveValue), data.binding?.unitConfig ?? null, data.binding?.enumMap ?? null)
      : '–';
    return (
      <div className="min-w-[100px] animate-pulse rounded border-2 border-dashed border-yellow-500 bg-white px-2 py-1 text-xs shadow-sm select-none opacity-50">
        <div className="truncate text-gray-500">{data.label}</div>
        <div className="flex items-center gap-1">
          <span className="font-mono text-sm text-gray-900">{staleValue}</span>
          <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3 text-yellow-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
        </div>
        <div className="text-[10px] text-yellow-600">{ageLabel}</div>
      </div>
    );
  }

  let displayValue = '–';
  let borderColor = '#6b7280';

  if (data.liveValue != null) {
    const num = Number(data.liveValue);
    if (Number.isNaN(num)) {
      displayValue = 'ERR';
      borderColor = '#ef4444';
    } else {
      displayValue = formatValue(
        num,
        data.binding?.unitConfig ?? null,
        data.binding?.enumMap ?? null,
      );
      const color = resolveThresholdColor(num, data.thresholds ?? []);
      if (color) borderColor = color;
    }
  }

  return (
    <div
      className="min-w-[100px] rounded border-2 bg-white px-2 py-1 text-xs shadow-sm select-none"
      style={{ borderColor }}
    >
      <div className="truncate text-gray-500">{data.label}</div>
      <div className="font-mono text-sm text-gray-900">{displayValue}</div>
    </div>
  );
}

export const TagNode = memo(TagNodeInner);
```

- [ ] **Step 2: Run the full test suite**

```bash
pnpm test
```

Expected: all tests PASS (no TagNode unit tests exist, nothing broken by the import of `formatAge`).

- [ ] **Step 3: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/TagNode.tsx
git commit -m "feat: add stale rendering to TagNode"
```

---

## Task 7: `DiagramCanvas` — reconnection + connection status

**Files:**
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

- [ ] **Step 1: Add `socketStatus` state**

Near the top of `DiagramCanvasInner` (after the existing `useState` declarations), add:

```ts
const [socketStatus, setSocketStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');
```

- [ ] **Step 2: Add `ConnectionStatus` component**

Add this small component just above the `DiagramCanvasInner` function definition (after the `nodeTypes` constant, before the `DiagramCanvasInner` function):

```tsx
function ConnectionStatus({ status }: { status: 'connected' | 'reconnecting' | 'disconnected' }) {
  if (status === 'connected')
    return <div className="h-2 w-2 rounded-full bg-blue-500" title="Connected" />;
  if (status === 'reconnecting')
    return <div className="h-2 w-2 animate-pulse rounded-full bg-yellow-600" title="Reconnecting…" />;
  return <div className="h-2 w-2 rounded-full bg-gray-400" title="Disconnected" />;
}
```

- [ ] **Step 3: Replace the socket `useEffect`**

Find the existing socket `useEffect` (the one starting `if (editMode) return;` and containing `io({ path: '/api/realtime' })`). Replace it entirely with:

```ts
useEffect(() => {
  if (editMode) return;
  const socket = io({
    path: '/api/realtime',
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    randomizationFactor: 0.3,
    reconnectionAttempts: Infinity,
  });
  socketRef.current = socket;

  socket.on('connect', () => {
    setSocketStatus('connected');
    socket.emit('subscribe', { displayId, refreshInterval: viewerIntervalRef.current });
  });

  socket.on('disconnect', () => setSocketStatus('disconnected'));
  socket.on('reconnect_attempt', () => setSocketStatus('reconnecting'));

  socket.on('batch_update', ({ updates }: { updates: Array<{ tagId: string; value: unknown; timestamp: number; quality: string }> }) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.type !== 'tag') return n;
        const u = updates.find((upd) => upd.tagId === n.id);
        if (!u) return n;
        return { ...n, data: { ...n.data, liveValue: u.value, liveTimestamp: u.timestamp, quality: u.quality } };
      }),
    );
  });

  socket.on('tag_update', ({ tagId, value, timestamp, quality }: { tagId: string; value: unknown; timestamp: number; quality: string }) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === tagId && n.type === 'tag'
          ? { ...n, data: { ...n.data, liveValue: value, liveTimestamp: timestamp, quality } }
          : n,
      ),
    );
  });

  return () => {
    socket.emit('unsubscribe', { displayId });
    socket.disconnect();
    socketRef.current = null;
    setSocketStatus('disconnected');
  };
}, [displayId, editMode]);
```

- [ ] **Step 4: Add `ConnectionStatus` to the header bar**

In the JSX return, find the header `div` (the one with `border-b bg-white px-3 py-2`). Inside the `ml-auto flex items-center gap-2` div, add `<ConnectionStatus status={socketStatus} />` as the first child:

```tsx
<div className="ml-auto flex items-center gap-2">
  <ConnectionStatus status={socketStatus} />
  {isDesigner && (
    <button
      onClick={() => setSettingsOpen((o) => !o)}
      // ...
    >
```

- [ ] **Step 5: Run the full test suite**

```bash
pnpm test
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/app/displays/[slug]/canvas/DiagramCanvas.tsx
git commit -m "feat: add Socket.io reconnection config, connection status indicator, store liveTimestamp"
```

---

## Task 8: `TagConfigPanel` — stale after input + save + test result

**Files:**
- Modify: `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx`
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

- [ ] **Step 1: Add `maxAgeMinutes` input to `TagConfigPanel`**

Open `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx`.

Find the section rendering the test button and `testResult` (near the bottom of the JSX, where `runTest` is called). Just before that section, add:

```tsx
{data.binding && (
  <div className="mt-2 flex flex-col gap-1">
    <label className="text-xs font-medium text-gray-500">Stale after (min)</label>
    <input
      type="number"
      min={0}
      placeholder="default (30)"
      className="w-28 rounded border px-1 py-0.5 text-xs"
      value={data.binding.maxAgeMinutes ?? ''}
      onChange={(e) =>
        updateBinding({
          maxAgeMinutes: e.target.value === '' ? null : Math.max(0, parseInt(e.target.value, 10)),
        })
      }
    />
    <span className="text-[10px] text-gray-400">blank = 30 min default, 0 = disabled</span>
  </div>
)}
```

- [ ] **Step 2: Update test result display in `runTest`**

In `TagConfigPanel.tsx`, find the `runTest` function and change the result line:

```ts
setTestResult(json.error ? `Error: ${json.error}` : `Rows: ${json.rowCount} — Value: ${json.value}`);
```

- [ ] **Step 3: Include `maxAgeMinutes` in the canvas save payload**

Open `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`.

In `handleSave`, find the `tagsPayload` mapping. Inside the `binding` object, add `maxAgeMinutes`:

```ts
binding: d.binding
  ? {
      dataSourceId: d.binding.dataSourceId,
      queryMode: d.binding.queryMode ?? 'builder',
      queryText: d.binding.queryText ?? null,
      queryBuilder: d.binding.queryBuilder,
      transform: d.binding.transform,
      unitConfig: d.binding.unitConfig ?? null,
      enumMap: d.binding.enumMap ?? null,
      maxAgeMinutes: d.binding.maxAgeMinutes ?? null,
    }
  : null,
```

- [ ] **Step 4: Run the full test suite**

```bash
pnpm test
```

Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx src/app/displays/[slug]/canvas/DiagramCanvas.tsx
git commit -m "feat: add stale-after input to TagConfigPanel, include maxAgeMinutes in save payload"
```

---

## Task 9: Test API — add `rowCount` to response

**Files:**
- Modify: `src/app/api/tags/test/route.ts`
- Modify: `src/app/api/tags/[id]/test/route.ts`
- Modify: `tests/integration/tags-api.test.ts`

- [ ] **Step 1: Write failing tests**

Add to `tests/integration/tags-api.test.ts`:

```ts
describe('POST /api/tags/test (anonymous) — rowCount', () => {
  beforeEach(() => startTestDb());

  it('returns rowCount alongside value', async () => {
    const uid = await seedDesigner();
    await seedDisplay(uid);
    const dsId = await seedDataSource();
    const body = {
      dataSourceId: dsId,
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
```

- [ ] **Step 2: Run to confirm they fail**

```bash
pnpm test tests/integration/tags-api.test.ts
```

Expected: 2 new tests FAIL — no `rowCount` in response.

- [ ] **Step 3: Add `rowCount` to `src/app/api/tags/test/route.ts`**

Open `src/app/api/tags/test/route.ts`. Find both the builder-mode and raw-mode return statements. Replace each `return Response.json({ value, timestamp })` with the appropriate version:

In the builder block (after `const row = result.rows[0]`):

```ts
return Response.json({ value, timestamp, rowCount: result.rows.length });
```

In the raw block (after `const row = result.rows[0]`):

```ts
return Response.json({ value, rowCount: result.rows.length });
```

- [ ] **Step 4: Add `rowCount` to `src/app/api/tags/[id]/test/route.ts`**

Open `src/app/api/tags/[id]/test/route.ts`. Find the final `return Response.json({ value, timestamp })` and change to:

```ts
return Response.json({ value, timestamp, rowCount: result.rows.length });
```

For the builder branch the `result` variable is already in scope. For the raw branch, replace its return similarly. Verify both branches return `rowCount`.

- [ ] **Step 5: Run the tests**

```bash
pnpm test tests/integration/tags-api.test.ts
```

Expected: all tests PASS.

- [ ] **Step 6: Run full test suite**

```bash
pnpm test
```

Expected: all tests PASS.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/tags/test/route.ts src/app/api/tags/[id]/test/route.ts tests/integration/tags-api.test.ts
git commit -m "feat: add rowCount to tag test API responses"
```

---

## Self-Review Checklist (for implementer)

After all tasks, verify:

- [ ] `pnpm test` passes with zero failures
- [ ] `pnpm build` (or `pnpm tsc --noEmit`) has no TypeScript errors
- [ ] Stale tag visible in browser: set `max_age_minutes = 0.01` on a tag binding, wait 1 minute — tag should dim and show clock + age label
- [ ] Reconnect: stop/restart the dev server while viewing a display — connection dot goes gray→yellow→blue, values refresh immediately
- [ ] ConnectionStatus dot: blue when connected, gray in edit mode (socket disconnected on edit)
- [ ] TagConfigPanel: "Stale after (min)" input persists after save
- [ ] Test button shows `Rows: N — Value: X`

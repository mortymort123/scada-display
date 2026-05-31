# Phase 4 — Unit System + Data Transforms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add structured unit config and enum maps to tag bindings so raw values render as human-readable strings like "24.3 °C" or "Running" on the diagram.

**Architecture:** A shared `src/lib/units.ts` module holds the unit registry and pure `formatValue()` function. `unit_config` and `enum_map` JSONB columns are added to `tag_bindings`; `unit` and `decimal_places` are dropped from `tags`. The client uses `formatValue()` in `TagNode` for display and in `TagConfigPanel` for live preview. The server (poller, APIs) is unchanged except for the binding upsert endpoint and the bulk tag-save endpoint.

**Tech Stack:** TypeScript, Drizzle ORM, Zod, Next.js API routes, React, mathjs (already installed), Vitest (integration + unit tests)

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `src/lib/units.ts` | UNIT_REGISTRY, UnitConfig interface, formatValue() |
| Create | `tests/unit/units.test.ts` | formatValue() unit tests |
| Create | `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx` | Extracted + extended tag config panel |
| Modify | `src/lib/db/schema.ts` | Add unitConfig/enumMap to tagBindings; drop unit/decimalPlaces from tags |
| Generate | `drizzle/0005_phase4_units.sql` | Migration SQL (via `pnpm migrate:generate`) |
| Modify | `tests/integration/migrations.test.ts` | Assert new columns exist / old ones gone |
| Modify | `tests/integration/tags-api.test.ts` | Update TAG_BODY; add unitConfig/enumMap round-trip tests |
| Modify | `src/app/api/displays/[id]/tags/route.ts` | Remove unit/decimalPlaces; add unitConfig/enumMap to binding schema |
| Modify | `src/app/api/tags/[id]/route.ts` | Remove unit/decimalPlaces from UpdateBody |
| Modify | `src/app/api/tags/[id]/binding/route.ts` | Add unitConfig/enumMap to Zod + upsert |
| Modify | `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Remove unit/decimalPlaces; pass unitConfig/enumMap in save payload |
| Modify | `src/lib/canvas/db-to-flow.ts` | Update TagNodeData/TagRow types; update dbTagToNode |
| Modify | `src/app/displays/[slug]/canvas/nodes/TagNode.tsx` | Use formatValue() instead of manual formatting |
| Modify | `src/app/displays/[slug]/canvas/PropertyPanel.tsx` | Remove TagConfigPanel/ThresholdRow; import from new file |

---

## Task 1: Unit registry + formatValue

**Files:**
- Create: `src/lib/units.ts`
- Create: `tests/unit/units.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/units.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { formatValue } from '@/lib/units';

describe('formatValue', () => {
  it('formats a numeric value with unit symbol', () => {
    expect(formatValue(24.3, { category: 'temperature', detail: 'celsius', decimals: 1 }, null)).toBe('24.3 °C');
  });

  it('respects decimals setting', () => {
    expect(formatValue(24.3, { category: 'temperature', detail: 'celsius', decimals: 2 }, null)).toBe('24.30 °C');
  });

  it('applies scale for percentDec', () => {
    expect(formatValue(0.75, { category: 'percentage', detail: 'percentDec', decimals: 1 }, null)).toBe('75.0 %');
  });

  it('returns ON for truthy boolean unit', () => {
    expect(formatValue(1, { category: 'misc', detail: 'bool' }, null)).toBe('ON');
  });

  it('returns OFF for falsy boolean unit', () => {
    expect(formatValue(0, { category: 'misc', detail: 'bool' }, null)).toBe('OFF');
  });

  it('trims trailing space when symbol is empty', () => {
    expect(formatValue(42, { category: 'misc', detail: 'none', decimals: 2 }, null)).toBe('42.00');
  });

  it('enum map takes precedence over unitConfig', () => {
    expect(
      formatValue(1, { category: 'misc', detail: 'bool' }, { '1': 'Running', '0': 'Stopped' })
    ).toBe('Running');
  });

  it('rounds value to nearest integer for enum map lookup', () => {
    expect(formatValue(1.4, null, { '1': 'Running' })).toBe('Running');
    expect(formatValue(1.6, null, { '2': 'Fault' })).toBe('Fault');
  });

  it('falls through to numeric when enum key is not found', () => {
    expect(formatValue(3, null, { '1': 'Running', '0': 'Stopped' })).toBe('3.0');
  });

  it('falls back to toFixed(1) when unitConfig is null', () => {
    expect(formatValue(42.5, null, null)).toBe('42.5');
  });

  it('falls back to toFixed when category is unknown', () => {
    expect(formatValue(42, { category: 'unknown', detail: 'whatever' }, null)).toBe('42.0');
  });

  it('falls back to toFixed when detail is unknown', () => {
    expect(formatValue(42, { category: 'temperature', detail: 'unknown' }, null)).toBe('42.0');
  });

  it('applies prefix and suffix', () => {
    expect(
      formatValue(24.3, { category: 'temperature', detail: 'celsius', decimals: 1, prefix: '~', suffix: '!' }, null)
    ).toBe('~24.3 °C!');
  });

  it('defaults to 1 decimal when decimals is undefined', () => {
    expect(formatValue(24.3, { category: 'temperature', detail: 'celsius' }, null)).toBe('24.3 °C');
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
pnpm vitest run tests/unit/units.test.ts
```

Expected: FAIL — `Cannot find module '@/lib/units'`

- [ ] **Step 3: Implement `src/lib/units.ts`**

```ts
export const UNIT_REGISTRY = {
  temperature: {
    celsius:    { symbol: '°C',   name: 'Celsius' },
    fahrenheit: { symbol: '°F',   name: 'Fahrenheit' },
    kelvin:     { symbol: 'K',    name: 'Kelvin' },
  },
  pressure: {
    bar:  { symbol: 'bar',  name: 'Bar' },
    psi:  { symbol: 'psi',  name: 'PSI' },
    kpa:  { symbol: 'kPa',  name: 'Kilopascal' },
    mbar: { symbol: 'mbar', name: 'Millibar' },
  },
  electrical: {
    volt: { symbol: 'V',   name: 'Volt' },
    amp:  { symbol: 'A',   name: 'Ampere' },
    watt: { symbol: 'W',   name: 'Watt' },
    kw:   { symbol: 'kW',  name: 'Kilowatt' },
    kwh:  { symbol: 'kWh', name: 'Kilowatt-hour' },
    ohm:  { symbol: 'Ω',   name: 'Ohm' },
  },
  flow: {
    lps: { symbol: 'L/s',  name: 'Liters/sec' },
    m3h: { symbol: 'm³/h', name: 'Cubic meters/hr' },
    gpm: { symbol: 'GPM',  name: 'Gallons/min' },
  },
  frequency: {
    hz:  { symbol: 'Hz',  name: 'Hertz' },
    khz: { symbol: 'kHz', name: 'Kilohertz' },
    rpm: { symbol: 'RPM', name: 'RPM' },
  },
  percentage: {
    percent:    { symbol: '%', name: 'Percent (0–100)' },
    percentDec: { symbol: '%', name: 'Percent (0–1)', scale: 100 },
  },
  misc: {
    none: { symbol: '',    name: 'None' },
    db:   { symbol: 'dB',  name: 'Decibel' },
    ppm:  { symbol: 'ppm', name: 'Parts per million' },
    bool: { symbol: '',    name: 'Boolean (ON/OFF)', boolean: true },
  },
} as const;

export type UnitCategory = keyof typeof UNIT_REGISTRY;

export interface UnitConfig {
  category: string;
  detail: string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}

type RegistryEntry = {
  symbol: string;
  name: string;
  scale?: number;
  boolean?: boolean;
};

export function formatValue(
  value: number,
  unitConfig: UnitConfig | null,
  enumMap: Record<string, string> | null,
): string {
  if (enumMap) {
    const key = String(Math.round(value));
    if (key in enumMap) return enumMap[key];
  }

  if (!unitConfig) return value.toFixed(1);

  const categoryMap = (UNIT_REGISTRY as Record<string, Record<string, RegistryEntry>>)[unitConfig.category];
  if (!categoryMap) return value.toFixed(unitConfig.decimals ?? 1);

  const unitDef = categoryMap[unitConfig.detail];
  if (!unitDef) return value.toFixed(unitConfig.decimals ?? 1);

  if (unitDef.boolean) return value ? 'ON' : 'OFF';

  const scaled = unitDef.scale != null ? value * unitDef.scale : value;
  const decimals = unitConfig.decimals ?? 1;
  const prefix = unitConfig.prefix ?? '';
  const suffix = unitConfig.suffix ?? '';
  return `${prefix}${scaled.toFixed(decimals)} ${unitDef.symbol}${suffix}`.trim();
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
pnpm vitest run tests/unit/units.test.ts
```

Expected: All 14 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/units.ts tests/unit/units.test.ts
git commit -m "feat: add unit registry and formatValue function"
```

---

## Task 2: DB schema + migration + TypeScript fixes

**Files:**
- Modify: `src/lib/db/schema.ts`
- Generate: `drizzle/0005_*.sql` (via pnpm migrate:generate)
- Modify: `tests/integration/migrations.test.ts`
- Modify: `src/app/api/displays/[id]/tags/route.ts`
- Modify: `src/app/api/tags/[id]/route.ts`
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`
- Modify: `tests/integration/tags-api.test.ts`

- [ ] **Step 1: Write failing migration column tests**

Add to `tests/integration/migrations.test.ts` (after the existing `describe` blocks):

```ts
describe('Phase 4 schema changes', () => {
  it('tag_bindings has unit_config and enum_map columns', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'scada_app' AND table_name = 'tag_bindings'
      ORDER BY column_name
    `);
    const cols = rows.map((r) => r.column_name);
    expect(cols).toContain('unit_config');
    expect(cols).toContain('enum_map');
  });

  it('tags does not have unit or decimal_places columns', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'scada_app' AND table_name = 'tags'
      ORDER BY column_name
    `);
    const cols = rows.map((r) => r.column_name);
    expect(cols).not.toContain('unit');
    expect(cols).not.toContain('decimal_places');
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
pnpm vitest run tests/integration/migrations.test.ts
```

Expected: The two new tests FAIL — columns don't exist yet.

- [ ] **Step 3: Update `src/lib/db/schema.ts`**

In the `tags` table, remove the `unit` and `decimalPlaces` fields. Change from:

```ts
export const tags = scadaApp.table('tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  label: varchar('label', { length: 255 }).notNull(),
  x: real('x').notNull(),
  y: real('y').notNull(),
  unit: varchar('unit', { length: 50 }),
  decimalPlaces: integer('decimal_places').notNull().default(1),
  thresholds: jsonb('thresholds').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
```

To:

```ts
export const tags = scadaApp.table('tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  label: varchar('label', { length: 255 }).notNull(),
  x: real('x').notNull(),
  y: real('y').notNull(),
  thresholds: jsonb('thresholds').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
```

In the `tagBindings` table, add `unitConfig` and `enumMap`. Change from:

```ts
export const tagBindings = scadaApp.table('tag_bindings', {
  id: uuid('id').primaryKey().defaultRandom(),
  tagId: uuid('tag_id')
    .unique()
    .references(() => tags.id, { onDelete: 'cascade' })
    .notNull(),
  dataSourceId: uuid('data_source_id')
    .references(() => dataSources.id, { onDelete: 'restrict' })
    .notNull(),
  queryBuilder: jsonb('query_builder').notNull(),
  pollInterval: integer('poll_interval').notNull().default(5),
  transform: jsonb('transform'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
```

To:

```ts
export const tagBindings = scadaApp.table('tag_bindings', {
  id: uuid('id').primaryKey().defaultRandom(),
  tagId: uuid('tag_id')
    .unique()
    .references(() => tags.id, { onDelete: 'cascade' })
    .notNull(),
  dataSourceId: uuid('data_source_id')
    .references(() => dataSources.id, { onDelete: 'restrict' })
    .notNull(),
  queryBuilder: jsonb('query_builder').notNull(),
  pollInterval: integer('poll_interval').notNull().default(5),
  transform: jsonb('transform'),
  unitConfig: jsonb('unit_config'),
  enumMap: jsonb('enum_map'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
```

Also update the inferred types at the bottom of the file:

```ts
export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
export type TagBinding = typeof tagBindings.$inferSelect;
export type NewTagBinding = typeof tagBindings.$inferInsert;
```

(These don't change in text, but the inferred types will now reflect the schema changes.)

- [ ] **Step 4: Generate the migration**

```bash
pnpm migrate:generate
```

Expected: Creates `drizzle/0005_<random_name>.sql` containing:
```sql
ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "unit_config" jsonb;
ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "enum_map" jsonb;
ALTER TABLE "scada_app"."tags" DROP COLUMN "unit";
ALTER TABLE "scada_app"."tags" DROP COLUMN "decimal_places";
```

Verify the generated SQL looks correct before continuing.

- [ ] **Step 5: Apply the migration to the dev database**

```bash
pnpm migrate
```

Expected: `All migrations applied successfully`

- [ ] **Step 6: Fix TypeScript errors in `src/app/api/displays/[id]/tags/route.ts`**

Replace the full file content:

```ts
import { z } from 'zod';
import { eq, inArray } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tags, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const CreateBody = z.object({
  label: z.string().min(1).max(255),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  thresholds: z.array(z.object({
    min: z.number(),
    max: z.number().nullable(),
    color: z.string(),
  })).optional(),
});

async function getTagsWithBindings(displayId: string) {
  const db = getDb();
  const rows = await db.select().from(tags).where(eq(tags.displayId, displayId));
  if (!rows.length) return [];
  const tagIds = rows.map((r) => r.id);
  const bindings = await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagIds));
  const bindingMap = new Map(bindings.map((b) => [b.tagId, b]));
  return rows.map((t) => ({ ...t, binding: bindingMap.get(t.id) ?? null }));
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });

  const { id } = await ctx.params;
  const result = await getTagsWithBindings(id);
  return Response.json(result);
}

export async function POST(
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

  const parsed = CreateBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const [tag] = await db
    .insert(tags)
    .values({
      displayId,
      label: parsed.data.label,
      x: parsed.data.x,
      y: parsed.data.y,
      thresholds: parsed.data.thresholds ?? [],
    })
    .returning();

  return Response.json({ ...tag, binding: null }, { status: 201 });
}

const UnitConfigSchema = z.object({
  category: z.string().min(1),
  detail: z.string().min(1),
  decimals: z.number().int().min(0).max(6).optional(),
  prefix: z.string().max(20).optional(),
  suffix: z.string().max(20).optional(),
}).nullable();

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
    unitConfig: UnitConfigSchema.optional(),
    enumMap: z.record(z.string(), z.string()).nullable().optional(),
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
            unitConfig: t.binding!.unitConfig ?? null,
            enumMap: t.binding!.enumMap ?? null,
          })),
        );
      }
    }
  });

  return Response.json({ ok: true });
}
```

- [ ] **Step 7: Fix TypeScript errors in `src/app/api/tags/[id]/route.ts`**

Replace the `UpdateBody` schema and `PUT` handler. The `unit` and `decimalPlaces` fields are removed:

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tags } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const UpdateBody = z.object({
  label: z.string().min(1).max(255).optional(),
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
  thresholds: z.array(z.object({
    min: z.number(),
    max: z.number().nullable(),
    color: z.string(),
  })).optional(),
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

  const { id } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = UpdateBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  if (Object.keys(parsed.data).length === 0) {
    return Response.json({ error: 'no_fields' }, { status: 400 });
  }

  const db = getDb();
  const [updated] = await db
    .update(tags)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(tags.id, id))
    .returning();

  if (!updated) return Response.json({ error: 'not_found' }, { status: 404 });
  return Response.json(updated);
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;
  const db = getDb();
  const [deleted] = await db
    .delete(tags)
    .where(eq(tags.id, id))
    .returning({ id: tags.id });

  if (!deleted) return Response.json({ error: 'not_found' }, { status: 404 });
  return new Response(null, { status: 204 });
}
```

- [ ] **Step 8: Fix TypeScript errors in `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`**

Find the `placeTag` callback (around line 154). Replace the `newTag` object to remove `unit` and `decimalPlaces`:

```ts
const newTag: TagRow = {
  id: uuid(),
  label: 'New Tag',
  x,
  y,
  thresholds: [],
  binding: null,
};
```

Find the tags save payload (around line 312). Replace to remove `unit`/`decimalPlaces` and add `unitConfig`/`enumMap` to the binding:

```ts
const tagsPayload = tagNodes.map((n) => {
  const d = n.data as TagNodeData;
  const pos = pixelsToPercent(n.position.x, n.position.y, localCanvasWidth, localCanvasHeight);
  return {
    id: n.id,
    label: d.label,
    x: pos.x,
    y: pos.y,
    thresholds: d.thresholds,
    binding: d.binding
      ? {
          dataSourceId: d.binding.dataSourceId,
          queryBuilder: d.binding.queryBuilder,
          pollInterval: d.binding.pollInterval,
          transform: d.binding.transform,
          unitConfig: d.binding.unitConfig ?? null,
          enumMap: d.binding.enumMap ?? null,
        }
      : null,
  };
});
```

- [ ] **Step 9: Update `tests/integration/tags-api.test.ts`**

Update `TAG_BODY` to remove the dropped fields:

```ts
const TAG_BODY = { label: 'Zone Temp', x: 25.0, y: 30.0 };
```

Update the `saves a tag with an embedded binding` test — remove `unit` and `decimalPlaces` from the tag object:

```ts
const tagWithBinding = {
  id: '00000000-0000-0000-0000-000000000002',
  label: 'Temp',
  x: 10, y: 10,
  thresholds: [],
  binding: {
    dataSourceId: dsId,
    queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
    pollInterval: 10,
    transform: null,
    unitConfig: null,
    enumMap: null,
  },
};
```

Update the `replaces all existing tags` test — remove `unit` and `decimalPlaces` from `newTag`:

```ts
const newTag = {
  id: '00000000-0000-0000-0000-000000000001',
  label: 'New Tag',
  x: 50, y: 50,
  thresholds: [],
  binding: null,
};
```

- [ ] **Step 10: TypeScript check**

```bash
pnpm tsc --noEmit
```

Expected: No errors.

- [ ] **Step 11: Run all tests**

```bash
pnpm vitest run
```

Expected: All tests pass including the two new migration tests.

- [ ] **Step 12: Commit**

```bash
git add src/lib/db/schema.ts drizzle/ \
  src/app/api/displays/[id]/tags/route.ts \
  src/app/api/tags/[id]/route.ts \
  src/app/displays/[slug]/canvas/DiagramCanvas.tsx \
  tests/integration/migrations.test.ts \
  tests/integration/tags-api.test.ts
git commit -m "feat: add unit_config/enum_map to tag_bindings, drop unit/decimal_places from tags"
```

---

## Task 3: Add unitConfig/enumMap to binding API

**Files:**
- Modify: `src/app/api/tags/[id]/binding/route.ts`
- Modify: `tests/integration/tags-api.test.ts`

- [ ] **Step 1: Write failing test for unitConfig round-trip**

Add a new `describe` block to `tests/integration/tags-api.test.ts`:

```ts
describe('PUT /api/tags/:id/binding — unitConfig and enumMap', () => {
  beforeEach(() => startTestDb());

  it('saves and returns unitConfig on a binding', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };

    const bindingBody = {
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
      pollInterval: 5,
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
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
      pollInterval: 5,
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
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
      pollInterval: 5,
      unitConfig: { detail: 'celsius' }, // missing category
    };
    const res = await PUT_BINDING(req('PUT', bindingBody), ctx);
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
pnpm vitest run tests/integration/tags-api.test.ts
```

Expected: The 3 new `unitConfig and enumMap` tests FAIL — endpoint ignores/rejects the new fields.

- [ ] **Step 3: Update `src/app/api/tags/[id]/binding/route.ts`**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tags, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const identifier = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]*$/).min(1).max(128);

const BindingBody = z.object({
  dataSourceId: z.string().uuid(),
  queryBuilder: z.object({
    table: identifier,
    valueColumn: identifier,
    timeColumn: identifier,
    filterColumn: identifier,
    filterValue: z.string().min(1).max(500),
  }),
  pollInterval: z.number().int().min(1).default(5),
  transform: z.object({ expression: z.string().min(1) }).nullable().optional(),
  unitConfig: z.object({
    category: z.string().min(1),
    detail: z.string().min(1),
    decimals: z.number().int().min(0).max(6).optional(),
    prefix: z.string().max(20).optional(),
    suffix: z.string().max(20).optional(),
  }).nullable().optional(),
  enumMap: z.record(z.string(), z.string()).nullable().optional(),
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

  const db = getDb();

  const [tagRow] = await db.select({ id: tags.id }).from(tags).where(eq(tags.id, tagId)).limit(1);
  if (!tagRow) return Response.json({ error: 'not_found' }, { status: 404 });

  const [result] = await db
    .insert(tagBindings)
    .values({
      tagId,
      dataSourceId: parsed.data.dataSourceId,
      queryBuilder: parsed.data.queryBuilder,
      pollInterval: parsed.data.pollInterval,
      transform: parsed.data.transform ?? null,
      unitConfig: parsed.data.unitConfig ?? null,
      enumMap: parsed.data.enumMap ?? null,
    })
    .onConflictDoUpdate({
      target: tagBindings.tagId,
      set: {
        dataSourceId: parsed.data.dataSourceId,
        queryBuilder: parsed.data.queryBuilder,
        pollInterval: parsed.data.pollInterval,
        transform: parsed.data.transform ?? null,
        unitConfig: parsed.data.unitConfig ?? null,
        enumMap: parsed.data.enumMap ?? null,
      },
    })
    .returning();

  return Response.json(result);
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
pnpm vitest run tests/integration/tags-api.test.ts
```

Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/tags/[id]/binding/route.ts tests/integration/tags-api.test.ts
git commit -m "feat: add unitConfig and enumMap to binding API"
```

---

## Task 4: Update types + TagNode rendering

**Files:**
- Modify: `src/lib/canvas/db-to-flow.ts`
- Modify: `src/app/displays/[slug]/canvas/nodes/TagNode.tsx`

- [ ] **Step 1: Update `src/lib/canvas/db-to-flow.ts`**

Replace the `TagNodeData` interface, `TagRow` interface, and `dbTagToNode` function:

```ts
import type { UnitConfig } from '@/lib/units';

// ... keep existing imports and dbElementToNode / dbConnectorToEdge unchanged ...

export interface TagNodeData {
  tagId: string;
  label: string;
  thresholds: Array<{ min: number; max: number | null; color: string }>;
  binding: {
    id: string;
    dataSourceId: string;
    queryBuilder: {
      table: string;
      valueColumn: string;
      timeColumn: string;
      filterColumn: string;
      filterValue: string;
    };
    pollInterval: number;
    transform: { expression: string } | null;
    unitConfig: UnitConfig | null;
    enumMap: Record<string, string> | null;
  } | null;
  liveValue?: unknown;
  quality?: 'good' | 'error';
  [key: string]: unknown;
}

export interface TagRow {
  id: string;
  label: string;
  x: number;
  y: number;
  thresholds: unknown;
  binding: TagNodeData['binding'];
}

export function dbTagToNode(
  tag: TagRow,
  canvasWidth: number,
  canvasHeight: number,
): Node {
  const position = percentToPixels(tag.x, tag.y, canvasWidth, canvasHeight);
  return {
    id: tag.id,
    type: 'tag',
    position,
    data: {
      tagId: tag.id,
      label: tag.label,
      thresholds: (tag.thresholds as TagNodeData['thresholds']) ?? [],
      binding: tag.binding,
    } satisfies TagNodeData,
    zIndex: 10,
    draggable: true,
    selectable: true,
  };
}
```

The full updated file (keeping all existing content, replacing only the tag-related section):

```ts
import type { Node, Edge } from '@xyflow/react';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import type { UnitConfig } from '@/lib/units';
import {
  percentToPixels,
  pctWidthToPixels,
  pctHeightToPixels,
} from './percent-convert';

export interface ElementNodeData {
  label: string | null;
  style: Record<string, unknown>;
  shapeType: string;
  [key: string]: unknown;
}

export interface ImageNodeData {
  uploadId: string | null;
  format: string;
  displayId: string;
  [key: string]: unknown;
}

export function dbElementToNode(
  el: DisplayElement,
  canvasWidth: number,
  canvasHeight: number,
  displayId: string,
): Node {
  const position = percentToPixels(el.x, el.y, canvasWidth, canvasHeight);
  const w = pctWidthToPixels(el.width, canvasWidth);
  const h = pctHeightToPixels(el.height, canvasHeight);

  if (el.elementType === 'image') {
    const style = (el.style as Record<string, unknown>) ?? {};
    return {
      id: el.id,
      type: 'image',
      position,
      data: {
        uploadId: el.uploadId ?? null,
        format: (style.format as string) ?? 'svg',
        displayId,
      } satisfies ImageNodeData,
      zIndex: el.zIndex,
      style: { width: w, height: h },
    };
  }

  return {
    id: el.id,
    type: 'shape',
    position,
    data: {
      label: el.label ?? null,
      style: (el.style as Record<string, unknown>) ?? {},
      shapeType: el.elementType,
    } satisfies ElementNodeData,
    zIndex: el.zIndex,
    style: { width: w, height: h },
  };
}

export function dbConnectorToEdge(conn: DisplayConnector): Edge {
  return {
    id: conn.id,
    source: conn.sourceId,
    target: conn.targetId,
    sourceHandle: conn.sourceHandle ?? undefined,
    targetHandle: conn.targetHandle ?? undefined,
    label: conn.label ?? undefined,
    data: { style: (conn.style as Record<string, unknown>) ?? {} },
  };
}

export interface TagNodeData {
  tagId: string;
  label: string;
  thresholds: Array<{ min: number; max: number | null; color: string }>;
  binding: {
    id: string;
    dataSourceId: string;
    queryBuilder: {
      table: string;
      valueColumn: string;
      timeColumn: string;
      filterColumn: string;
      filterValue: string;
    };
    pollInterval: number;
    transform: { expression: string } | null;
    unitConfig: UnitConfig | null;
    enumMap: Record<string, string> | null;
  } | null;
  liveValue?: unknown;
  quality?: 'good' | 'error';
  [key: string]: unknown;
}

export interface TagRow {
  id: string;
  label: string;
  x: number;
  y: number;
  thresholds: unknown;
  binding: TagNodeData['binding'];
}

export function dbTagToNode(
  tag: TagRow,
  canvasWidth: number,
  canvasHeight: number,
): Node {
  const position = percentToPixels(tag.x, tag.y, canvasWidth, canvasHeight);
  return {
    id: tag.id,
    type: 'tag',
    position,
    data: {
      tagId: tag.id,
      label: tag.label,
      thresholds: (tag.thresholds as TagNodeData['thresholds']) ?? [],
      binding: tag.binding,
    } satisfies TagNodeData,
    zIndex: 10,
    draggable: true,
    selectable: true,
  };
}
```

- [ ] **Step 2: Update `src/app/displays/[slug]/canvas/nodes/TagNode.tsx`**

Replace the full file:

```ts
'use client';
import { memo } from 'react';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import { formatValue } from '@/lib/units';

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

- [ ] **Step 3: TypeScript check**

```bash
pnpm tsc --noEmit
```

Expected: No errors.

- [ ] **Step 4: Run all tests**

```bash
pnpm vitest run
```

Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/canvas/db-to-flow.ts src/app/displays/[slug]/canvas/nodes/TagNode.tsx
git commit -m "feat: update TagNodeData types and TagNode to use formatValue"
```

---

## Task 5: Extract TagConfigPanel + unit config UI

**Files:**
- Create: `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx`
- Modify: `src/app/displays/[slug]/canvas/PropertyPanel.tsx`

- [ ] **Step 1: Create `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx`**

This is the `TagConfigPanel` component extracted from `PropertyPanel.tsx`, with the "Unit" and "Decimal places" fields replaced by the structured unit config, transform preview, and enum map sections.

```tsx
'use client';
import { useState, useEffect } from 'react';
import { type Node, useReactFlow } from '@xyflow/react';
import { evaluate } from 'mathjs';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import { UNIT_REGISTRY, type UnitCategory, type UnitConfig, formatValue } from '@/lib/units';

function ThresholdRow({
  threshold,
  onChange,
  onRemove,
}: {
  threshold: { min: number; max: number | null; color: string };
  onChange: (t: typeof threshold) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex gap-1 items-center text-xs">
      <input type="number" placeholder="min" className="w-16 rounded border px-1 py-0.5"
        value={threshold.min}
        onChange={(e) => onChange({ ...threshold, min: Number(e.target.value) })} />
      <span>–</span>
      <input type="number" placeholder="max" className="w-16 rounded border px-1 py-0.5"
        value={threshold.max ?? ''}
        onChange={(e) => onChange({ ...threshold, max: e.target.value === '' ? null : Number(e.target.value) })} />
      <input type="color" className="h-6 w-8 cursor-pointer rounded border p-0"
        value={threshold.color}
        onChange={(e) => onChange({ ...threshold, color: e.target.value })} />
      <button onClick={onRemove} className="text-red-500 hover:text-red-700">✕</button>
    </div>
  );
}

function EnumMapRow({
  entryKey,
  value,
  onChange,
  onRemove,
}: {
  entryKey: string;
  value: string;
  onChange: (key: string, val: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex gap-1 items-center text-xs">
      <input type="text" placeholder="0" className="w-12 rounded border px-1 py-0.5"
        value={entryKey}
        onChange={(e) => onChange(e.target.value, value)} />
      <span>=</span>
      <input type="text" placeholder="Running" className="flex-1 rounded border px-1 py-0.5"
        value={value}
        onChange={(e) => onChange(entryKey, e.target.value)} />
      <button onClick={onRemove} className="text-red-500 hover:text-red-700">✕</button>
    </div>
  );
}

export function TagConfigPanel({ node }: { node: Node }) {
  const data = node.data as TagNodeData;
  const { setNodes } = useReactFlow();
  const [dataSources, setDataSources] = useState<Array<{ id: string; name: string }>>([]);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testLoading, setTestLoading] = useState(false);
  const [showEnumMap, setShowEnumMap] = useState(!!data.binding?.enumMap);
  const [transformPreview, setTransformPreview] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/data-sources')
      .then((r) => r.ok ? r.json() : [])
      .then(setDataSources)
      .catch(() => {});
  }, []);

  const expression = data.binding?.transform?.expression ?? '';
  const sampleValue = typeof data.liveValue === 'number' ? data.liveValue : 1000;

  useEffect(() => {
    if (!expression) { setTransformPreview(null); return; }
    const id = setTimeout(() => {
      try {
        const result = evaluate(expression, { value: sampleValue });
        if (typeof result === 'number' && isFinite(result)) {
          setTransformPreview(`raw ${sampleValue} → ${result}`);
        } else {
          setTransformPreview('invalid expression');
        }
      } catch {
        setTransformPreview('invalid expression');
      }
    }, 200);
    return () => clearTimeout(id);
  }, [expression, sampleValue]);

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
      unitConfig: null,
      enumMap: null,
    };
    updateTagData({ binding: { ...base, ...fields } });
  }

  function updateQb(field: keyof NonNullable<TagNodeData['binding']>['queryBuilder'], value: string) {
    const qb = data.binding?.queryBuilder ?? { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' };
    updateBinding({ queryBuilder: { ...qb, [field]: value } });
  }

  // Unit config
  const unitCategory = data.binding?.unitConfig?.category ?? '';
  const unitDetail = data.binding?.unitConfig?.detail ?? '';
  const unitDecimals = data.binding?.unitConfig?.decimals ?? 1;
  const categories = Object.keys(UNIT_REGISTRY) as UnitCategory[];
  const details = unitCategory in UNIT_REGISTRY
    ? Object.keys(UNIT_REGISTRY[unitCategory as UnitCategory])
    : [];
  const detailNames = unitCategory in UNIT_REGISTRY
    ? Object.fromEntries(
        Object.entries(UNIT_REGISTRY[unitCategory as UnitCategory]).map(
          ([k, v]) => [k, (v as { name: string }).name],
        ),
      )
    : {};
  const isBoolUnit = unitDetail === 'bool';

  function setUnitCategory(cat: string) {
    updateBinding({ unitConfig: cat ? { category: cat, detail: '', decimals: 1 } : null });
  }

  function setUnitDetail(detail: string) {
    if (!detail) {
      updateBinding({ unitConfig: { category: unitCategory, detail: '', decimals: 1 } });
      return;
    }
    updateBinding({
      unitConfig: { ...(data.binding?.unitConfig ?? { category: unitCategory, decimals: 1 }), detail } as UnitConfig,
    });
  }

  // Enum map
  const enumMap = data.binding?.enumMap ?? null;
  const enumEntries: Array<[string, string]> = enumMap ? Object.entries(enumMap) : [];

  function handleEnumEntryChange(index: number, key: string, val: string) {
    const next = enumEntries.map((e, i) => (i === index ? [key, val] : e)) as Array<[string, string]>;
    updateBinding({ enumMap: Object.fromEntries(next) });
  }

  function addEnumEntry() {
    const next: Array<[string, string]> = [...enumEntries, ['', '']];
    updateBinding({ enumMap: Object.fromEntries(next) });
  }

  function removeEnumEntry(index: number) {
    const next = enumEntries.filter((_, i) => i !== index);
    updateBinding({ enumMap: next.length > 0 ? Object.fromEntries(next) : null });
    if (next.length === 0) setShowEnumMap(false);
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

  const previewDisplay = unitDetail
    ? formatValue(sampleValue, data.binding?.unitConfig ?? null, null)
    : null;

  return (
    <div className="absolute right-3 top-14 z-50 w-72 rounded-lg border bg-white p-3 shadow-lg text-xs space-y-3 overflow-y-auto max-h-[80vh]">
      <div className="font-semibold text-gray-700">Tag Config</div>

      <label className="block">
        <span className="text-gray-500">Label</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={data.label}
          onChange={(e) => updateTagData({ label: e.target.value })} />
      </label>

      <div>
        <div className="text-gray-500 mb-1">Thresholds</div>
        <div className="space-y-1">
          {data.thresholds.map((t, i) => (
            <ThresholdRow key={i} threshold={t}
              onChange={(v) => updateTagData({ thresholds: data.thresholds.map((x, j) => j === i ? v : x) })}
              onRemove={() => updateTagData({ thresholds: data.thresholds.filter((_, j) => j !== i) })} />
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
            {transformPreview && (
              <p className="text-gray-500 text-[10px]">{transformPreview}</p>
            )}

            <div className="border-t pt-1 mt-1">
              <div className="text-gray-500 mb-1">Unit</div>
              <select className="w-full rounded border px-2 py-1"
                value={unitCategory}
                onChange={(e) => setUnitCategory(e.target.value)}>
                <option value="">— none —</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              {unitCategory && (
                <select className="mt-1 w-full rounded border px-2 py-1"
                  value={unitDetail}
                  onChange={(e) => setUnitDetail(e.target.value)}>
                  <option value="">— select —</option>
                  {details.map((d) => (
                    <option key={d} value={d}>{(detailNames as Record<string, string>)[d]}</option>
                  ))}
                </select>
              )}
              {unitDetail && !isBoolUnit && (
                <label className="block mt-1">
                  <span className="text-gray-500">Decimals</span>
                  <input type="number" min={0} max={6} className="mt-0.5 w-16 rounded border px-2 py-1"
                    value={unitDecimals}
                    onChange={(e) => updateBinding({
                      unitConfig: { ...(data.binding!.unitConfig!), decimals: Number(e.target.value) },
                    })} />
                </label>
              )}
              {previewDisplay && (
                <p className="text-gray-500 text-[10px] mt-0.5">Preview: "{previewDisplay}"</p>
              )}
            </div>

            <div className="border-t pt-1 mt-1">
              {!showEnumMap && !enumMap ? (
                <button
                  className="text-blue-600 hover:underline"
                  onClick={() => { setShowEnumMap(true); addEnumEntry(); }}>
                  + Add enum map
                </button>
              ) : (
                <>
                  <div className="text-gray-500 mb-1">Enum map</div>
                  <div className="space-y-1">
                    {enumEntries.map(([k, v], i) => (
                      <EnumMapRow key={i} entryKey={k} value={v}
                        onChange={(key, val) => handleEnumEntryChange(i, key, val)}
                        onRemove={() => removeEnumEntry(i)} />
                    ))}
                  </div>
                  <button onClick={addEnumEntry} className="mt-1 text-blue-600 hover:underline">
                    + Add entry
                  </button>
                </>
              )}
            </div>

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

- [ ] **Step 2: Update `src/app/displays/[slug]/canvas/PropertyPanel.tsx`**

Remove the `ThresholdRow` and `TagConfigPanel` component definitions (lines 11–206) and replace the import at the top with:

```tsx
'use client';
import { type Node, type Edge, useReactFlow } from '@xyflow/react';
import type { ElementNodeData } from '@/lib/canvas/db-to-flow';
import { TagConfigPanel } from './nodes/TagConfigPanel';
```

The `PropertyPanel` function body stays the same. The portion that checks `selectedNode?.type === 'tag'` already delegates to `TagConfigPanel` — it now imports it from the new file instead of defining it locally.

The rest of the file (the shape/connector panel logic and the `Field` helper) remains completely unchanged.

- [ ] **Step 3: TypeScript check**

```bash
pnpm tsc --noEmit
```

Expected: No errors.

- [ ] **Step 4: Run all tests**

```bash
pnpm vitest run
```

Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx \
        src/app/displays/[slug]/canvas/PropertyPanel.tsx
git commit -m "feat: extract TagConfigPanel with unit config, transform preview, and enum map UI"
```

---

## Self-Review

**Spec coverage check:**

| Spec requirement | Task |
|---|---|
| `unit_config` JSONB on `tag_bindings` | Task 2 (schema + migration) |
| `enum_map` JSONB on `tag_bindings` | Task 2 (schema + migration) |
| Drop `tags.unit` and `tags.decimal_places` | Task 2 (schema + migration) |
| Unit registry TypeScript module | Task 1 |
| `formatValue()` with enum map, bool, scale, fallback | Task 1 |
| Binding API accepts `unitConfig` + `enumMap` | Task 3 |
| Bulk save API (`PUT /displays/:id/tags`) passes through `unitConfig`/`enumMap` | Task 2 Step 6 |
| `TagNodeData` + `TagRow` types updated | Task 4 |
| `TagNode` uses `formatValue()` | Task 4 |
| `TagConfigPanel` extracted to own file | Task 5 |
| Unit config dropdowns (category, detail, decimals) | Task 5 |
| Transform live preview (mathjs, debounced) | Task 5 |
| Enum map UI (toggle + key/value rows) | Task 5 |
| `DiagramCanvas` save payload includes `unitConfig`/`enumMap` | Task 2 Step 8 |
| `formatValue()` unit tests | Task 1 |
| Binding API `unitConfig`/`enumMap` round-trip tests | Task 3 |
| Migration column assertion tests | Task 2 |

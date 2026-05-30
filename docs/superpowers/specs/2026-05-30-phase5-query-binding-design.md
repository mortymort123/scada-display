# Phase 5 — DB Query Binding + Batched Polling Design Spec

**Date:** 2026-05-30
**Status:** Approved
**Phase:** 5 — Database Query Binding + Batched Polling

---

## Summary

Phase 5 adds three capabilities that work together: the tag query builder UI gets real schema-driven dropdowns (replacing text inputs), admins get a raw SQL authoring path, and the poll cycle moves from per-tag to per-display. Nothing in Phases 1–4 breaks — existing `queryBuilder` JSONB bindings keep working, and the `BatchDbPoller` class retains its emit-callback contract.

---

## Scope

**In scope:**
- `SchemaCache` module — per-data-source, 5-minute TTL, module-level singleton
- `GET /api/data-sources/[id]/schema` endpoint — drives dropdowns in `TagConfigPanel`
- `POST /api/admin/data-sources/[id]/schema/refresh` — admin manual schema refresh
- `displays.refresh_interval` column — designer-set default, viewer can override per session
- `tag_bindings.query_mode` + `query_text` columns — enables raw SQL path
- `tag_bindings.poll_interval` column — **dropped** (superseded by display-level interval)
- `BatchDbPoller` restructured to be per-display with a single display-level timer
- Raw SQL individual-polling path added to `BatchDbPoller`
- `TagConfigPanel` query builder: text inputs → dropdowns + generated query preview
- Admin-only raw SQL textarea with inline validation feedback
- Refresh interval dropdown in display toolbar
- Manual refresh button in display toolbar
- Operational docs for `scada_reader` PostgreSQL role added to `docs/operations.md`

**Out of scope:**
- Cross-display polling deduplication
- `scada_reader` DB role as a migration (documented as operational setup only)
- Parameterised raw SQL (`query_params` column deferred)

---

## DB Schema Changes

### Migration 6 — `displays.refresh_interval`

```sql
ALTER TABLE scada_app.displays
  ADD COLUMN refresh_interval INT NOT NULL DEFAULT 10;
```

Valid range enforced in the API: min 1, max 3600. Default 10 seconds.

### Migration 7 — `tag_bindings` restructure

```sql
ALTER TABLE scada_app.tag_bindings
  ADD COLUMN query_mode VARCHAR(20) NOT NULL DEFAULT 'builder',
  ADD COLUMN query_text TEXT,
  DROP COLUMN poll_interval;
```

- `query_mode`: `'builder'` | `'raw'`
- `query_text`: non-null only when `query_mode = 'raw'`
- `poll_interval`: removed — interval now lives on `displays.refresh_interval`

### Drizzle schema updates

```ts
// displays table
refreshInterval: integer('refresh_interval').notNull().default(10),

// tagBindings table
queryMode: varchar('query_mode', { length: 20 }).notNull().default('builder'),
queryText: text('query_text'),
// pollInterval: removed
```

`queryBuilder` JSONB stays as-is. `queryText` is nullable; exactly one of `queryBuilder` fields or `queryText` is populated depending on `queryMode`.

---

## Schema Introspection

### `src/lib/schema-cache.ts`

Module-level singleton. Queries `information_schema.columns` on the **process DB** (`PROCESS_DATABASE_URL`), not the app DB.

```ts
interface Column { name: string; type: string; }
interface SchemaInfo { tables: Record<string, Column[]>; }

const cache = new Map<string, { data: SchemaInfo; fetchedAt: number }>();
const TTL_MS = 5 * 60 * 1000;

export async function getSchema(dataSourceId: string): Promise<SchemaInfo>
export function invalidateSchema(dataSourceId: string): void
```

`getSchema` checks the cache first; if missing or stale, acquires a pool from `dataSourceManager` and runs:

```sql
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position
```

### API Endpoints

- `GET /api/data-sources/[id]/schema` — designer+ auth. Calls `getSchema`, returns `SchemaInfo`. Called by `TagConfigPanel` when data source is selected.
- `POST /api/admin/data-sources/[id]/schema/refresh` — admin only. Calls `invalidateSchema` then `getSchema`, returns fresh schema.

---

## Query Builder UI (`TagConfigPanel`)

### State additions

```ts
const [schemaInfo, setSchemaInfo] = useState<SchemaInfo | null>(null);
const [schemaLoading, setSchemaLoading] = useState(false);
```

When `dataSourceId` changes (or is first set), fetch `/api/data-sources/[id]/schema` and store in `schemaInfo`. While loading, dropdowns show a disabled "Loading…" option.

### Builder mode (designer and admin)

- **Table dropdown** — options from `Object.keys(schemaInfo.tables)`
- **Value column dropdown** — all columns from selected table (no type filter — status and enum tags use `varchar`/`boolean` columns, so filtering to numeric would break them)
- **Time column dropdown** — all columns from selected table
- **Filter column dropdown** — all columns from selected table
- **Filter value** — stays as a text input (e.g. `TEMP-AHU-01`)
- **Generated query preview** — read-only `<pre>` block, updates live as dropdowns change:
  ```
  SELECT {valueColumn} FROM {table}
  WHERE {filterColumn} = $1
  ORDER BY {timeColumn} DESC LIMIT 1
  ```
  Shown in grayed italic when any field is empty.

### Raw SQL mode (admin only)

Conditionally rendered when `session.user.role === 'admin'`.

- Mode toggle: `[Builder] [Raw SQL]` — two-button toggle, visible to admins only
- Raw SQL selected: textarea replaces all dropdowns
- Placeholder: `SELECT value FROM sensor_readings WHERE sensor_id = 'TEMP-AHU-01' ORDER BY ts DESC LIMIT 1`
- UI hint: "Alias your value column as `value`"
- Inline validation on blur: keyword-blocklist check client-side, error banner if invalid
- Generated query preview hidden in raw mode (textarea is the query)
- Server re-validates on save

### Raw SQL validation (client + server)

```ts
function validateRawQuery(sql: string): { valid: boolean; error?: string } {
  const normalized = sql.trim().toUpperCase();
  if (!normalized.startsWith('SELECT') && !normalized.startsWith('WITH')) {
    return { valid: false, error: 'Query must be a SELECT statement' };
  }
  const forbidden = ['INSERT ', 'UPDATE ', 'DELETE ', 'DROP ', 'ALTER ',
    'TRUNCATE ', 'CREATE ', 'GRANT ', 'REVOKE ', 'COPY ', 'EXECUTE ',
    'PG_SLEEP', 'PG_READ_FILE', 'LO_IMPORT', 'LO_EXPORT'];
  for (const kw of forbidden) {
    if (normalized.includes(kw)) {
      return { valid: false, error: `Query must not contain ${kw.trim()}` };
    }
  }
  return { valid: true };
}
```

This function lives in `src/lib/query-validation.ts` and is imported by both the API route (server) and the TagConfigPanel (client).

### Test button

Works for both modes:
- Builder mode: calls existing `POST /api/tags/test` with structured builder config
- Raw mode: calls the same endpoint with `{ queryMode: 'raw', queryText }` — new branch in the endpoint

---

## Poller Architecture

### `BatchDbPoller` restructured

The class no longer maintains one interval per group. It accepts a single `intervalSeconds` at start time and fires one display-level timer per instance.

```ts
interface TagBindingRow {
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

class BatchDbPoller {
  private builderGroups: Map<string, BuilderGroup>;  // keyed: dsId:table:filterCol:valCol:timeCol
  private rawBindings: Map<string, RawBinding>;       // keyed by tagId
  private timer: ReturnType<typeof setInterval> | null;

  constructor(private readonly emit: (update: TagUpdate) => void) {}

  startForDisplay(bindings: TagBindingRow[], intervalSeconds: number): void
  stop(): void                                // clears all groups and timer
  setInterval(intervalSeconds: number): void  // restarts timer at new rate
  async pollNow(): Promise<void>              // fires all groups once, does not touch timer
  getBatchUpdate(tagIds: string[]): TagUpdate[]
}
```

On each tick (and on `pollNow()`):
1. Fire one `DISTINCT ON` query per builder group (existing logic)
2. Fire one individual query per raw binding (new path)

### Raw binding polling

Each `RawBinding` stores `{ tagId, dataSourceId, queryText }`. On each tick:

```ts
await client.query('BEGIN READ ONLY');
await client.query("SET LOCAL statement_timeout = '5000ms'");
const result = await client.query(queryText);
// Expects result.rows[0].value — convention documented in UI
```

Errors emit `{ quality: 'error' }` for the tag, same as builder-group errors.

### Per-display poller registry (`server.ts`)

The current `server.ts` uses one global `BatchDbPoller` instance and a `tagToDisplay: Map<tagId, displayId>` to route emitted updates to the right Socket.io room. This is replaced by one `BatchDbPoller` per active display — each instance's emit callback already knows its display, so `tagToDisplay` is eliminated.

```ts
const pollers = new Map<string, BatchDbPoller>();
// viewerIntervals: displayId → Map<socket.id, intervalSeconds>
const viewerIntervals = new Map<string, Map<string, number>>();
```

**Interval semantics (stated decision):** The server uses `Math.min(...viewerIntervals.get(displayId).values())` as the effective poll interval. This means one viewer selecting 1s forces the process DB to be polled at 1s for that display regardless of other viewers' preferences. This is intentional — the faster viewer gets their data; slower viewers receive more frequent updates than they asked for, which is harmless. This differs from Grafana's per-tab client-side polling; the tradeoff is that our server-push model cannot isolate viewer intervals without maintaining separate per-viewer query cycles.

**On first viewer subscribes to display:**
1. Fetch display row (gets `refresh_interval`)
2. Fetch bindings for display
3. Create `new BatchDbPoller((update) => io.to(displayId).emit('tag_update', update))`
4. Call `poller.startForDisplay(bindings, refresh_interval)`
5. Register `socket.id` → `refresh_interval` in `viewerIntervals`
6. Send initial snapshot via `poller.getBatchUpdate(tagIds)` to this socket

**On additional viewer subscribes:**
- Register `socket.id` → `display.refresh_interval` in `viewerIntervals` for this display
- Recalculate effective interval: `Math.min(...viewerIntervals.get(displayId).values())`
- Call `poller.setInterval(effective)` if changed
- Send initial snapshot to this socket

**On viewer sends `setRefreshInterval`:**
- Update `socket.id` entry in `viewerIntervals`
- Recalculate and call `poller.setInterval(effective)` if changed

**On viewer disconnects or unsubscribes:**
- Remove `socket.id` from `viewerIntervals` for this display
- If no viewers remain: call `poller.stop()` and delete from `pollers`; delete `viewerIntervals` entry
- Otherwise: recalculate and adjust poller interval

**On viewer sends `refreshNow`:**
- Call `poller.pollNow()` — fires all groups immediately without touching the timer

---

## Refresh Interval UX

### Display toolbar

```
Refresh: [10s ▾]   [↺ Refresh]
```

- Dropdown options: 1s / 5s / 10s / 30s / 1m / 5m / Off
- "Off" (`interval: 0`) pauses polling for that viewer; their entry is removed from the min-calculation
- Default shown is `display.refresh_interval`
- Viewer selection stored in `sessionStorage` keyed by `displayId`; on reconnect the client re-announces their last selected interval

### Designer setting

In the display settings panel: a "Default refresh interval" field sets `displays.refresh_interval`. Persisted via `PATCH /api/displays/[id]`. Valid range: 1–3600 seconds.

### WebSocket protocol additions

**Client → server:**
- `{ type: 'subscribe', displayId, refreshInterval?: N }` — `refreshInterval` is new (optional, defaults to stored value)
- `{ type: 'setRefreshInterval', displayId, interval: N }` — change interval for this viewer's session
- `{ type: 'refreshNow', displayId }` — trigger immediate poll

No new server→client messages. The server polls faster or slower silently.

---

## API Changes

### `PUT /api/tags/[id]/binding`

- `pollInterval` field removed
- `queryMode: z.enum(['builder', 'raw']).default('builder')` added
- `queryText: z.string().min(1).nullable().optional()` added
- Raw mode requires admin role — return 403 if `queryMode === 'raw'` and role is not admin
- Server-side validation: if raw mode, run `validateRawQuery(queryText)` and return 400 if invalid

### `POST /api/tags/test`

New raw mode branch:
- If body includes `queryMode: 'raw'` and `queryText`, validate keywords then run the query directly with `BEGIN READ ONLY` + `statement_timeout = 3000ms`
- Returns `{ value, timestamp }` same shape as builder mode

### `PATCH /api/displays/[id]`

- Add `refreshInterval: z.number().int().min(1).max(3600).optional()` to the body schema

### `GET /api/displays/[slug]` and display load routes

- Include `refreshInterval` in the returned display object

---

## Operational Documentation

`docs/operations.md` will gain a new section documenting the recommended `scada_reader` PostgreSQL role:

```sql
CREATE ROLE scada_reader LOGIN PASSWORD '...';
GRANT CONNECT ON DATABASE process_data TO scada_reader;
GRANT USAGE ON SCHEMA public TO scada_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO scada_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO scada_reader;
ALTER ROLE scada_reader SET statement_timeout = '5s';
```

The app already enforces `BEGIN READ ONLY` + `SET LOCAL statement_timeout` at the session level. The `scada_reader` role adds a second layer at the DB level but is not required for the app to function.

---

## File Map

| New / changed | Purpose |
|---|---|
| `src/lib/schema-cache.ts` | SchemaCache singleton |
| `src/lib/query-validation.ts` | `validateRawQuery` shared by API + client |
| `src/lib/batch-db-poller.ts` | Per-display restructure, raw path, `pollNow()` |
| `src/lib/db/schema.ts` | Add `refreshInterval`, `queryMode`, `queryText`; drop `pollInterval` |
| `drizzle/0006_*.sql` | Migration: `displays.refresh_interval` |
| `drizzle/0007_*.sql` | Migration: `tag_bindings` restructure |
| `src/app/api/data-sources/[id]/schema/route.ts` | GET schema endpoint |
| `src/app/api/admin/data-sources/[id]/schema/refresh/route.ts` | POST admin refresh |
| `src/app/api/tags/[id]/binding/route.ts` | Add queryMode/queryText, remove pollInterval |
| `src/app/api/tags/test/route.ts` | Add raw SQL branch |
| `src/app/api/displays/[id]/route.ts` | Add refreshInterval to PATCH |
| `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx` | Dropdowns, raw mode, preview |
| Display toolbar component | Refresh interval dropdown + manual refresh button |
| `server.ts` | Per-display poller registry, WebSocket message handlers |
| `docs/operations.md` | scada_reader role documentation |

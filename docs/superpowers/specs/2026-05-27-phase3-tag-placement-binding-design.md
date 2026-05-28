# Phase 3 — Tag Placement + Basic Data Binding

**Date:** 2026-05-27  
**Status:** Approved  
**Scope:** Approach B — full Phase 3 minus LISTEN/NOTIFY (deferred to Phase 6)

---

## Goal

Designers can place data tags on a display, bind them to queries against configured process databases, and operators see live numeric values with threshold-based coloring.

---

## Deferred to Later Phases

| Item | Phase |
|------|-------|
| LISTEN/NOTIFY (`poll_interval = 0`) | Phase 6 (stale + reconnect) |
| `display_type` variants (status, gauge, sparkline) | Phase 8 |
| `detail_config` / click-through detail panels | Phase 8 |
| `visibility_rule` conditional visibility | Phase 13 |
| Schema introspection dropdowns in query builder | Future enhancement |

---

## 1. Database Schema

Three new tables added to the `scada_app` schema via Drizzle migration.

### 1.1 `data_sources`

Admin-managed process database connection configs.

```sql
CREATE TABLE scada_app.data_sources (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          VARCHAR(255) NOT NULL,
    host          VARCHAR(255) NOT NULL,
    port          INTEGER NOT NULL DEFAULT 5432,
    database      VARCHAR(255) NOT NULL,
    schema        VARCHAR(255) NOT NULL DEFAULT 'public',
    username      VARCHAR(255) NOT NULL,
    password_enc  TEXT NOT NULL,       -- AES-256-GCM encrypted; never returned by API
    ssl_mode      VARCHAR(20) NOT NULL DEFAULT 'require',
                  -- 'disable' | 'require' | 'verify-full'
    created_by    UUID REFERENCES scada_app.users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 1.2 `tags`

Visual data-bound overlays placed on a display canvas.

```sql
CREATE TABLE scada_app.tags (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_id     UUID NOT NULL REFERENCES scada_app.displays(id) ON DELETE CASCADE,
    label          VARCHAR(255) NOT NULL,
    x              FLOAT NOT NULL,   -- 0–100, percentage of canvas width
    y              FLOAT NOT NULL,   -- 0–100, percentage of canvas height
    unit           VARCHAR(50),      -- e.g. '°C', 'bar', 'rpm'
    decimal_places INT NOT NULL DEFAULT 1,
    thresholds     JSONB NOT NULL DEFAULT '[]',
                   -- [{"min": 0, "max": 50, "color": "#22c55e"},
                   --  {"min": 50, "max": 80, "color": "#eab308"},
                   --  {"min": 80, "max": null, "color": "#ef4444"}]
                   -- max: null means no upper bound.
                   -- First matching range wins (evaluated in order).
                   -- If no range matches, no threshold color applied.
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**Coordinate system:** `x` and `y` are stored as percentages (0–100) of the canvas dimensions, consistent with `display_elements.x/y`. The existing `percentToPixels` / `pixelsToPercent` utility in `src/lib/canvas/percent-convert.ts` is reused for conversion at the canvas boundary. Note: dd01 contains a misleading "coordinate system note" that implies absolute pixels are stored — the actual code stores percentages. That note should be disregarded.

**Omissions vs. schema.md:** `layer_id` is omitted (`display_layers` is deprecated). `display_type`, `element_type`, `detail_config`, `visibility_rule` are deferred. These columns can be added in later phases without breaking existing rows.

### 1.3 `tag_bindings`

One-to-one with `tags`. Defines how a tag fetches its value.

```sql
CREATE TABLE scada_app.tag_bindings (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tag_id           UUID UNIQUE NOT NULL REFERENCES scada_app.tags(id) ON DELETE CASCADE,
    data_source_id   UUID NOT NULL REFERENCES scada_app.data_sources(id) ON DELETE RESTRICT,
    query_builder    JSONB NOT NULL,
                     -- {
                     --   "table": "sensor_readings",
                     --   "value_column": "value",
                     --   "time_column": "recorded_at",
                     --   "filter_column": "sensor_id",
                     --   "filter_value": "TEMP-001"
                     -- }
    poll_interval    INT NOT NULL DEFAULT 5,  -- seconds; minimum 1
    transform        JSONB,
                     -- {"expression": "value * 0.01"}
                     -- Server-side mathjs.evaluate(expr, { value }) with a plain scope
                     -- object — only the 'value' variable is injected; no mathjs import()
                     -- or createUnit() is called, limiting the available surface.
                     -- null = pass raw value through.
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## 2. Credential Encryption

Data source passwords are encrypted with **AES-256-GCM** using Node.js `crypto` (no new dependency). The encryption key is read from `DATA_SOURCE_SECRET` env var (base64-encoded, 32 bytes). The server exits at startup if this var is missing or too short.

```ts
// src/lib/crypto.ts
const ALGO = 'aes-256-gcm' as const;

// key() is called at encrypt/decrypt time (not module load) so tests can set
// DATA_SOURCE_SECRET after module import without a stale cached value.
function key(): Buffer {
  return Buffer.from(env().DATA_SOURCE_SECRET, 'base64').subarray(0, 32);
}

export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString('base64')).join('.');
}

export function decrypt(stored: string): string {
  const parts = stored.split('.');
  if (parts.length !== 3) throw new Error('invalid ciphertext format');
  const [iv, tag, ct] = parts.map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv(ALGO, key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
```

`password_enc` is set on write, decrypted only inside `DataSourceManager.getPool()`, and **never returned in any API response**.

---

## 3. API

### 3.1 Data Sources (admin only)

```
GET    /api/admin/data-sources              List all (password_enc excluded from response)
POST   /api/admin/data-sources              Create
                                            Body: { name, host, port, database, schema,
                                                    username, password, sslMode }
GET    /api/admin/data-sources/:id          Get one (no password)
PUT    /api/admin/data-sources/:id          Update — password omitted = keep existing
DELETE /api/admin/data-sources/:id          Delete — 400 if any tag_bindings reference it
GET    /api/admin/data-sources/:id/test     Test connection
                                            Returns: { ok: true } | { ok: false, error: "..." }
```

### 3.2 Tags (designer+)

```
GET    /api/displays/:id/tags               List tags with binding inlined
POST   /api/displays/:id/tags               Create tag (legacy single-create)
                                            Body: { label, x, y, unit?, decimalPlaces?,
                                                    thresholds? }
PUT    /api/displays/:id/tags               Full-replace tags + bindings (grafana-style save)
                                            Body: { tags: [...] } — delete-then-insert.
                                            Primary bulk save path used by the editor.
PUT    /api/tags/:id                        Update tag (label, x, y, unit,
                                            decimalPlaces, thresholds)
PUT    /api/tags/:id/binding                Set/replace binding
                                            Body: { dataSourceId, queryBuilder,
                                                    pollInterval, transform? }
DELETE /api/tags/:id                        Delete tag + binding (cascade)
POST   /api/tags/test                       Test binding with body-supplied config
                                            (no saved tag required)
                                            Body: { dataSourceId, queryBuilder, transform? }
                                            Returns: { value, timestamp } | { error }
POST   /api/tags/:id/test                   Test saved tag binding (legacy; kept but
                                            no longer called by the UI)
```

**Tag save strategy (updated by grafana-style save, 2026-05-29):** The editor holds all canvas state in React Flow; nothing touches the backend until the designer clicks Save. On Save, two sequential calls are made: `PUT /api/displays/:id/elements` (shapes/connectors) then `PUT /api/displays/:id/tags` (tags + bindings, full-replace). The fine-grained CRUD endpoints (`PUT /api/tags/:id`, `PUT /api/tags/:id/binding`) are kept for future use but are no longer called by the UI.

**Test endpoint security:** Both `/test` endpoints enforce `SET LOCAL statement_timeout = '3s'` and `SET LOCAL TRANSACTION READ ONLY` on the connection before executing.

---

## 4. Frontend

### 4.1 TagNode (React Flow custom node)

New `TagNode` component added to the `nodeTypes` map in `DiagramCanvas`. Renders as a compact chip:

```
┌─────────────────────┐
│ Zone 3 Temp         │  ← label (small, muted)
│ 72.4 °C             │  ← value + unit (JetBrains Mono)
└─────────────────────┘
```

- **Phase 3 tags are numeric-only.** `value` is expected to be a JS `number` after any server-side transform. String/boolean values arriving from the DB are coerced with `Number(value)`; if the result is `NaN` the tag displays `ERR`. Non-numeric display types (status, gauge, sparkline) are deferred to Phase 8.
- Border color set by threshold evaluation (first matching range wins; no match = no color override)
- No resize handle — fixed width, auto-height
- Draggable in edit mode; non-interactive in view mode
- Shows `–` when no value is cached yet, `ERR` on socket error or non-numeric value
- Stored in the React Flow `nodes` array (type: `'tag'`) alongside shape/image nodes. `useCanvasSave` filters them out by type when building the elements payload, so `PUT /api/displays/:id/elements` never touches tag nodes.

**Tag position in React Flow:** Converted from DB percentages to canvas pixels using `percentToPixels(tag.x, tag.y, canvasWidth, canvasHeight)` when loading (`dbTagToNode()`), and back with `pixelsToPercent` in `handleSave` before sending to `PUT /api/displays/:id/tags`.

**Drag-to-reposition:** Dragging updates local React Flow node position only. Position is converted to percentages and persisted on the next Save click via `PUT /api/displays/:id/tags` (grafana-style deferred save). There is no `onNodeDragStop` API call.

### 4.2 Tag Tool in EditorToolbar

New `tag` entry in `ActiveTool`. When active, a click on the canvas pane:

1. Converts the click coordinates to canvas percentages via `pixelsToPercent`
2. Calls `placeTag(xPct, yPct)` — creates a new node locally with a fresh `uuid()` and adds it to React Flow state via `setNodes()`. No API call.
3. Switches back to the `select` tool automatically.

The tag is not persisted until the designer clicks Save (`PUT /api/displays/:id/tags`).

### 4.3 Tag Config Panel (inside PropertyPanel)

When a `TagNode` is selected, the `PropertyPanel` renders tag-specific controls. All fields write directly into React Flow node data via `setNodes()` on every `onChange` — no local panel state, no blur-save calls.

1. **Label** — text input (writes to node data immediately)
2. **Unit** — text input (writes to node data immediately)
3. **Decimal places** — number input 0–4 (writes to node data immediately)
4. **Thresholds** — list of `{ min, max, color }` rows with add/remove and color picker (writes to node data immediately)
5. **Data binding section:**
   - Data source — dropdown populated from `GET /api/admin/data-sources` (designers can read but not manage). If the list is empty, the dropdown is replaced with a non-interactive message: "No data sources configured — ask an admin to add one."
   - Table, value column, time column, filter column, filter value — text inputs
   - Poll interval — number input (seconds, min 1)
   - Transform expression — text input (optional)
   - **Test** button → calls `POST /api/tags/test` (body-supplied config — no saved tag required), shows inline value or error
   - ~~Apply binding button~~ — removed; binding is saved as part of the grafana-style Save click
6. **Delete tag** button — removes the node from local state immediately; deletion is persisted on Save (tag absent from PUT payload = deleted)

### 4.4 Data Sources Admin Page

New `/admin/data-sources` page (admin-only, enforced by existing middleware):

- Table listing all data sources (name, host, database, ssl_mode, created_by)
- Create / Edit dialog with full form fields
- Delete button (disabled with tooltip if data source is in use)
- **Test connection** button per row → inline success/error feedback

### 4.5 TagOverlay in DisplayViewer (viewer mode)

`DisplayViewer` renders a `TagOverlay` component that positions tag chips over the canvas using absolute CSS positioning. Positions converted from percentages to screen pixels using the canvas element's rendered `getBoundingClientRect()`. Values updated in real time via Socket.io `tag_update` / `batch_update` events.

The React Flow canvas is not rendered in viewer mode — `TagOverlay` renders over the static background image/canvas display.

---

## 5. Server-Side Pipeline

### 5.1 DataSourceManager

Singleton created in `server.ts` at startup. Holds one `pg.Pool` per data source, created lazily on first use and destroyed after 5 minutes of idle (no active subscribers).

```ts
class DataSourceManager {
  private pools: Map<string, pg.Pool> = new Map();

  async getPool(dataSourceId: string): Promise<pg.Pool>
  async testConnection(dataSourceId: string): Promise<void>  // loads config from DB, then probes
  async testWithConfig(config: {                             // probes without a DB lookup
    host: string; port: number; database: string;
    username: string; password: string;
    sslMode: 'disable' | 'require' | 'verify-full';
  }): Promise<void>
  destroyPool(dataSourceId: string): void
}
```

Decrypts `password_enc` at pool creation time using `decrypt()`. The plaintext password never leaves the server process memory. On pool creation, a probe query (`BEGIN READ ONLY; SELECT 1; ROLLBACK`) validates connectivity and read-only access.

`testWithConfig` is used by `POST /api/admin/data-sources/test` to test raw credentials before a data source record is saved. It builds a temporary pool, runs the probe, then destroys the pool — no DB lookup required.

### 5.2 BatchDbPoller

One instance shared across all active displays. Tags are grouped by `(dataSourceId, table, pollInterval)`. Each group fires one `DISTINCT ON` query per cycle, distributing results to individual tags. Transforms applied server-side with `mathjs.evaluate()` sandboxed to the `value` variable.

```ts
class BatchDbPoller {
  startForDisplay(displayId: string, bindings: TagBindingWithDataSource[]): void
  stopForDisplay(displayId: string): void
}
```

Poll cycle (per group):

```sql
SELECT DISTINCT ON (filter_column)
  filter_column  AS filter_val,
  value_column   AS value
FROM table
WHERE filter_column = ANY($1)
ORDER BY filter_column, time_column DESC
```

With `SET LOCAL statement_timeout = '5s'` and `SET LOCAL TRANSACTION READ ONLY` per query execution.

On success: update in-memory value cache, broadcast `tag_update` via Socket.io.  
On error: set `quality = 'error'`, broadcast `error` event per tag in the group.

### 5.3 In-Memory Value Cache

`Map<tagId, { value: unknown; timestamp: number; quality: 'good' | 'error' }>` held in `BatchDbPoller`. Volatile — rebuilt from first poll cycle after server restart. On new subscriber connect, `batch_update` is emitted immediately with all cached values for that display so the viewer doesn't wait for the next cycle.

### 5.4 Socket.io Protocol

Extends the existing scaffold in `server.ts`:

```
Client → Server:
  { type: "subscribe",   displayId: "uuid" }
  { type: "unsubscribe", displayId: "uuid" }

Server → Client:
  { type: "batch_update", updates: [{ tagId, value, timestamp, quality }, ...] }
  { type: "tag_update",   tagId, value, timestamp, quality }
  { type: "error",        tagId, message }
```

On `subscribe`: enforce display-level ACL (DD15) — check `display_access` rows for the subscribing user; emit an `error` event and return if access is denied. Then load tags + bindings from DB, call `BatchDbPoller.startForDisplay()`, emit `batch_update` of current cache.  
On `unsubscribe` / disconnect: call `BatchDbPoller.stopForDisplay()`.  
Socket rooms keyed by `displayId` — `io.to(displayId).emit(...)` reaches all viewers of a display.

---

## 6. Security

| Concern | Mitigation |
|---------|-----------|
| Credential storage | AES-256-GCM encryption; key from env; plaintext never in DB or API response |
| Process DB queries | `SET LOCAL TRANSACTION READ ONLY` + `statement_timeout = '5s'` on every query |
| Connection probe | `BEGIN READ ONLY; SELECT 1; ROLLBACK` at pool creation to validate read-only access |
| Data source management | Admin-only endpoints; designers can read the list (for tag config) but not write |
| Missing env var | Server exits at startup with clear error if `DATA_SOURCE_SECRET` is absent or < 32 bytes |
| SSRF | Admins are trusted; no host allowlist is enforced. Admins can target any host reachable from the server. This is an accepted risk for the admin role. |

---

## 7. New Environment Variables

| Var | Required | Description |
|-----|----------|-------------|
| `DATA_SOURCE_SECRET` | Yes | Base64-encoded 32-byte AES key for data source credential encryption |

`PROCESS_DATABASE_URL` was originally planned for removal since data sources replace it, but it was retained as an optional env var for backwards compatibility. It is no longer used at runtime; the `DATA_SOURCE_SECRET` env var is the new required addition for this phase.

---

## 8. Files Affected (anticipated)

| File | Change |
|------|--------|
| `src/lib/db/schema.ts` | Add `dataSources`, `tags`, `tagBindings` Drizzle table definitions |
| `drizzle/0004_*.sql` | Migration adding the three new tables |
| `src/lib/crypto.ts` | New — AES-256-GCM encrypt/decrypt |
| `src/lib/env.ts` | Add `DATA_SOURCE_SECRET` validation |
| `src/lib/data-source-manager.ts` | New — `DataSourceManager` class |
| `src/lib/batch-db-poller.ts` | New — `BatchDbPoller` class |
| `server.ts` | Wire `DataSourceManager` and `BatchDbPoller`; extend Socket.io handlers |
| `src/app/api/admin/data-sources/route.ts` | New — list + create |
| `src/app/api/admin/data-sources/[id]/route.ts` | New — get, update, delete |
| `src/app/api/admin/data-sources/[id]/test/route.ts` | New — test connection |
| `src/app/api/displays/[id]/tags/route.ts` | New — list (`GET`), create (`POST`), full-replace (`PUT`) |
| `src/app/api/tags/[id]/route.ts` | New — update + delete tag |
| `src/app/api/tags/[id]/binding/route.ts` | New — set/replace binding |
| `src/app/api/tags/[id]/test/route.ts` | New — test saved binding |
| `src/app/api/tags/test/route.ts` | New — `POST /api/tags/test` body-supplied config (grafana-style save) |
| `src/app/api/admin/data-sources/test/route.ts` | New — `POST /api/admin/data-sources/test` pre-save credential test |
| `src/app/api/displays/[id]/route.ts` | Add `tags` array to GET response |
| `src/app/admin/data-sources/page.tsx` | New — data sources admin page |
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Add `tag` tool, `TagNode` to nodeTypes; grafana-style save |
| `src/app/displays/[slug]/canvas/nodes/TagNode.tsx` | New — TagNode component |
| `src/app/displays/[slug]/canvas/PropertyPanel.tsx` | TagConfigPanel: direct node writes, no Apply binding |
| `src/app/displays/[slug]/DisplayViewer.tsx` | `onEnterEdit` + `onSaveComplete` props (no TagOverlay — tags in React Flow) |
| `src/app/displays/[slug]/canvas/EditorToolbar.tsx` | Add `tag` to `ActiveTool` |
| `src/app/displays/[slug]/canvas/useCanvasSave.ts` | Exposes `save()` returning `boolean`; removes `scheduleSave` |
| `docs/dd01-diagram-canvas.md` | Fix misleading "coordinate system note" |

## Implementation Roadmap

### Phase 1 — Project Skeleton + Auth (1 week)

**Goal:** A running Next.js app with login, role enforcement, and an admin who can create users. No SCADA functionality yet — just the shell.

- Next.js project setup with TypeScript, Tailwind CSS, Prisma/Drizzle ORM
- Custom `server.ts` for Socket.io (WebSocket server attached to the HTTP server)
- PostgreSQL `scada_app` schema — run initial migration for `users`, `sessions`, `audit_log` tables only
- NextAuth.js with Credentials provider, bcrypt password hashing
- Login page, session cookie handling, JWT with role claim
- Middleware route protection: redirect unauthenticated → login, block viewers from `/*/edit`, block non-admins from `/admin/*`
- Admin bootstrap: create default admin from `ADMIN_PASSWORD` env var on first startup
- Admin panel: user management page (list, create, edit role, deactivate users)
- `/api/health` endpoint (DB connectivity check)
- **Deliverable:** Team can log in, admin can create viewer/designer accounts, roles are enforced on all routes.

---

### Phase 2 — Blank Canvas + Display Editor (1 week) ✅ COMPLETE

**Goal:** Designers can create displays on a blank canvas, draw shapes, upload images as elements, connect elements with edges, and configure display settings. Display CRUD works.

> **Implementation note:** This phase was redesigned from the original upload-first model. Displays start with a blank canvas (1920×1080 default). Shapes and images are first-class canvas elements, not background layers. `display_layers` was deprecated in favour of `display_elements`, `display_connectors`, and `display_uploads`.

- Database migration: `displays` table (with `diagram_width`/`diagram_height` repurposed as canvas dimensions), `display_uploads`, `display_elements`, `display_connectors` tables
- React Flow (`@xyflow/react`) used as the canvas engine — provides pan/zoom, node drag, edge drawing, and fit-view for free
- Three node types: `BackgroundNode` (white canvas boundary, non-interactive), `ShapeNode` (drawn shapes), `ImageNode` (uploaded images)
- Shape drawing: click-drag on the canvas with a shape tool selected (rect, ellipse, triangle, diamond, etc.) to create shapes
- Image upload: `POST /api/displays/:id/uploads` — SVG/PNG/JPEG, max 20MB; SVG sanitized via DOMPurify at upload and again at serve time; images placed as `ImageNode` elements centred on the canvas
- Canvas save: originally debounced (1 s) `PUT /api/displays/:id/elements`; reworked to explicit grafana-style Save button in Phase 3 (`useCanvasSave.save()` called on click, no auto-save) — full-replace transaction for elements + connectors
- `DisplaySettingsPanel`: edit display name, description, canvas dimensions; admin-only delete with confirmation dialog
- `PropertyPanel`: z-index controls for image nodes; full shape controls (label, fill, stroke, opacity, font size) for shape nodes
- `EditorToolbar`: Select (V), Shapes (S), Connector (L), Delete (D), Image (I) tools + save-status indicator
- Display CRUD API: create (default 1920×1080 canvas), list, get by slug, update metadata (`canvasWidth`/`canvasHeight`), delete (admin-only)
- Display list page: card grid with name, last updated
- **Deliverable:** Designers can draw shapes on a blank canvas, import SVG/PNG diagrams as image elements, connect elements with edges, and resize/delete displays. The canvas persists across page loads.

---

### Phase 3 — Tag Placement + Basic Data Binding (1.5 weeks) ✅ COMPLETE

**Goal:** Designers can place data tags on the diagram and bind them to database queries. Operators see live values.

> **Implementation note:** Data sources are admin-managed connection configs (host/port/database/credentials), stored in `data_sources` with AES-256-GCM encrypted passwords (`DATA_SOURCE_SECRET` env var). LISTEN/NOTIFY (`poll_interval = 0`) was deferred to Phase 6.

- Database migration: `data_sources` (connection configs), `tags`, `tag_bindings` tables
- Admin data sources page: `/admin/data-sources` — CRUD + test connection
- Tag CRUD API: create at (x, y) percentage position, update, delete
- Tag tool in editor: click canvas to place tag, drag to reposition, click to select → config panel
- Tag positions stored as percentage (0–100) of canvas dimensions
- Data binding: data source dropdown, query builder (table/columns/filter), transform expression, test button
- Server-side `BatchDbPoller`: groups tags by `(dataSourceId, table, pollInterval)`, fires one batched query per group per cycle
- Socket.io: client `subscribe`/`unsubscribe`, server pushes `tag_update` + `batch_update` messages
- In-memory value cache: immediately served to new viewers on connect
- `TagNode` rendering: numeric value + unit (JetBrains Mono), threshold border coloring
- **Deliverable:** Designers bind tags to database queries, operators see live values updating on the diagram with color-coded thresholds.

---

### Phase 4 — Unit System + Data Transforms (1 week)

**Goal:** Designers can configure how raw values are transformed and displayed — units, scaling, formatting.

- Transform engine: `mathjs` `evaluate()` with sandboxed `value` variable, server-side execution
- `transform` JSONB field on `tag_bindings`: expression string, applied after raw value extraction
- Unit registry: TypeScript module with all unit categories (temperature, pressure, electrical, flow, frequency, percentage, misc)
- `unit_config` JSONB field on `tag_bindings`: category, detail, decimals, prefix, suffix
- Client-side `formatValue()` function: applies unit symbol, decimal rounding, special formatters (boolean → ON/OFF)
- Designer UI: transform expression input with live preview ("raw 2430 → transformed 24.30"), unit category/detail dropdowns, decimal selector
- Enum mapping support: `enum_map` JSONB on tags for integer-to-string translation (VFD status codes)
- **Deliverable:** Raw Modbus register values display as human-readable "24.3 °C" or "Running" on the diagram.

---

### Phase 5 — Database Query Binding + Batched Polling (1 week)

**Goal:** Tags can also be bound to PostgreSQL queries, polled on a schedule, with a secure structured query builder.

- Schema introspection: on startup, query `information_schema.columns` and cache table/column metadata
- Structured query builder UI: table dropdown, value column dropdown, time column dropdown, filter column dropdown, filter value input — all populated from introspected schema
- Backend query generator: builds parameterized `SELECT ... WHERE filter = $1 ORDER BY time DESC LIMIT 1` from builder config
- `query_mode` field: `builder` (default for designers) vs `raw` (admin-only with keyword validation)
- Raw SQL validation: must start with `SELECT`/`WITH`, block `INSERT`/`UPDATE`/`DELETE`/`DROP`/`PG_SLEEP` keywords
- Read-only PostgreSQL role: `scada_reader` with `SELECT`-only grants, `statement_timeout = 5s`
- Batched DB poller: group tags by `(table, poll_interval)`, fire one `DISTINCT ON` query per group per cycle
- "Test query" button in designer UI: runs the generated query once, shows result count + sample value
- **Deliverable:** Designers pick tables and columns from dropdowns, queries are safe by construction, 30 sensors from one table = 1 query per cycle.

---

### Phase 6 — Stale Data Detection + Connection Health (1 week)

**Goal:** Operators can immediately see when data is outdated, and the connection status is always visible.

- `max_age_seconds` field on `tag_bindings` — configurable per binding
- Auto-default for DB queries: `maxAge = 2 × pollInterval`
- Server-side `StaleDetector` class: timer per tag, fires `quality: 'stale'` update if no new value within `maxAge`
- WebSocket message format updated: `{ tagId, value, timestamp, quality }` (quality = `good` | `stale` | `error`)
- Frontend stale rendering: dimmed opacity, pulsing border, yellow clock icon, human-readable age ("2m ago")
- Socket.io reconnection configuration: `reconnectionDelay: 1000`, `reconnectionDelayMax: 5000`, `randomizationFactor: 0.3`, `reconnectionAttempts: Infinity`
- On-reconnect logic: client re-emits `subscribe` for current display, server responds with `batch_update` of all current values
- Connection status indicator: green/yellow/red dot in the display header bar
- Designer data source test panel: run the configured query once and show result count + sample value, or for LISTEN/NOTIFY tags show the next notification payload received within 10 seconds
- **Deliverable:** Stale tags are visually distinct, reconnection is seamless, designers can verify bindings work before saving.

---

### Phase 7 — Clickable Detail Panels: Sensor History (1.5 weeks)

**Goal:** Clicking a sensor tag opens a slide-out panel with a historical trend chart and statistics.

- `detail_config` JSONB on tags: history table, sensor ID column, value column, time column, sensor ID, default window
- Detail panel component: slides in from right (400px), header with label/status, close button, click-outside dismiss
- `open_detail` / `close_detail` WebSocket messages
- `/api/tags/:id/history` endpoint: accepts `window` param (1h, 6h, 24h, 7d, 30d)
- Downsampling strategy: `date_trunc` with `AVG/MIN/MAX` for plain Postgres, `time_bucket` for TimescaleDB — target ~500 points per chart
- Statistics query: `MIN`, `MAX`, `AVG`, `STDDEV` over selected window
- Recharts `LineChart` with threshold `ReferenceLine` overlays
- Time window selector buttons (1h / 6h / 24h / 7d / 30d)
- Current value card with threshold bar and delta indicator
- **Deliverable:** Operators click a temperature sensor on the diagram and see its 24-hour trend, min/max/avg, and statistics — all self-contained, no external tools needed.

---

### Phase 8 — Clickable Detail Panels: VFD / Equipment Parameters (1.5 weeks)

**Goal:** Clicking a VFD or equipment tag opens a panel with live parameters grouped by category.

- `element_parameters` table: references `tag_bindings` or `data_sources` via FK (no inlined binding fields)
- Element parameter CRUD API: add, update, delete parameters on a tag
- Parameter configuration UI: name, key, group (operating/electrical/faults/config/maintenance), unit, format, enum map, display order
- Lazy-subscribe pattern: `open_detail` triggers DB polling for that element's parameters only
- `param_batch` / `param_update` WebSocket messages for parameter streaming
- `close_detail` triggers unsubscribe + stop polling for that element's parameters
- VFD detail panel: collapsible parameter groups, sorted by `display_order`, enum-mapped status values with color coding
- Mini trend chart within panel: dropdown to select any numeric parameter, reuses the history chart component
- Motor, valve, pump panels: same `EquipmentDetail` component with appropriate default parameter groups
- Generic detail panel: simple value card with sparkline for tags without a specialized type
- **Deliverable:** Operators click a VFD tag and see output frequency, current, voltage, fault status — all live, grouped by category.

---

### Phase 9 — Display Navigation Hierarchy (1 week)

**Goal:** Displays are organized in a navigable tree. Operators can drill down from site overview to equipment detail.

- `parent_id` self-referencing FK on displays — supports arbitrary depth tree
- `display_group` field for flat grouping when tree isn't needed
- `sort_order` field for ordering within parent/group
- `nav_links` JSONB field: inter-display clickable hotspots on the diagram (label, target slug, x/y position)
- Display list page: grouped by `display_group`, sorted by `sort_order`
- Sidebar navigation tree: collapsible, shows hierarchy from root → leaf, highlights current display
- Breadcrumb navigation: shows path from root to current display, each level is clickable
- Nav link rendering on diagram: styled link elements at configured positions, click navigates to target display
- Designer UI for nav links: click a position on the diagram, select target display from dropdown, set label
- **Deliverable:** Operators navigate from "Main Campus" → "Building A" → "Floor 1 HVAC" → "AHU-1 Detail" through breadcrumbs, sidebar tree, and clickable areas on diagrams.

---

### Phase 10 — Multi-Layer Diagrams (1 week)

**Goal:** A single display supports multiple stacked display layers that operators can toggle on/off.

- `display_layers` table: layer per display with name, diagram URL, format, order, base flag, default visibility, opacity, color tint
- Layer upload: designers add layers to a display, each with its own SVG or PNG file
- Base layer enforcement: exactly one layer marked `is_base`, always visible, can't be toggled off
- Layer rendering: layers composited in `layer_order` using absolute positioning + CSS opacity
- Layer toggle panel UI: checkbox per layer, opacity slider, color tint indicator
- SVG overlay layers rendered inline with transparent backgrounds
- PNG overlay layers require alpha channel (validation warning if JPEG used for non-base layer)
- Tags bound to layers: `layer_id` FK on tags — tag hides when its layer is toggled off
- Tags with `layer_id = null` are layer-independent (always visible)
- Edit mode: designer selects which layer they're editing, tag placement goes to that layer
- Layer state is per-viewer (React state), resets to `visible_default` on page load
- **Deliverable:** Operators viewing "Floor 1" can toggle HVAC ductwork overlay on/off while seeing the base floor plan, and the HVAC sensor tags appear/disappear with the overlay.

---

### Phase 11 — Audit Trail + Operational Hardening (1 week)

**Goal:** Every config change is traceable, errors are handled gracefully, and the system is production-ready.

- Audit logging middleware: wraps all mutation API routes, captures before/after snapshots
- `audit_log` table writes with user ID, action, resource type/ID, diff, IP address
- Admin audit log viewer page: filterable by user, resource type, date range, searchable
- Error handling: tag-level error states (query failed, parse error), displayed as red indicator on the tag
- Stale/error distinction: stale = no update within max_age (yellow), error = query/parse failure (red)
- Read-only DB role creation as part of migration scripts
- Health endpoint: checks PostgreSQL connectivity (both scada_app schema and process data DB) + WebSocket server status
- Prometheus metrics (optional): active displays, connected viewers, query latency histogram, Socket.io connection count
- Logging: structured JSON logs with correlation IDs, debug-level tag value updates, info-level connection events, error-level failures
- **Deliverable:** Admins can see who changed what and when. Errors don't crash the display — they show on the affected tag only.

---

### Phase 12 — Docker Deployment + Production Config (0.5 weeks)

**Goal:** One `docker compose up` brings up the entire stack alongside your existing services.

- Dockerfile: Next.js standalone output, multi-stage build (build → runtime)
- `docker-compose.yml`: scada-display service alongside existing postgres
- Environment variable documentation: `DATABASE_URL`, `DATA_SOURCE_SECRET`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `ADMIN_PASSWORD`
- Volume mounts: diagram image uploads, log directory
- Nginx reverse proxy config (optional): HTTPS termination, WebSocket upgrade headers
- Database migration on startup: run pending migrations before accepting connections
- Graceful shutdown: drain WebSocket connections, close DB pool, destroy data source pools
- **Deliverable:** Clone repo → `docker compose up` → system is running. No manual setup beyond environment variables.

---

### Phase 13 — Polish + Extended Features (ongoing)

**Goal:** Quality-of-life improvements based on operator feedback.

- Display duplication/templating: copy a display with all its tags and layers (change bindings, keep positions)
- Tag display types: gauge widget, status indicator (ON/OFF badge), mini sparkline
- SVG element interactivity: if diagram is SVG, map SVG element IDs to tags (click `<g id="pump-01">` → opens pump detail panel)
- Keyboard shortcuts: `Esc` to close detail panel, `F` for fullscreen, `E` to toggle edit mode, `L` to open layer panel
- Bulk tag operations: select multiple tags, bulk-update unit/threshold/binding config
- Display export/import: JSON export of full display config (all layers, tags, bindings) for backup or migration between environments
- LDAP/Active Directory SSO integration (swap NextAuth Credentials provider for LDAP provider)
- Layer preset configurations: save a named set of layer on/off states (e.g., "HVAC mode", "Electrical mode") for quick switching

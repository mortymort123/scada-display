## Data Model

The application needs its own tables in PostgreSQL (same instance or a separate DB — your call). This is metadata about displays and tags, not your process data.

### Schema

```sql
-- The application's own schema, separate from your process data
CREATE SCHEMA IF NOT EXISTS scada_app;

-- A display is one screen with a diagram background
CREATE TABLE scada_app.displays (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(255) NOT NULL,
    slug            VARCHAR(255) UNIQUE NOT NULL,
    description     TEXT,
    diagram_url     TEXT,                   -- Path/URL to uploaded image (nullable; blank-canvas displays have no background image)
    diagram_width   INT,                    -- Canvas width in pixels; repurposed as canvas dimensions, default 1920 set on creation
    diagram_height  INT,                    -- Canvas height in pixels; repurposed as canvas dimensions, default 1080 set on creation
    canvas_config   JSONB DEFAULT '{}',     -- Zoom, pan defaults, grid settings

    -- Navigation hierarchy
    parent_id       UUID REFERENCES scada_app.displays(id) ON DELETE SET NULL,
                    -- Self-referencing FK for tree structure:
                    -- null = root-level display
                    -- set = child of another display (e.g., AHU detail is child of Floor Plan)
    display_group   VARCHAR(255),           -- Flat grouping label: 'HVAC', 'Electrical', 'Plumbing', etc.
                    -- Used for sidebar grouping when parent_id hierarchy isn't needed
    sort_order      INT DEFAULT 0,          -- Sort position within parent or group
    nav_links       JSONB DEFAULT '[]',     -- Inter-display navigation hotspots:
                    -- [{"label": "Chiller Plant", "target_slug": "chiller-plant",
                    --   "x": 72.5, "y": 85.0, "style": "link"}]
                    -- Rendered as clickable areas on the diagram

    -- Publish workflow: designers edit drafts; viewers always see the last published snapshot
    status          VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    published_snapshot JSONB,              -- Frozen serialized state of the last publish;
                    -- viewers read this blob, designers always read live tables
                    -- Structure: {
                    --   "display": { id, name, slug, diagram_url, diagram_width, diagram_height, canvas_config, ... },
                    --   "layers": [ { id, name, diagram_url, diagram_format, layer_order, is_base, visible_default, opacity, color_tint, ... } ],
                    --   "tags": [
                    --     { id, label, x, y, display_type, element_type, unit, decimal_places, thresholds, visibility_rule, detail_config,
                    --       layer_id, "binding": { id, query_mode, query_text, query_params, query_builder, poll_interval, max_age_seconds, transform, unit_config } }
                    --   ],
                    --   "nav_links": [ { label, target_slug, x, y, style } ],
                    --   "published_at": "<ISO8601 timestamp>",
                    --   "published_by": "<username>"
                    -- }
                    -- See dd15 for detailed schema. Note: element_parameters are NOT included (queried lazily).
                    -- display_access rules are NOT included (checked at request time). Snapshot is self-contained for rendering.
    published_at    TIMESTAMPTZ,
    published_by    UUID REFERENCES scada_app.users(id),

    created_by      UUID REFERENCES scada_app.users(id),
    updated_by      UUID REFERENCES scada_app.users(id),
    created_at      TIMESTAMPTZ DEFAULT now(),
    updated_at      TIMESTAMPTZ DEFAULT now()
);

-- DEPRECATED: display_layers are no longer created by the UI (as of Phase 2 rework).
-- The blank-canvas model uses display_elements and display_uploads instead.
-- This table is retained for any existing data; Phase 10 multi-layer design will need reconception.
-- Left in place but not written by any current UI flow.
CREATE TABLE scada_app.display_layers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_id      UUID REFERENCES scada_app.displays(id) ON DELETE CASCADE,
    name            VARCHAR(255) NOT NULL,      -- e.g., 'HVAC overlay', 'Electrical', 'Base floor plan'
    diagram_url     TEXT NOT NULL,              -- Layer image: SVG (preferred) or PNG with transparency
    diagram_format  VARCHAR(20) NOT NULL DEFAULT 'svg',
                    -- 'svg', 'png', 'jpeg'
                    -- SVG layers can have transparent backgrounds for overlays
                    -- PNG layers should use transparency for overlay composition
    layer_order     INT NOT NULL DEFAULT 0,     -- Rendering order: 0 = base (bottom), higher = on top
    is_base         BOOLEAN DEFAULT false,      -- True for the primary background layer
                    -- Exactly one layer per display should be the base
    visible_default BOOLEAN DEFAULT true,       -- Whether this layer is ON by default for new viewers
    opacity         FLOAT DEFAULT 1.0,          -- Default opacity (0.0 – 1.0), adjustable by viewer
    color_tint      VARCHAR(7),                 -- Optional hex color tint for the layer (e.g., '#3B82F6')
                    -- Useful for visually distinguishing overlays
    created_at      TIMESTAMPTZ DEFAULT now()
);

-- Uploaded image files scoped to a display (Phase 2 rework)
-- Each row tracks one uploaded SVG/PNG/JPEG file. Elements reference uploads by uploadId.
CREATE TABLE scada_app.display_uploads (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_id      UUID REFERENCES scada_app.displays(id) ON DELETE CASCADE,
    file_id         VARCHAR(255) NOT NULL,          -- UUID filename on disk (no extension); actual path: uploads/diagrams/<file_id>.<format>
    format          VARCHAR(10) NOT NULL,           -- 'svg', 'png', 'jpeg'
    width           INT,                            -- Native pixel width (null for SVGs without explicit dimensions)
    height          INT,                            -- Native pixel height (null for SVGs without explicit dimensions)
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Canvas elements: shapes and images placed on the blank canvas (Phase 2 rework)
-- Replaces the display_layers model for Phase 2. Tags (Phase 3+) will layer on top of these.
CREATE TABLE scada_app.display_elements (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_id      UUID REFERENCES scada_app.displays(id) ON DELETE CASCADE,
    element_type    VARCHAR(50) NOT NULL,           -- e.g., 'rect', 'ellipse', 'triangle', 'image'
    x               FLOAT NOT NULL,                 -- Position as % of canvas width (0–100); same convention as tags
    y               FLOAT NOT NULL,                 -- Position as % of canvas height (0–100)
    width           FLOAT NOT NULL,                 -- Width as % of canvas width (0–100)
    height          FLOAT NOT NULL,                 -- Height as % of canvas height (0–100)
    z_index         INT NOT NULL DEFAULT 1,         -- Stacking order; background node uses 0
    label           TEXT,                           -- Optional text label on the element
    style           JSONB NOT NULL DEFAULT '{}',    -- Fill, stroke, opacity, font size, etc.
    upload_id       UUID REFERENCES scada_app.display_uploads(id) ON DELETE SET NULL,
                    -- Non-null for element_type = 'image'; references the uploaded file
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Canvas connectors: edges between elements (Phase 2 rework)
-- Note: source_id/target_id are plain UUIDs with no FK constraint — edges may reference nodes
-- that are created/deleted client-side before the next save, so strict FK enforcement is impractical.
CREATE TABLE scada_app.display_connectors (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_id      UUID REFERENCES scada_app.displays(id) ON DELETE CASCADE,
    source_id       UUID NOT NULL,                  -- References a display_elements id (no FK; see note above)
    target_id       UUID NOT NULL,
    source_handle   VARCHAR(20),                    -- Which handle on the source node (left/right/top/bottom)
    target_handle   VARCHAR(20),
    label           TEXT,
    style           JSONB NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tags: data-bound overlays placed on a display canvas (Phase 3)
-- Implemented columns only. Several columns from the full design are deferred to later phases
-- and will be added via migrations without breaking existing rows (see per-column notes).
CREATE TABLE scada_app.tags (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_id      UUID NOT NULL REFERENCES scada_app.displays(id) ON DELETE CASCADE,
    label           VARCHAR(255) NOT NULL,
    x               FLOAT NOT NULL,         -- Position as % of canvas width (0–100)
    y               FLOAT NOT NULL,         -- Position as % of canvas height (0–100)
    unit            VARCHAR(50),            -- e.g., '°C', 'bar', 'rpm'
    decimal_places  INT NOT NULL DEFAULT 1,
    thresholds      JSONB NOT NULL DEFAULT '[]',
                    -- [{"min": 0, "max": 50, "color": "#22c55e"},
                    --  {"min": 50, "max": 80, "color": "#eab308"},
                    --  {"min": 80, "max": null, "color": "#ef4444"}]
                    -- First matching range wins; max: null means no upper bound.
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()

    -- Deferred columns (Phase 10): layer_id UUID REFERENCES scada_app.display_layers(id) ON DELETE CASCADE
    --   Allows tags to show/hide with their parent layer (null = always visible).
    -- Deferred columns (Phase 8): display_type VARCHAR(50) DEFAULT 'numeric'
    --   ('numeric', 'status', 'gauge', 'sparkline') — non-numeric display types.
    -- Deferred columns (Phase 8): element_type VARCHAR(50) DEFAULT 'generic'
    --   ('sensor', 'vfd', 'motor', 'valve', 'pump', 'generic') — determines detail panel.
    -- Deferred columns (Phase 8): detail_config JSONB DEFAULT '{}'
    --   Element-type-specific config for the click-through detail panel.
    -- Deferred columns (Phase 13): visibility_rule JSONB
    --   Conditional visibility rule (see DD18); null = always visible.
);

-- Data binding: how a tag gets its value (Phase 3)
-- One-to-one with tags. Each binding references a data_sources row for the connection config.
-- All tags read exclusively from PostgreSQL (see DD14 for architectural rationale).
CREATE TABLE scada_app.tag_bindings (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tag_id           UUID UNIQUE NOT NULL REFERENCES scada_app.tags(id) ON DELETE CASCADE,
    data_source_id   UUID NOT NULL REFERENCES scada_app.data_sources(id) ON DELETE RESTRICT,
                     -- Connection config for the process database; cannot delete a data source in use
    query_builder    JSONB NOT NULL,        -- Structured query config:
                                            -- {"table": "sensor_readings",
                                            --   "valueColumn": "value",
                                            --   "timeColumn": "recorded_at",
                                            --   "filterColumn": "sensor_id",
                                            --   "filterValue": "TEMP-001"}
    poll_interval    INT NOT NULL DEFAULT 5, -- Seconds between polls (minimum 1)
                                             -- 0 = LISTEN/NOTIFY mode (deferred to Phase 6)
    transform        JSONB,                  -- Server-side mathjs transform:
                                             -- {"expression": "value * 0.01"}
                                             -- null = pass raw value through
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()

    -- Deferred columns (Phase 6): max_age_seconds INT — stale detection threshold
    -- Deferred columns (Phase 4): unit_config JSONB — Grafana-style unit/formatting config
    -- Deferred columns (Phase 5): query_mode VARCHAR(20) — 'builder' | 'raw' (admin-only raw SQL)
    --                             query_text TEXT, query_params JSONB — for raw mode
);

-- Parameters bound to an equipment element (VFD, motor, pump, etc.) — Phase 8 (not yet implemented)
-- Each row is one readable parameter on the detail panel.
-- Note: data_source_id here references the connection-config data_sources table, NOT a query config.
-- Defined AFTER tag_bindings to avoid a FK forward reference on binding_id.
CREATE TABLE scada_app.element_parameters (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tag_id          UUID REFERENCES scada_app.tags(id) ON DELETE CASCADE,
    param_name      VARCHAR(255) NOT NULL,      -- e.g., 'Output frequency'
    param_key       VARCHAR(100) NOT NULL,       -- e.g., 'output_freq' (for code reference)
    param_group     VARCHAR(100) DEFAULT 'operating',
                    -- 'operating', 'electrical', 'faults', 'config', 'maintenance'
    unit            VARCHAR(50),                 -- e.g., 'Hz', 'A', 'RPM'

    -- Data source: reference a binding or shared data source (not inlined)
    binding_id      UUID REFERENCES scada_app.tag_bindings(id) ON DELETE SET NULL,
    data_source_id  UUID REFERENCES scada_app.data_sources(id) ON DELETE SET NULL,
    -- Exactly one of binding_id or data_source_id should be set.
    -- binding_id: parameter has its own dedicated binding (created alongside the parameter)
    -- data_source_id: parameter reuses a shared/reusable data source

    display_order   INT DEFAULT 0,               -- Sort order within group
    format          VARCHAR(50) DEFAULT 'number', -- 'number', 'boolean', 'enum', 'text'
    enum_map        JSONB,                        -- e.g., {"0": "Stopped", "1": "Running", "2": "Fault"}
    created_at      TIMESTAMPTZ DEFAULT now(),

    CONSTRAINT one_source CHECK (
        (binding_id IS NOT NULL AND data_source_id IS NULL) OR
        (binding_id IS NULL AND data_source_id IS NOT NULL)
    )
);

-- Process database connection configs (Phase 3; admin-managed)
-- Each row represents a target PostgreSQL database that tags can query.
-- Passwords are stored encrypted (AES-256-GCM); plaintext is never returned by any API.
CREATE TABLE scada_app.data_sources (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(255) NOT NULL,
    host            VARCHAR(255) NOT NULL,
    port            INTEGER NOT NULL DEFAULT 5432,
    database        VARCHAR(255) NOT NULL,
    schema          VARCHAR(255) NOT NULL DEFAULT 'public',
    username        VARCHAR(255) NOT NULL,
    password_enc    TEXT NOT NULL,          -- AES-256-GCM encrypted; key from DATA_SOURCE_SECRET env var
    ssl_mode        VARCHAR(20) NOT NULL DEFAULT 'require',
                    -- 'disable' | 'require' | 'verify-full'
    created_by      UUID REFERENCES scada_app.users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- ACCESS CONTROL
-- ============================================================

-- Three roles: admin, designer, viewer
CREATE TYPE scada_app.user_role AS ENUM ('admin', 'designer', 'viewer');

CREATE TABLE scada_app.users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username        VARCHAR(100) UNIQUE NOT NULL,
    email           VARCHAR(255) UNIQUE NOT NULL,
    password_hash   TEXT NOT NULL,              -- bcrypt hash; unused for kiosk accounts
    display_name    VARCHAR(255),
    role            scada_app.user_role NOT NULL DEFAULT 'viewer',
    is_active       BOOLEAN NOT NULL DEFAULT true,
    is_kiosk        BOOLEAN NOT NULL DEFAULT false, -- Kiosk service accounts: long-lived tokens,
                                                -- no interactive login, password field unused
    preferences     JSONB NOT NULL DEFAULT '{}'::jsonb,
                    -- Per-user settings stored as JSON: {"theme": "controlRoom" | "office"}
                    -- theme: User's preferred theme ('controlRoom' dark mode or 'office' light mode),
                    --        defaults to 'controlRoom'. Extensible for future per-user settings
                    --        (display bookmarks, default layer visibility, etc.)
    last_login      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Session tokens for auth (if using DB-backed sessions instead of JWT)
CREATE TABLE scada_app.sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID REFERENCES scada_app.users(id) ON DELETE CASCADE,
    token           TEXT UNIQUE NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL,       -- Kiosk tokens: set far future (e.g., 365 days)
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Audit trail: who changed what, when
-- Critical for SCADA environments where config changes must be traceable
CREATE TABLE scada_app.audit_log (
    id              BIGSERIAL PRIMARY KEY,
    user_id         UUID REFERENCES scada_app.users(id),
    action          VARCHAR(50) NOT NULL,
                    -- 'display.create', 'display.update', 'display.delete', 'display.publish',
                    -- 'tag.create', 'tag.update', 'tag.delete',
                    -- 'binding.update', 'parameter.update',
                    -- 'user.create', 'user.role_change', 'user.deactivate'
    resource_type   VARCHAR(50) NOT NULL,       -- 'display', 'tag', 'binding', 'user'
    resource_id     UUID,
    details         JSONB DEFAULT '{}',         -- Before/after snapshot of changed fields
    ip_address      INET,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Per-display access control (DD15)
-- Controls which users or groups can view a display, beyond the basic role check.
-- If no rows exist for a display, it is accessible to any authenticated user (equivalent to 'all').
CREATE TABLE scada_app.display_access (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_id      UUID REFERENCES scada_app.displays(id) ON DELETE CASCADE,
    access_type     VARCHAR(20) NOT NULL CHECK (access_type IN ('all', 'user', 'group')),
    user_id         UUID REFERENCES scada_app.users(id) ON DELETE CASCADE,
    group_name      VARCHAR(255),
    created_at      TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT valid_access CHECK (
        (access_type = 'all' AND user_id IS NULL AND group_name IS NULL) OR
        (access_type = 'user' AND user_id IS NOT NULL) OR
        (access_type = 'group' AND group_name IS NOT NULL)
    )
);

-- User group membership (used together with display_access for group-based restrictions)
CREATE TABLE scada_app.user_groups (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID REFERENCES scada_app.users(id) ON DELETE CASCADE,
    group_name      VARCHAR(255) NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT now(),
    UNIQUE(user_id, group_name)
);

CREATE INDEX idx_audit_log_user ON scada_app.audit_log(user_id);
CREATE INDEX idx_audit_log_resource ON scada_app.audit_log(resource_type, resource_id);
CREATE INDEX idx_audit_log_created ON scada_app.audit_log(created_at DESC);
```

### Key Design Decisions

**Positions stored as percentages (0–100), not pixels.** This decouples tag positions from the display resolution. If the diagram is viewed at different sizes or zoom levels, the tags stay in the right place. The frontend converts percentage → pixel at render time based on the current canvas dimensions.

**Thresholds as JSONB.** Flexible, variable-length, and queryable if needed. No need for a separate thresholds table — each tag has its own small array.

**Separate data_sources table.** Optional but useful. If 30 tags all read from the same table with different filter values, you don't want to configure the query 30 times. Tags can either use inline bindings or reference a shared data source.

**`tag_bindings` defined before `element_parameters`.** Avoids a FK forward reference: `element_parameters.binding_id` references `tag_bindings(id)`. In a migration run top-to-bottom, the referenced table must exist first.

**DB-only data source.** `tag_bindings` has no MQTT fields. All real-time values come from PostgreSQL — either via timer-based polling or LISTEN/NOTIFY. MQTT→DB ingestion is a separate upstream service. See DD14.

**Publish workflow.** The `status` + `published_snapshot` columns implement draft/publish separation. Designers work against live tables; viewers always read the last frozen snapshot. Admins can restore any previous snapshot from the audit log.

**Per-display access control.** The `display_access` and `user_groups` tables enable display-level visibility restrictions on top of the global role system. Designers always see their own displays; admins see everything.

**Application schema in the same PostgreSQL instance.** You already run Postgres for process data. Adding a `scada_app` schema to the same instance is simpler than running a second database. If you prefer isolation, a separate DB works too — just update the connection string.

### Access Patterns

- Load a display for viewing: `SELECT published_snapshot FROM displays WHERE slug = ?` — single column read for viewers
- Load a display for editing: `SELECT * FROM displays JOIN tags JOIN tag_bindings WHERE slug = ?`
- List all displays: `SELECT id, name, slug, status, updated_at FROM displays ORDER BY updated_at DESC`
- Update tag position: `UPDATE tags SET x = ?, y = ? WHERE id = ?` — frequent during editing
- Get all active poll targets: `SELECT DISTINCT query_builder->>'table', poll_interval FROM tag_bindings` — used by the DB poller to know which tables to watch

---

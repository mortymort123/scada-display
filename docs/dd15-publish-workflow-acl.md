### Deep Dive 15: Publish Workflow + Per-Display Access Control

**Publish workflow — designers edit drafts, viewers see published snapshots:**

```sql
ALTER TABLE scada_app.displays ADD COLUMN status VARCHAR(20) DEFAULT 'draft'
  CHECK (status IN ('draft', 'published'));
ALTER TABLE scada_app.displays ADD COLUMN published_snapshot JSONB;
ALTER TABLE scada_app.displays ADD COLUMN published_at TIMESTAMPTZ;
ALTER TABLE scada_app.displays ADD COLUMN published_by UUID REFERENCES scada_app.users(id);
```

- Designers edit live tables (the draft). Viewers see `published_snapshot` (frozen JSONB blob).
- "Publish" serializes current state. "Preview draft" lets designers see unpublished changes.
- First publish required before any viewer can see the display.
- Admins can restore previous snapshots from audit log.

**Per-display access control:**

```sql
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

CREATE TABLE scada_app.user_groups (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID REFERENCES scada_app.users(id) ON DELETE CASCADE,
    group_name      VARCHAR(255) NOT NULL,
    created_at      TIMESTAMPTZ DEFAULT now(),
    UNIQUE(user_id, group_name)
);
```

Enforcement: API checks `display_access` before returning data. `all` = any authenticated user. `user`/`group` = restricted. Designers always see displays they can edit. Admins see everything.

**Edge case: nav links targeting restricted or unpublished displays**

A designer can place a nav link on a diagram pointing to any display slug, including one the viewer has no access to or that is not yet published. The API resolves `nav_links` at load time and strips any link whose target the requesting user cannot access, using the same role-dependent check applied to direct display access:
- **Viewers** — links to unpublished or `display_access`-restricted displays are stripped.
- **Designers** — links to their own unpublished displays are kept; links to other designers' unpublished or ACL-restricted displays are stripped.
- **Admins** — no links are ever stripped; admins can navigate to any display regardless of publish state or ACL.

The viewer never sees the link and receives no indication that the restricted display exists. See `dd09-navigation-hierarchy.md` for the nav link rendering implementation.

---

### Published Snapshot Structure

**What is it?**

When a designer publishes a display, the backend serializes the current state of the display, its layers, tags, bindings, and navigation into a frozen JSONB blob called `published_snapshot`. Viewers never touch the live draft tables; they read only this snapshot. This decoupling is essential for performance and safety:

- Viewers see a consistent, immutable view of the display (no partial reads, no race conditions with designer edits).
- Complex multi-table joins are avoided: all rendering data is in one blob.
- Admins can restore any previous version from the audit log without re-publishing.

**Complete Structure**

```json
{
  "display": {
    "id": "uuid",
    "name": "string",
    "slug": "string",
    "description": "string | null",
    "diagram_url": "string (path/URL)",
    "diagram_width": "int (native pixels) | null",
    "diagram_height": "int (native pixels) | null",
    "canvas_config": {
      "zoom": "number (default 1.0)",
      "pan_x": "number (default 0)",
      "pan_y": "number (default 0)",
      "grid": "boolean | null",
      "_note": "Frontend-controlled canvas state; may include additional fields"
    },
    "parent_id": "uuid | null",
    "display_group": "string | null",
    "sort_order": "int"
  },

  "layers": [
    {
      "id": "uuid",
      "display_id": "uuid",
      "name": "string",
      "diagram_url": "string",
      "diagram_format": "string ('svg' | 'png' | 'jpeg')",
      "layer_order": "int",
      "is_base": "boolean",
      "visible_default": "boolean",
      "opacity": "float (0.0–1.0)",
      "color_tint": "string (hex) | null"
    }
  ],

  "tags": [
    {
      "id": "uuid",
      "display_id": "uuid",
      "label": "string",
      "x": "float (0–100, % of diagram width)",
      "y": "float (0–100, % of diagram height)",
      "display_type": "string ('numeric' | 'status' | 'gauge' | 'sparkline')",
      "element_type": "string ('sensor' | 'vfd' | 'motor' | 'valve' | 'pump' | 'generic')",
      "unit": "string | null",
      "decimal_places": "int",
      "thresholds": [
        {
          "min": "number | null",
          "max": "number | null",
          "color": "string (hex)"
        }
      ],
      "visibility_rule": {
        "conditions": [
          {
            "source": "string (tag label)",
            "field": "string ('value' | 'quality')",
            "op": "string ('==' | '!=' | '>' | '<' | '>=' | '<=')",
            "literal": "value (number or string)"
          }
        ],
        "logic": "string ('AND' | 'OR')"
      } | null,
      "detail_config": {
        "sensor": {
          "history_table": "string",
          "sensor_id_column": "string",
          "value_column": "string",
          "timestamp_column": "string",
          "sensor_id": "string",
          "default_window": "string (e.g., '24h')"
        } | 
        "vfd": {
          "parameter_groups": "array",
          "equipment_id": "string"
        } | 
        { }
      },
      "layer_id": "uuid | null",

      "binding": {
        "id": "uuid",
        "query_mode": "string ('builder' | 'raw')",
        "query_text": "string | null",
        "query_params": "array",
        "query_builder": {
          "table": "string",
          "value_column": "string",
          "time_column": "string | null",
          "filter_column": "string | null",
          "filter_value": "string | null"
        } | null,
        "poll_interval": "int (seconds)",
        "max_age_seconds": "int | null",
        "transform": {
          "expression": "string (mathjs expression with 'value' variable)"
        } | null,
        "unit_config": {
          "unit": "string (category: temperature, pressure, frequency, electrical, flow, percentage, data, time, misc)",
          "unit_detail": "string (e.g., 'celsius', 'bar', 'rpm') | null",
          "decimals": "int",
          "prefix": "string",
          "suffix": "string",
          "scale_factor": "number | null"
        }
      }
    }
  ],

  "nav_links": [
    {
      "label": "string",
      "target_slug": "string (display slug)",
      "x": "float (0–100, % of diagram width)",
      "y": "float (0–100, % of diagram height)",
      "style": "string ('link' | other rendering hints) | null"
    }
  ],

  "published_at": "string (ISO8601 timestamp)",
  "published_by": "string (username, resolved from users.name at publish time — not a UUID)"
}
```

**Key Notes**

1. **Binding is denormalized inside each tag.** Not a separate array. Viewers get binding info without joining.
2. **`element_parameters` are NOT included.** Parameters (VFD fields, sensor history config) are stored in the `element_parameters` table and queried lazily when a detail panel opens. This keeps the snapshot lightweight and avoids serializing rarely-used data.
3. **Display audit columns are omitted.** The `display` object does not include `created_at`, `updated_at`, `created_by`, `updated_by` — these are metadata about the display record itself, not needed for rendering. Viewers see only the published snapshot timestamp and publisher.
4. **`display_access` rules are NOT included.** Access control is checked at request time, not embedded. If a viewer doesn't have access to the display, the API never returns the snapshot.
5. **Snapshot is self-contained for initial render.** No further DB reads are required to display the dashboard. Real-time value updates arrive via WebSocket (polling or LISTEN/NOTIFY).
6. **`query_params` is serialized.** For parameterized queries (e.g., `SELECT value FROM readings WHERE sensor_id = $1`), the params are in the snapshot. Substitution happens server-side at query time.
7. **All coordinates are percentages.** `x`, `y` are 0–100 (% of diagram dimensions). Frontend converts to pixels at render time based on canvas size.
8. **Metadata only.** The snapshot contains no *values*. Current sensor values arrive separately via WebSocket/polling from the live data pipeline.

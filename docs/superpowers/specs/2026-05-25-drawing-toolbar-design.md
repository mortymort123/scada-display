# Phase 2.5: Drawing Toolbar & Unified Canvas Element System

**Date:** 2026-05-25
**Status:** Approved

## Goal

Designers can open a display in edit mode and draw shapes, connectors, and text labels on top of the uploaded P&ID diagram. All elements share a unified z-ordering system. This is the foundation that Phase 3 tags slot into — tags are a new node type in the same canvas, not a separate overlay.

---

## Architecture

**Canvas engine:** `@xyflow/react` (React Flow v12) replaces `react-zoom-pan-pinch`. React Flow provides pan/zoom, node drag, edge connection with snap, z-ordering, and multi-select out of the box.

**Modes:**
- **View mode** — `nodesDraggable={false}`, `nodesConnectable={false}`, `elementsSelectable={false}`. Pan/zoom only.
- **Edit mode** — full interaction enabled. Left toolbar and right property panel visible. Designer+ only.

**Canvas layers (z-index order):**

```
z=0   Background node — the uploaded P&ID diagram (locked, not selectable)
z=1+  Shape nodes — rect, circle, arrow, etc.
z=1+  Tag nodes — live data elements (Phase 3, same system)
       Edges — connectors between nodes, render below their connected nodes
```

The P&ID diagram is a locked React Flow node sized to `diagramWidth × diagramHeight`. It cannot be moved or selected. All other elements float above it.

**Pan/zoom:** React Flow's built-in pan/zoom replaces `react-zoom-pan-pinch`. Behavior is unchanged from the operator's perspective.

---

## Database Schema

### `display_elements`

Stores drawn shapes and text elements.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Also used as React Flow node `id` |
| `display_id` | UUID → displays ON DELETE CASCADE | |
| `element_type` | VARCHAR(50) | One of the 14 shape types (see below) or `text` |
| `x` | FLOAT | Position as % of diagram width (0–100) |
| `y` | FLOAT | Position as % of diagram height (0–100) |
| `width` | FLOAT | Size as % of diagram width |
| `height` | FLOAT | Size as % of diagram height |
| `z_index` | INT DEFAULT 1 | Front/back order; background is hardcoded 0 |
| `label` | TEXT | Optional text inside the shape |
| `style` | JSONB DEFAULT `{}` | fill, stroke, strokeWidth, fontSize, opacity, etc. |
| `created_at` / `updated_at` | TIMESTAMPTZ | |

**Supported `element_type` values:** `rect`, `rounded-rect`, `square`, `circle`, `ellipse`, `diamond`, `triangle`, `parallelogram`, `trapezoid`, `hexagon`, `cylinder`, `arrow`, `line`, `cloud`, `text`

**`line` vs connector distinction:** A `line` element is a standalone visual line stored in `display_elements` — it has a bounding box (x, y, width, height) like any shape and is not attached to node anchors. A `connector` is an edge stored in `display_connectors` that snaps between two node anchor handles. Both can appear on the canvas simultaneously.

### `display_connectors`

Stores edges between elements.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Also used as React Flow edge `id` |
| `display_id` | UUID → displays ON DELETE CASCADE | |
| `source_id` | UUID | React Flow source node ID (element or tag) |
| `target_id` | UUID | React Flow target node ID (element or tag) |
| `source_handle` | VARCHAR(20) | Anchor on source: `top`, `right`, `bottom`, `left` |
| `target_handle` | VARCHAR(20) | Anchor on target |
| `label` | TEXT | Optional edge label |
| `style` | JSONB DEFAULT `{}` | stroke, strokeWidth, dashed, arrowType |
| `created_at` / `updated_at` | TIMESTAMPTZ | |

**Positions as percentages:** Consistent with the existing tag system — stored as 0–100% of diagram dimensions, converted to pixels at render time based on `diagramWidth`/`diagramHeight`. This ensures the layout scales correctly when the canvas is resized.

**Phase 3 tags:** The `tags` table gets `z_index INT DEFAULT 1` added in Phase 3. At render time, the canvas fetches both `display_elements` + `tags` and merges them into a single React Flow nodes array.

---

## API

All endpoints under `src/app/api/displays/[id]/`.

### `GET /api/displays/:id/elements` (viewer+)

Returns `{ elements: DisplayElement[], connectors: DisplayConnector[] }`. Called once on mount in both view and edit mode.

### `PUT /api/displays/:id/elements` (designer+)

Full replace. Body: `{ elements: [...], connectors: [...] }`. The server replaces all rows for this display in a single transaction (`DELETE` existing + `INSERT` new). No partial-update conflict resolution — the frontend owns the full canvas state.

### `DELETE /api/displays/:id/elements/:elementId` (designer+)

Deletes a single element and cascades to any connectors that reference it as `source_id` or `target_id`.

---

## React Flow ↔ DB Mapping

### Load (DB → React Flow)

```ts
// Display element → React Flow node
{
  id: el.id,
  type: el.elementType,           // maps to a registered custom node component
  position: percentToPixels(el.x, el.y, diagramWidth, diagramHeight),
  data: { label: el.label, style: el.style },
  zIndex: el.zIndex,
  style: { width: pctW(el.width), height: pctH(el.height) },
}

// Connector → React Flow edge
{
  id: conn.id,
  source: conn.sourceId,
  target: conn.targetId,
  sourceHandle: conn.sourceHandle,
  targetHandle: conn.targetHandle,
  label: conn.label,
  data: { style: conn.style },
}
```

### Save (React Flow → DB)

Reverse mapping runs on the debounced save. Positions convert back from pixels to percentages. Full state is sent to `PUT /api/displays/:id/elements`.

---

## Editor Toolbar

Left-side vertical toolbar, visible only in edit mode.

| Tool | Shortcut | Behavior |
|---|---|---|
| **Select** | `V` | Default tool. Click to select; drag to move; Backspace/Delete to remove selected element |
| **Shapes** | `S` | Opens 4-column shape palette; click a shape type, then click-drag on canvas to place |
| **Connector** | `L` | Click a node's anchor handle, drag to another node's anchor handle to create an edge |
| **Delete** | `D` | Click any element or edge to remove it immediately |

**Shape palette** (shown when Shapes tool active):

```
[ Rect        ] [ Rounded Rect ] [ Square   ] [ Circle      ]
[ Ellipse     ] [ Diamond      ] [ Triangle ] [ Parallelogram ]
[ Trapezoid   ] [ Hexagon      ] [ Cylinder ] [ Arrow        ]
[ Line        ] [ Cloud        ]
```

**Placing a shape:** Select shape from palette → cursor becomes crosshair → click-drag on canvas to define bounding box → shape is created with default style → canvas switches to Select tool → property panel opens for the new shape.

**Resizing a shape:** In Select mode, clicking a node reveals resize handles on its corners and edges (via React Flow `NodeResizer`). Dragging a handle updates width/height and triggers a debounced save.

**Connection points:** Each shape exposes 4 anchor handles (top, right, bottom, left) as small circles, visible when hovering a node while the Connector tool is active. Dragging from a handle to another node's handle creates a connector. Floating connectors (not attached to a node) are not allowed.

---

## Property Panel

Right-side panel, visible when an element or connector is selected.

**Shape properties:**
- Label (text input)
- Fill color (color picker, supports transparent)
- Stroke color + stroke width
- Opacity (0–100% slider)
- Z-index (numeric input + `Bring to Front` / `Send to Back` buttons)
- Font size (for label text)

**Connector properties:**
- Label (text input)
- Stroke color + stroke width
- Line style: solid / dashed
- Arrow head: none / open arrow / filled arrow
- Z-index

---

## Auto-Save

Changes are auto-saved with a 1-second debounce after any edit (add, move, resize, delete, style change). A status indicator in the toolbar shows `Saving…` / `Saved` / `Error — click to retry`.

The full React Flow `nodes` + `edges` state is serialized and sent to `PUT /api/displays/:id/elements` on each save. No partial patching.

---

## Publish Snapshot

`displays.published_snapshot` (JSONB, already exists) will include serialized elements + connectors when the designer publishes. Viewers read from the frozen snapshot. This is enforced in Phase 3 alongside the tag publish workflow — Phase 2.5 does not implement publish gating, only the save mechanism.

---

## Phase 3 Integration

Phase 3 adds the `tag` node type to the same React Flow canvas:

- Placing a tag creates a row in `tags` (not `display_elements`), but it participates in the same z-ordering and connector system.
- `tags` gets a `z_index INT DEFAULT 1` column in the Phase 3 migration.
- The canvas load merges `GET /api/displays/:id/elements` + `GET /api/displays/:id/tags` into a single nodes array.
- The property panel gains data-binding fields when a tag node is selected.
- Connectors can link tags to shapes (e.g., a callout line from a tag to a pipe in the diagram).

---

## Testing

**Unit tests:**
- `percentToPixels` / `pixelsToPercent` conversion utilities
- DB → React Flow node mapping
- React Flow node/edge → DB mapping (round-trip)

**Integration tests:**
- `PUT /api/displays/:id/elements`: replaces all elements + connectors atomically; role enforcement (viewer cannot write)
- `DELETE /api/displays/:id/elements/:elementId`: cascades to connectors
- `GET /api/displays/:id/elements`: returns correct elements for display; empty arrays for new display

**Not in scope for Phase 2.5:**
- Tag node type (Phase 3)
- Publish snapshot enforcement (Phase 3)
- Multi-user concurrent editing conflict resolution
- Undo/redo history

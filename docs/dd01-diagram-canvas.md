### Deep Dive 1: The Diagram Canvas and Tag Editor

This is the core UI and the piece that makes or breaks the UX.

**Technology choice: React Flow (`@xyflow/react` v12).**

> **Implementation note (Phase 2):** The original DOM-based approach (absolutely-positioned divs over an `<img>`) was superseded. The implemented canvas uses **React Flow** as the engine. This provides pan/zoom, node dragging, edge drawing, fit-view, and minimap for free, and makes adding shape tools and image elements straightforward via the node-type system.

**Why React Flow:**

- Pan/zoom, drag, edge routing, and selection are built-in — no reimplementation needed.
- Custom node types (`ShapeNode`, `ImageNode`, `BackgroundNode`) integrate naturally as React components, preserving CSS theming and accessibility.
- The blank-canvas model (no mandatory background upload) is a first-class use case.
- Phase 3 tags are implemented as additional custom node types (`TagNode`) layered on the same canvas.

**Node type system (implemented):**

| Node type | Purpose |
|-----------|---------|
| `BackgroundNode` | White canvas boundary (non-draggable, non-selectable, `zIndex: 0`) — visually shows the canvas area |
| `ShapeNode` | Drawn shapes (rect, ellipse, triangle, diamond, parallelogram, hexagon) — draggable, resizable, has label/fill/stroke/opacity controls in PropertyPanel |
| `ImageNode` | Uploaded SVG/PNG/JPEG rendered inline or as `<img>` — draggable, resizable via `NodeResizer` |

**Canvas data flow:**

- On load: `GET /api/displays/:id/elements` + `GET /api/displays/:id/tags` → `dbElementToNode()` per element, `dbTagToNode()` per tag, `dbConnectorToEdge()` per connector
- On save (explicit, grafana-style — click Save button): `PUT /api/displays/:id/elements` via `useCanvasSave.save()` then `PUT /api/displays/:id/tags` in `handleSave`. No auto-save debounce. Tags are filtered from the elements payload by type.
- Image upload: `POST /api/displays/:id/uploads` → returns `{ uploadId, format, width, height }` → new `ImageNode` added to canvas state

**In edit mode (Phase 2 complete):**

- Shape tool: click-drag on pane to draw a ghost node; on mouse-up if size ≥ 10px, replace ghost with a permanent ShapeNode
- Image tool: triggers file input → upload → `ImageNode` centred on canvas scaled to fit
- Connector tool: drag between node handles to create edges
- Delete tool: click any node/edge to remove it; `Backspace`/`Delete` key removes selected node/edge
- `DisplaySettingsPanel`: name, description, canvas dimensions, admin-only delete

**Phase 3 — tags (implemented):**

Tags are a `TagNode` custom node type mixed into the same React Flow canvas. Tag `x`/`y` in the database are stored as **percentages (0–100)** of the canvas dimensions — the same convention used for `display_elements.x/y`. `dbTagToNode()` calls `percentToPixels()` on load; `pixelsToPercent()` is called in `handleSave()` before persisting via `PUT /api/displays/:id/tags` (grafana-style bulk save — no drag-end API call). This matches `schema.md` and keeps tag positions resolution-independent.

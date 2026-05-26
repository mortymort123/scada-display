### Deep Dive 1: The Diagram Canvas and Tag Editor

This is the core UI and the piece that makes or breaks the UX.

**Technology choice: React Flow (`@xyflow/react` v12).**

> **Implementation note (Phase 2):** The original DOM-based approach (absolutely-positioned divs over an `<img>`) was superseded. The implemented canvas uses **React Flow** as the engine. This provides pan/zoom, node dragging, edge drawing, fit-view, and minimap for free, and makes adding shape tools and image elements straightforward via the node-type system.

**Why React Flow:**

- Pan/zoom, drag, edge routing, and selection are built-in — no reimplementation needed.
- Custom node types (`ShapeNode`, `ImageNode`, `BackgroundNode`) integrate naturally as React components, preserving CSS theming and accessibility.
- The blank-canvas model (no mandatory background upload) is a first-class use case.
- Phase 3 tags will be implemented as additional custom node types layered on the same canvas.

**Node type system (implemented):**

| Node type | Purpose |
|-----------|---------|
| `BackgroundNode` | White canvas boundary (non-draggable, non-selectable, `zIndex: 0`) — visually shows the canvas area |
| `ShapeNode` | Drawn shapes (rect, ellipse, triangle, diamond, parallelogram, hexagon) — draggable, resizable, has label/fill/stroke/opacity controls in PropertyPanel |
| `ImageNode` | Uploaded SVG/PNG/JPEG rendered inline or as `<img>` — draggable, resizable via `NodeResizer` |

**Canvas data flow:**

- On load: `GET /api/displays/:id/elements` → `dbElementToNode()` per element, `dbConnectorToEdge()` per connector
- On change: 1 s debounced `PUT /api/displays/:id/elements` via `useCanvasSave` → `nodeToDbElement()` per node (skips `__background__`), `edgeToDbConnector()` per edge
- Image upload: `POST /api/displays/:id/uploads` → returns `{ uploadId, format, width, height }` → new `ImageNode` added to canvas state

**In edit mode (Phase 2 complete):**

- Shape tool: click-drag on pane to draw a ghost node; on mouse-up if size ≥ 10px, replace ghost with a permanent ShapeNode
- Image tool: triggers file input → upload → `ImageNode` centred on canvas scaled to fit
- Connector tool: drag between node handles to create edges
- Delete tool: click any node/edge to remove it; `Backspace`/`Delete` key removes selected node/edge
- `DisplaySettingsPanel`: name, description, canvas dimensions, admin-only delete

**Phase 3 plan for tags:**

Tags (data-bound values) will be a new `TagNode` custom node type added to the same React Flow canvas. Tag `x`/`y` in the database are stored in canvas-coordinate pixels (not percentages — see note below) so that they render at the correct absolute position regardless of canvas zoom.

> **Coordinate system note:** Unlike the original spec which stored tag positions as 0–100% of diagram dimensions, the Phase 2 canvas uses absolute canvas-coordinate pixels for element positions (`display_elements.x`, `display_elements.y`). This is because React Flow operates in a coordinate space that maps directly to canvas pixels. Phase 3 tag placement should use the same absolute-pixel convention for consistency.

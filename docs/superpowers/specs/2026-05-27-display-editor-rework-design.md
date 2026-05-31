# Display Editor Rework: Blank Canvas + Image as Element

**Date:** 2026-05-27
**Status:** Approved

## Goal

Rework the display editor so that creating a display starts with a blank canvas rather than requiring a diagram upload. Images (SVG, PNG, JPEG) are added as regular canvas elements via an Image tool in the editor toolbar — movable, resizable, z-orderable, and deletable like any shape. Canvas size defaults to 1920×1080 and is configurable via a new display settings panel. The `display_layers` table and related APIs are deprecated in place.

---

## Core Model

There is no "background diagram." The canvas is a fixed-size workspace. Images are canvas elements that sit in the z-order alongside shapes and connectors, with full interaction (drag, resize, delete). A designer opens a new display and sees a blank white canvas. To place a P&ID diagram they click the Image tool, pick a file, and the image appears centered at its native dimensions (capped to canvas size). From that point it behaves exactly like a shape.

---

## Database Schema

### New table: `display_uploads`

Backing store for all files uploaded into a display. Referenced by image elements.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | Referenced by `display_elements.upload_id` |
| `display_id` | UUID → displays ON DELETE CASCADE | |
| `file_id` | VARCHAR(255) NOT NULL | UUID filename on disk (no extension) |
| `format` | VARCHAR(10) NOT NULL | `svg`, `png`, `jpeg` |
| `width` | INT | Native px width; null if undetectable |
| `height` | INT | Native px height; null if undetectable |
| `created_at` | TIMESTAMPTZ | |

### Modified: `display_elements`

One new nullable column:

| Column | Type | Notes |
|---|---|---|
| `upload_id` | UUID → display_uploads ON DELETE SET NULL | Populated only for `element_type: 'image'`; NULL for all other types |

### Modified: `displays`

`diagram_width` and `diagram_height` are repurposed as canvas dimensions. Column names stay unchanged to avoid a rename migration. `POST /api/displays` sets them to `1920` and `1080` by default. A comment in the schema marks the semantic shift.

### Deprecated: `display_layers`

Left in place — no columns removed, no data migrated. A `/* DEPRECATED: superseded by display_uploads + ImageNode elements */` comment is added in `src/lib/db/schema.ts`. Nothing new writes to this table.

---

## API

### New endpoints

**`POST /api/displays/:id/uploads`** (designer+)

- Accepts `multipart/form-data`, single `file` field
- Same validation as existing upload route: magic-byte format detection, 20 MB max, SVG sanitization + DOMPurify, `sharp` for raster dimensions
- Creates a `display_uploads` row; writes file to disk at `uploads/diagrams/<fileId>.<ext>`
- Returns `{ uploadId, format, width, height }`

**`GET /api/displays/:id/uploads/:uploadId`** (viewer+)

- Looks up `display_uploads` to find file path
- SVG: re-sanitizes at serve time; returns `Content-Type: image/svg+xml`
- Raster: streams file with correct `Content-Type`
- Returns `404` if record not found or file missing from disk

**`DELETE /api/displays/:id/uploads/:uploadId`** (designer+)

- Deletes `display_uploads` row; any `display_elements` with this `upload_id` get it set to NULL via `ON DELETE SET NULL`
- Deletes the file from disk
- Orphan cleanup (uploads not referenced by any element) is a future concern; not implemented now

### Modified endpoints

**`POST /api/displays`** — sets `diagram_width: 1920`, `diagram_height: 1080` on creation.

**`PUT /api/displays/:id`** — gains `canvasWidth` and `canvasHeight` in accepted body (maps to `diagram_width`/`diagram_height`). Min 100, max 10000 for both.

**`PUT /api/displays/:id/elements`** — the full-replace save body now includes `upload_id` (UUID or null) in each element object alongside the existing fields.

### Deprecated (no changes, comment only)

- `POST /api/upload/diagram`
- `GET /api/uploads/:layerId`
- `POST /api/displays/:id/layers`

A `// DEPRECATED` comment is added at the top of each route file. Existing data continues to be served correctly.

---

## Canvas Changes

### `BackgroundNode` — repurposed to canvas boundary

No longer renders an image. Becomes a plain white rectangle sized to `canvasWidth × canvasHeight`. Stays locked (non-selectable, non-draggable, z=0). The "No diagram uploaded" placeholder text is removed.

### New: `ImageNode`

New custom React Flow node type (`type: 'image'`). Registered alongside `background` and `shape` in `nodeTypes`.

- **SVG:** fetches `GET /api/displays/:id/uploads/:uploadId` as text on mount, injects inline via `dangerouslySetInnerHTML` (same security model as the old BackgroundNode)
- **Raster:** renders `<img src="/api/displays/:id/uploads/:uploadId">`
- Has `NodeResizer` in edit mode (corner + edge handles)
- Selectable, draggable, deletable — identical behavior to `ShapeNode`
- `data` shape: `{ uploadId, format, displayId }`
- Property panel shows only z-index controls when an image node is selected (no fill/stroke)

### `EditorToolbar` — Image tool

New **Image** button below Delete, shortcut `I`.

Interaction:
1. Click → hidden `<input type="file" accept=".svg,.png,.jpg,.jpeg">` triggers
2. File selected → `POST /api/displays/:id/uploads` → `{ uploadId, format, width, height }`
3. New `ImageNode` created centered on canvas at native dimensions; if either dimension exceeds the canvas size, the image is scaled down proportionally (maintaining aspect ratio) to fit within the canvas bounds
4. Canvas auto-save fires (1s debounce)
5. Toolbar returns to Select tool

Upload in progress shows `Uploading…` in the toolbar save-status area. Upload errors show `Upload failed` inline.

### `DiagramCanvas` — prop changes

- `svgContent: string | null` prop **removed**
- `baseLayerId: string | null` prop **removed**
- `diagramWidth`/`diagramHeight` renamed to `canvasWidth`/`canvasHeight` in the component interface (internal rename; DB columns keep their names)
- `displayId` prop already exists and is passed through to `ImageNode` for fetch URLs

### DB ↔ React Flow mapping

**Load:** `display_elements` rows with `element_type: 'image'` map to `ImageNode`. `upload_id` stored in `data.uploadId`. Position/size use the same percentage → pixel conversion as shapes.

**Save:** Image nodes map back to `display_elements`. `upload_id` written to the new column. Same full-replace save as shapes via `PUT /api/displays/:id/elements`.

---

## Display Settings Panel

### Canvas header

Delete display button removed. Settings button (⚙) added. Visible to designer+ only (viewers do not see it).

```
[Display name]          [⚙ Settings]  [Edit / Editing]
```

### `DisplaySettingsPanel` component

Right-side slide-in panel rendered as a portal. Accessible to designer+ only.

**Fields:**

| Field | Input | Maps to |
|---|---|---|
| Display name | Text input | `displays.name` |
| Description | Textarea | `displays.description` |
| Canvas width | Number input (px) | `displays.diagram_width` |
| Canvas height | Number input (px) | `displays.diagram_height` |

**Actions:**

- **Save settings** — `PUT /api/displays/:id`; on success updates local state and resizes the background node
- **Close** — Escape key or clicking outside
- **Delete display** (admin only) — same `ConfirmDialog` flow as before; `DELETE /api/displays/:id` → redirect to `/displays`

### State

`settingsOpen: boolean` in `DiagramCanvas`. When settings panel is open, the element property panel is hidden (they share the right side of the canvas).

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| Unsupported file format | `400`; `Upload failed — unsupported format` in toolbar |
| File > 20 MB | `400`; `Upload failed — file too large (max 20 MB)` in toolbar |
| SVG sanitization produces empty doc | `400`; `Upload failed — SVG could not be sanitized` in toolbar |
| Upload network error | `Upload failed — please try again` in toolbar |
| `GET /api/displays/:id/uploads/:uploadId` 404 | `ImageNode` renders a broken-image placeholder (gray box with icon) |
| Canvas width/height set to 0 or negative | `PUT /api/displays/:id` rejects with `400`; settings panel shows inline error |

---

## Testing

**Unit:**
- `display_uploads` DB → ImageNode mapping (load + save round-trip)
- `POST /api/displays` sets `diagram_width: 1920`, `diagram_height: 1080`
- `PUT /api/displays/:id` accepts and persists `canvasWidth`/`canvasHeight`

**Integration:**
- `POST /api/displays/:id/uploads`: creates record, file on disk, role enforcement
- `GET /api/displays/:id/uploads/:uploadId`: correct content-type, 404 on missing
- `DELETE /api/displays/:id/uploads/:uploadId`: deletes record + file; `upload_id` NULLed on referencing elements
- `GET /api/displays/:id/elements`: `upload_id` included in image element rows

**Not in scope:**
- Orphan upload cleanup
- Multi-image drag-reorder
- Upload progress percentage (uploading indicator is binary: uploading / done)

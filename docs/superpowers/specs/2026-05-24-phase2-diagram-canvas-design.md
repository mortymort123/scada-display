# Phase 2: Diagram Upload + Display Canvas

**Date:** 2026-05-24
**Status:** Approved

## Goal

Designers can upload SVG or PNG/JPEG P&ID diagrams and view them in a zoomable, pannable full-screen canvas. Display CRUD works end-to-end. Operators can open any published display and see the background diagram.

---

## Architecture

**Overall approach:** RSC for the display list page (reads DB directly via Drizzle); full client component for the display viewer (fetches data via API, manages canvas state, will subscribe to WebSocket in Phase 3). REST API handles all mutations and file serving.

**Pan/zoom:** `react-zoom-pan-pinch` library — handles scroll wheel zoom, click-drag pan, fit-to-screen, pinch-to-zoom, and boundary clamping.

**SVG security model:** SVGs are sanitized with DOMPurify + jsdom at upload time and stored sanitized to disk. On every serve via `GET /api/uploads/:id`, the file is re-sanitized before sending (defense-in-depth). Upload files are stored outside `public/` and are never served statically — all access goes through the authenticated API endpoint.

---

## Database Schema

Single Drizzle migration adds two tables to the `scada_app` schema.

### `displays`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `name` | VARCHAR(255) NOT NULL | |
| `slug` | VARCHAR(255) UNIQUE NOT NULL | Auto-generated from name; URL-safe |
| `description` | TEXT | |
| `diagram_url` | TEXT | Nullable — populated when base layer is uploaded |
| `diagram_width` | INT | Native px width of the base diagram |
| `diagram_height` | INT | Native px height of the base diagram |
| `canvas_config` | JSONB DEFAULT `{}` | Zoom/pan defaults, grid settings (unused Phase 2) |
| `parent_id` | UUID → displays | Self-FK for hierarchy; NULL = root (schema-complete, unused Phase 2 UI) |
| `display_group` | VARCHAR(255) | Flat grouping label for sidebar |
| `sort_order` | INT DEFAULT 0 | Within group |
| `nav_links` | JSONB DEFAULT `[]` | Inter-display hotspots (schema-complete, unused Phase 2 UI) |
| `status` | VARCHAR(20) DEFAULT `draft` | `draft` or `published` |
| `published_snapshot` | JSONB | Frozen snapshot for viewers (Phase 3+) |
| `published_at` | TIMESTAMPTZ | |
| `published_by` | UUID → users | |
| `created_by` | UUID → users | |
| `updated_by` | UUID → users | |
| `created_at` / `updated_at` | TIMESTAMPTZ | |

### `display_layers`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `display_id` | UUID → displays ON DELETE CASCADE | |
| `name` | VARCHAR(255) NOT NULL | e.g. "Base floor plan" |
| `diagram_url` | TEXT NOT NULL | Internal file path (never exposed directly) |
| `diagram_format` | VARCHAR(20) NOT NULL DEFAULT `svg` | `svg`, `png`, `jpeg` |
| `layer_order` | INT NOT NULL DEFAULT 0 | 0 = base (bottom) |
| `is_base` | BOOLEAN DEFAULT false | Exactly one per display |
| `visible_default` | BOOLEAN DEFAULT true | |
| `opacity` | FLOAT DEFAULT 1.0 | 0.0–1.0 |
| `color_tint` | VARCHAR(7) | Optional hex tint e.g. `#3B82F6` |
| `created_at` | TIMESTAMPTZ | |

Phase 2 creates this table and enforces one base layer per display via application logic. Multi-layer management is Phase 10.

---

## File Upload & Serving

### `POST /api/upload/diagram` (designer+)

- Accepts `multipart/form-data`, single `file` field
- Validates format by magic bytes (not extension): SVG, PNG, JPEG
- Max size: 20 MB
- **SVG path:** sanitize with DOMPurify + jsdom; write sanitized content to disk; extract dimensions from the sanitized SVG viewBox/width/height attributes
- **Raster path:** write as-is; extract dimensions with `sharp`
- Generates a `fileId` (UUID); stores file at `uploads/diagrams/<fileId>.<ext>` (project root, not under `public/`)
- Returns `{ fileId, format, width, height }` — `fileId` is a transient identifier used only when calling `POST /api/displays/:id/layers` next; it is not a layer ID
- Returns `400` for unsupported format, oversized file, or SVG where sanitization produces an empty document

### `GET /api/uploads/:layerId` (viewer+)

- `:layerId` is the `display_layers.id` UUID — not the transient `fileId` from the upload step
- Looks up the `display_layers` record to find the file path (`uploads/diagrams/<fileId>.<ext>`)
- **SVG:** re-sanitizes at serve time (reads already-sanitized file, sanitizes again as defense-in-depth); returns `Content-Type: image/svg+xml`
- **Raster:** streams file with appropriate `Content-Type`
- Returns `404` if layer record not found or file missing from disk
- Used as `<img src="/api/uploads/:layerId">` for thumbnails (safe — SVG-as-image does not execute scripts)
- Used via `fetch("/api/uploads/:layerId").then(r => r.text())` for inline DOM injection in the viewer

---

## Display CRUD API

All routes under `src/app/api/displays/`.

### `POST /api/displays` (designer+)
Body: `{ name, description?, displayGroup?, slug? }`
- Slug auto-generated from name (lowercase, hyphens) if omitted
- Returns `409` if slug already taken
- Returns new display record

### `POST /api/displays/:id/layers` (designer+)
Body: `{ fileId, name? }` — `fileId` is the transient ID returned by `POST /api/upload/diagram`
- Creates base `display_layers` record (`is_base: true`, `layer_order: 0`); assigns its own UUID as `id`
- Sets `diagram_url` to `uploads/diagrams/<fileId>.<ext>`; copies `format`, `width`, `height` from upload metadata
- Updates `displays.diagram_url`, `diagram_width`, `diagram_height`
- Returns the new layer record including its `id` (used as `:layerId` for `GET /api/uploads/:layerId`)

### `GET /api/displays` (viewer+)
Returns: `{ id, name, slug, displayGroup, sortOrder, status, updatedAt, baseLayerId }[]`
- Grouped and sorted by `displayGroup`, then `sortOrder`, then `name`
- No SVG content in list response — thumbnails use `<img src="/api/uploads/:baseLayerId">`

### `GET /api/displays/:slug` (viewer+)
Returns full display record + layers array.
- Viewers get `published_snapshot` if status is `published` (Phase 3 enforcement; Phase 2 returns live data regardless)
- Designers always get live data

### `PUT /api/displays/:id` (designer+)
Body: any subset of `{ name, description, displayGroup, sortOrder, slug }`

### `DELETE /api/displays/:id` (admin only)
Cascades to layers and (Phase 3+) tags via DB FK.

---

## Display List Page

`src/app/displays/page.tsx` — RSC.

- Card grid: 3 columns desktop, 2 tablet, 1 mobile
- Each card: thumbnail (`<img src="/api/uploads/:baseLayerId" className="h-32 object-contain bg-gray-100">`), display name, group label (muted), last-updated, status badge (`draft` gray / `published` `#3B82F6` blue)
- Cards with no base layer show a diagram-icon placeholder thumbnail
- Cards grouped by `displayGroup` with section header; ungrouped displays at the bottom
- Click card → navigate to `/displays/:slug`
- Designer+: "New Display" button (top-right) → modal with name + description → `POST /api/displays` → redirect to viewer
- Designer+: kebab menu on each card → "Edit metadata" (inline modal), "Delete" (admin only, with confirmation)
- No pagination — SCADA deployments typically have 10–50 displays

---

## Display Viewer Page

`src/app/displays/[slug]/page.tsx` — thin RSC shell that renders `<DisplayViewer slug={slug} />` (client component).

**Data loading (client-side on mount):**
1. `GET /api/displays/:slug` → display metadata + base layer info
2. If `diagram_format === 'svg'`: `fetch("/api/uploads/:baseLayerId").then(r => r.text())` → stored as `svgContent` in state
3. If raster: no extra fetch; rendered via `<img src>`

**Canvas structure:**

```tsx
<TransformWrapper initialScale={1} minScale={0.1} maxScale={10}>
  {({ zoomToFit, resetTransform }) => (
    <>
      <ViewerToolbar
        onFitScreen={zoomToFit}
        onReset={resetTransform}
        isEditMode={editMode}
        onToggleEdit={() => setEditMode(e => !e)}
        userRole={role}
      />
      <TransformComponent wrapperStyle={{ width: '100%', height: '100%' }}>
        <div style={{ width: display.diagramWidth, height: display.diagramHeight, position: 'relative' }}>
          {svgContent
            ? <div dangerouslySetInnerHTML={{ __html: svgContent }} className="absolute inset-0" />
            : <img src={`/api/uploads/${baseLayer.id}`} className="absolute inset-0 w-full h-full" draggable={false} />}
          {/* Phase 3: <TagOverlay tags={tags} liveValues={liveValues} editMode={editMode} /> */}
        </div>
      </TransformComponent>
    </>
  )}
</TransformWrapper>
```

**Toolbar controls:** fit-to-screen, zoom in, zoom out, zoom % readout, edit toggle (designer+ only).

**Edit mode (Phase 2):** sets `editMode: true`, shows a "Editing" banner below the toolbar. No functional editing — the pattern is established for Phase 3.

**Page layout:** full viewport height minus AppShell header; canvas fills remaining space.

**Loading/error states:**
- Skeleton placeholder during `GET /api/displays/:slug` fetch
- Unknown slug → redirect to `/displays` with error message
- File missing from disk → error state inside the canvas area (not a full-page error)

---

## Two-Step Create Flow

1. Designer clicks "New Display" on the list page → modal: name (required) + description (optional) → `POST /api/displays` → redirects to `/displays/:slug`
2. Viewer page detects no base layer exists → shows "No diagram uploaded yet" placeholder with an upload area (drag-and-drop or file picker) → on file select: `POST /api/upload/diagram` (returns `fileId`) → `POST /api/displays/:id/layers` (passing `fileId`) → page refreshes with diagram rendered

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| Unsupported file format | `400` from upload endpoint; inline error in upload area |
| File > 20 MB | `400`; inline error |
| SVG sanitization produces empty doc | `400` with message "SVG could not be sanitized — check for unsupported elements" |
| Slug already taken | `409`; prompt designer to choose a different name |
| Display not found | `404`; redirect to `/displays` |
| Upload file missing from disk | `404` from `GET /api/uploads/:id`; canvas shows error state |

---

## Testing

**Unit tests:**
- Slug generation: spaces→hyphens, lowercase, dedup suffix on collision
- SVG sanitization: valid SVG passes through; `<script>` stripped; `onclick` stripped; external `xlink:href` stripped; `<foreignObject>` stripped; `<style>` stripped
- Format/size validation logic

**Integration tests (local PostgreSQL, existing test setup):**
- Display CRUD: create, list (grouped), get by slug, update, delete
- Layer creation after upload; `displays.diagram_url` updated correctly
- Role enforcement: viewer cannot `POST /api/displays`; non-admin cannot `DELETE /api/displays/:id`
- `GET /api/uploads/:id`: returns `404` for unknown layer; returns correct Content-Type for SVG vs PNG

**Not in scope for Phase 2:**
- E2E canvas interaction tests (zoom/pan behavior)
- Publish workflow tests (Phase 3)

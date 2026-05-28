# Grafana-Style Save, Property Panel Fixes, and Data Source Test

**Date:** 2026-05-29
**Status:** Approved

## Overview

Three related improvements to the display editor:

1. **Grafana-style save** — all canvas edits are held in React Flow state; nothing touches the backend until the designer clicks Save.
2. **Property panel fix** — shapes and tags can now be edited correctly; the stale-snapshot bug is eliminated and changes reflect live in the canvas.
3. **Data source test before saving** — a new API endpoint lets the creation dialog test credentials without first persisting the record.

Plus one small bug fix: clicking blank canvas now clears the property panel.

---

## 1. Grafana-Style Save

### Motivation

Today every mutation fires immediately: shapes auto-save via a 1 s debounce, tag properties save on blur, and tag bindings save via "Apply binding". This makes it impossible to freely explore edits or undo a session's worth of changes.

The new model: enter edit mode, change freely, Save when done.

### Button UX

| State | Button label | Click action |
|---|---|---|
| View mode | Edit | Enter edit mode |
| Edit mode | Save | Save all changes → exit edit mode |

The existing `onToggleEdit` prop is replaced by two distinct handlers: `onEnterEdit` and `onSave`. The "Editing" label is removed entirely.

No Discard button in this iteration (can be added later).

### What "Save" does

Two sequential API calls:

**Call 1 — elements + connectors** (no server changes needed)
`PUT /api/displays/{id}/elements`
Sends all non-background, non-tag nodes and all edges. Full delete-then-insert transaction. Already implemented; behaviour unchanged.

**Call 2 — tags + bindings** (new endpoint)
`PUT /api/displays/{id}/tags`
Sends all tag nodes' current data including embedded binding config. Full delete-then-insert transaction in a single DB transaction. Handles creates, updates, and deletes in one shot — any tag not in the payload is deleted.

Request body shape:
```ts
{
  tags: Array<{
    id: string;           // client UUID (stable for existing tags, new uuid() for new ones)
    label: string;
    x: number;            // 0–100 percent
    y: number;
    unit: string | null;
    decimalPlaces: number;
    thresholds: Array<{ min: number; max: number | null; color: string }>;
    binding: {
      dataSourceId: string;
      queryBuilder: {
        table: string;
        valueColumn: string;
        timeColumn: string;
        filterColumn: string;
        filterValue: string;
      };
      pollInterval: number;
      transform: { expression: string } | null;
    } | null;
  }>
}
```

### Auto-save removal

The `useEffect` in `DiagramCanvas` that calls `scheduleSave(nodes, edges)` on nodes/edges change is removed. `useCanvasSave` is still used — its `save()` function is called explicitly when the Save button is clicked, not reactively.

The save status indicator ("Saved" / "Saving…") remains in the toolbar but is now driven by the explicit save call.

---

## 2. Property Panel: Live Editing, No Stale State

### Root cause of the shape editing bug

`selectedNode` was stored as a `useState` snapshot in `DiagramCanvas`. When `PropertyPanel` called `setNodes()`, React Flow's internal store updated, but `selectedNode` kept the old snapshot. On re-render the panel received stale props and controlled inputs reverted to old values.

### Fix: derive selectedNode from live nodes

Replace `selectedNode: Node | null` state with `selectedNodeId: string | null`. Derive the node inline:

```ts
const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
```

Because this is derived from the `nodes` array (which React Flow keeps current), every `setNodes()` call — from anywhere — automatically gives the panel fresh data on the next render.

### Property panel write model

`PropertyPanel` and `TagConfigPanel` write directly into the React Flow node via `setNodes()` on every `onChange`. No local state is needed.

**Removed from TagConfigPanel:**
- `onBlur` save calls to `/api/tags/{id}`
- "Apply binding" button and its `applyBinding()` fetch call
- Per-field `saveField()` function

**Removed from PropertyPanel (shapes/connectors):**
- No change was needed here; the `updateNodeStyle` / `updateNodeData` functions already call `setNodes()`. The bug fix (selectedNodeId) makes them work correctly.

Tag nodes placed on canvas use `uuid()` as their ID immediately (already the case). The ID is stable — it becomes the DB primary key on Save.

---

## 3. Tag Test Button

Since bindings are unsaved until the designer clicks Save, the tag may not exist in the DB yet. The existing `POST /api/tags/{id}/test` endpoint cannot be used.

### New endpoint

`POST /api/tags/test` — no ID in the path. Accepts the binding config directly in the request body:

```ts
{
  dataSourceId: string;
  queryBuilder: {
    table: string;
    valueColumn: string;
    timeColumn: string;
    filterColumn: string;
    filterValue: string;
  };
  transform?: { expression: string } | null;
}
```

Runs the same query logic as the existing test endpoint. Returns `{ value }` or `{ error }`.

The "Test" button in `TagConfigPanel` reads the current node data (binding fields) and calls this endpoint. The existing `POST /api/tags/{id}/test` endpoint is kept but becomes unused by the UI.

---

## 4. Data Source Test Before Saving

### New endpoint

`POST /api/admin/data-sources/test` — accepts raw credentials in the body, no ID required. Admin role required.

```ts
{
  host: string;
  port: number;
  database: string;
  schema?: string;   // accepted but not used in the connection test (search_path is per-query)
  username: string;
  password: string;
  sslMode: 'disable' | 'require' | 'verify-full';
}
```

Calls `DataSourceManager.testWithConfig(config)`, which builds a temporary pool, runs `BEGIN READ ONLY; SELECT 1; ROLLBACK`, destroys the pool, returns `{ ok: true }` or `{ ok: false, error: string }`.

A new `testWithConfig(config)` method is added to `DataSourceManager` to expose this without a DB lookup. The existing `testConnection(dataSourceId: string)` method is kept unchanged (loads config from DB by ID).

### Dialog changes

In `DataSourceDialog`:
- "Test connection" button is always rendered (not just when `existing` is truthy).
- In creation mode: calls `POST /api/admin/data-sources/test` with form state. Disabled when `password` field is blank.
- In edit mode: continues to call `POST /api/admin/data-sources/{id}/test` (existing behaviour — tests the saved, decrypted credentials). If the user has typed a new password, they should save first.

---

## 5. Background Node Click Bug Fix

In `DiagramCanvas.onNodeClick`, when `node.id === BACKGROUND_NODE_ID`, add:

```ts
setSelectedNodeId(null);
setSelectedEdge(null);
return;
```

Before this fix, clicking empty canvas fired `onNodeClick` with the background node (which covers the full canvas). The handler returned early without clearing selection, so the property panel stayed visible.

---

## Files Affected

| File | Change |
|---|---|
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Remove auto-save effect; `selectedNodeId` pattern; Save button handler; `onToggleEdit` split |
| `src/app/displays/[slug]/canvas/PropertyPanel.tsx` | Remove local state from TagConfigPanel; write directly via setNodes; remove Apply binding / onBlur saves; test button uses new endpoint |
| `src/app/displays/[slug]/canvas/useCanvasSave.ts` | Also return `save` directly (currently only `scheduleSave` is returned); `save()` called explicitly on Save click; `scheduleSave` no longer used |
| `src/app/api/displays/[id]/tags/route.ts` | Add `PUT` handler: full replace tags + bindings in transaction |
| `src/app/api/tags/test/route.ts` | New file: `POST /api/tags/test` with body-supplied config |
| `src/app/api/admin/data-sources/test/route.ts` | New file: `POST /api/admin/data-sources/test` with body-supplied config |
| `src/lib/data-source-manager.ts` | Add `testWithConfig(config)` public method |
| `src/app/admin/data-sources/_components/DataSourceDialog.tsx` | Always show Test button; creation mode calls new endpoint |

# Delete Display Feature — Design Spec

**Date:** 2026-05-25
**Status:** Approved
**Phase:** 2 gap-fill (API was implemented; UI was never built)

---

## Background

`DELETE /api/displays/:id` has been implemented and enforced as admin-only since Phase 2. Cascade deletes on `display_layers`, `display_elements`, and `display_connectors` are already in place. The UI side was never spec'd or built — this spec fills that gap.

---

## Scope

UI-only. No backend changes required.

---

## Architecture & Data Flow

1. Admin visits a display page (view or edit mode).
2. A "Delete display" button is always visible in the canvas header, gated on `userRole === 'admin'`.
3. Clicking the button opens a `ConfirmDialog` overlay naming the display.
4. Admin clicks "Delete" in the dialog → `DELETE /api/displays/:id` is called.
5. On **204**: navigate to `/displays` via `router.push`.
6. On **404**: treat as success (already deleted) — navigate to `/displays`.
7. On any other error: dialog stays open, shows error message, re-enables buttons for retry.

---

## Components

### `src/components/ui/ConfirmDialog.tsx` (new)

Reusable confirmation modal. Props:

| Prop | Type | Description |
|---|---|---|
| `title` | `string` | Dialog heading |
| `message` | `string` | Body text (supports a display name callout) |
| `confirmLabel` | `string` | Label for the destructive confirm button |
| `onConfirm` | `() => void` | Called when admin clicks confirm |
| `onCancel` | `() => void` | Called when admin clicks cancel or backdrop |
| `pending` | `boolean` | Disables both buttons, shows loading label on confirm |

Renders a fixed full-screen backdrop (semi-transparent) with a centered card. Confirm button is styled red (destructive). Cancel button is secondary. Both buttons disabled when `pending`. No external library.

### `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` (modified)

**Header additions:**
- Import `useRouter` from `next/navigation`.
- Import `ConfirmDialog`.
- Add local state: `confirmOpen: boolean`, `deleting: boolean`, `deleteError: string | null`.
- Add `handleDelete` async function: calls `DELETE /api/displays/${displayId}`, navigates on 204/404, sets `deleteError` on other failures.
- In the header bar, render a "Delete display" button when `userRole === 'admin'` (always, regardless of `editMode`). Clicking it sets `confirmOpen = true`.
- Render `<ConfirmDialog>` when `confirmOpen`, with:
  - `title`: `"Delete display?"`
  - `message`: `'This will permanently delete "' + displayName + '" and all its layers, shapes, and connectors. This cannot be undone.'`
  - `confirmLabel`: `"Delete"`
  - `onConfirm`: `handleDelete`
  - `onCancel`: closes dialog and clears error
  - `pending`: `deleting`

No changes to `DisplayViewer.tsx` or the page — `displayId` and `displayName` are already available in `DiagramCanvas`.

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| 204 success | Navigate to `/displays` |
| 404 (already deleted) | Navigate to `/displays` |
| 403 (shouldn't happen — button is admin-gated) | Show error in dialog |
| Network / 5xx error | Show "Failed to delete display — please try again" in dialog; re-enable buttons |
| Mid-request cancel attempt | Both buttons disabled during request; cancel is unavailable |

---

## Testing

### `ConfirmDialog` unit tests
- Renders `title` and `message`.
- Calls `onConfirm` when confirm button clicked.
- Calls `onCancel` when cancel button clicked.
- Disables both buttons and shows loading label when `pending` is true.

### `DiagramCanvas` integration tests
- "Delete display" button is visible when `userRole === 'admin'`.
- "Delete display" button is not rendered when `userRole === 'designer'`.
- Clicking the button opens the `ConfirmDialog` with the correct display name in the message.
- Confirming calls `DELETE /api/displays/:id` and redirects to `/displays` on 204.
- A non-204/404 response shows the error message in the dialog and keeps it open.

---

## What Is Not In Scope

- Soft-delete / archive (displays are permanently deleted).
- Delete from the displays list page (list-page card actions are a separate feature).
- Duplicate display action (separate feature, referenced in requirements).

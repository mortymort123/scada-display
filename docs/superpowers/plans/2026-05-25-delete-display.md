# Delete Display Feature — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin-only "Delete display" button to the canvas header that opens a named confirmation dialog and, on confirm, deletes the display via the existing API and redirects to `/displays`.

**Architecture:** No backend changes — `DELETE /api/displays/:id` (admin-only, cascades layers/elements/connectors) is already implemented. A new reusable `ConfirmDialog` component provides the overlay UI. `DiagramCanvas` gains a header button (visible to admins at all times) that opens the dialog and calls the API.

**Tech Stack:** React 19, Next.js 15, Tailwind CSS, Vitest (node environment — no JSDOM, so no React component tests)

---

## File Map

| File | Action | Purpose |
|---|---|---|
| `src/components/ui/ConfirmDialog.tsx` | **Create** | Reusable modal overlay for destructive confirmations |
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | **Modify** | Add delete button to header + wire up dialog |

No other files change.

---

## Task 1: Create `ConfirmDialog` component

**Files:**
- Create: `src/components/ui/ConfirmDialog.tsx`

- [ ] **Step 1: Create the file**

```tsx
'use client';
import { Button } from './Button';

interface Props {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  pending: boolean;
  errorMessage?: string;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  pending,
  errorMessage,
}: Props) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/40"
        onClick={!pending ? onCancel : undefined}
      />
      <div className="relative z-10 w-full max-w-sm rounded-lg border bg-white p-5 shadow-xl">
        <h2 className="mb-2 font-semibold text-gray-900">{title}</h2>
        <p className="mb-4 text-sm text-gray-600">{message}</p>
        {errorMessage && (
          <p className="mb-4 text-sm text-red-600" role="alert">
            {errorMessage}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={pending}>
            {pending ? 'Deleting…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify types**

```bash
npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/components/ui/ConfirmDialog.tsx
git commit -m "feat: add ConfirmDialog component"
```

---

## Task 2: Add delete button and dialog to `DiagramCanvas`

**Files:**
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

The canvas header currently has the display name on the left and an Edit/Editing toggle button on the right. We add a "Delete display" button to the right of that toggle, visible only to admins.

- [ ] **Step 1: Add imports**

At the top of `DiagramCanvas.tsx`, add two imports. The file starts with `'use client';`. Add after the existing import block (after line 27, `import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';`):

```tsx
import { useRouter } from 'next/navigation';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
```

- [ ] **Step 2: Add state and `handleDelete` inside `DiagramCanvasInner`**

Inside `DiagramCanvasInner`, after the existing state declarations (after `const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);`), add:

```tsx
const router = useRouter();
const [confirmOpen, setConfirmOpen] = useState(false);
const [deleting, setDeleting] = useState(false);
const [deleteError, setDeleteError] = useState<string | null>(null);

async function handleDelete() {
  setDeleting(true);
  setDeleteError(null);
  try {
    const res = await fetch(`/api/displays/${displayId}`, { method: 'DELETE' });
    if (res.status === 204 || res.status === 404) {
      router.push('/displays');
      return;
    }
    setDeleteError('Failed to delete display — please try again');
  } catch {
    setDeleteError('Failed to delete display — please try again');
  } finally {
    setDeleting(false);
  }
}
```

- [ ] **Step 3: Add the delete button in the header**

Locate the header bar's `ml-auto` div (currently contains only the Edit/Editing toggle):

```tsx
<div className="ml-auto flex items-center gap-2">
  {isDesigner && (
    <button
      onClick={onToggleEdit}
      ...
    >
      {editMode ? 'Editing' : 'Edit'}
    </button>
  )}
</div>
```

Replace it with (adding the delete button before the edit toggle):

```tsx
<div className="ml-auto flex items-center gap-2">
  {userRole === 'admin' && (
    <button
      onClick={() => { setConfirmOpen(true); setDeleteError(null); }}
      className="rounded px-2 py-1 text-xs font-medium transition-colors bg-red-50 text-red-700 hover:bg-red-100"
    >
      Delete display
    </button>
  )}
  {isDesigner && (
    <button
      onClick={onToggleEdit}
      className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
        editMode ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
      }`}
    >
      {editMode ? 'Editing' : 'Edit'}
    </button>
  )}
</div>
```

- [ ] **Step 4: Render `ConfirmDialog`**

Inside `DiagramCanvasInner`'s return, just before the final `</div>` that closes the outermost `<div className="flex h-full flex-col">`, add:

```tsx
{confirmOpen && (
  <ConfirmDialog
    title="Delete display?"
    message={`This will permanently delete "${displayName}" and all its layers, shapes, and connectors. This cannot be undone.`}
    confirmLabel="Delete"
    onConfirm={handleDelete}
    onCancel={() => { setConfirmOpen(false); setDeleteError(null); }}
    pending={deleting}
    errorMessage={deleteError ?? undefined}
  />
)}
```

- [ ] **Step 5: Verify types**

```bash
npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/displays/[slug]/canvas/DiagramCanvas.tsx
git commit -m "feat: add delete display button and confirmation dialog to canvas header"
```

---

## Task 3: Verify

**Note on tests:** `vitest` runs in `environment: 'node'` — no JSDOM/React Testing Library is configured. React component tests are not possible in the current setup. The DELETE API is already covered by `tests/integration/displays-api.test.ts` (see the `DELETE /api/displays/[id]` describe block). No new automated tests are required for this UI-only feature.

- [ ] **Step 1: Run the full test suite to check for regressions**

```bash
npx vitest run
```

Expected: all existing tests pass. Zero new failures.

- [ ] **Step 2: Run a full typecheck**

```bash
npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Manual smoke test**

Start the dev server:

```bash
npm run dev
```

Then verify:
1. Log in as an **admin** user and open any display — a "Delete display" button appears in the header (red tint, top right).
2. Log in as a **designer** user — the "Delete display" button is absent.
3. As admin, click "Delete display" — the confirmation dialog appears with the correct display name in the message body.
4. Click "Cancel" — the dialog closes, the display is unchanged.
5. Click "Delete display" again, then click "Delete" in the dialog — the display is deleted and the browser redirects to `/displays`.
6. Verify the deleted display no longer appears in the list.

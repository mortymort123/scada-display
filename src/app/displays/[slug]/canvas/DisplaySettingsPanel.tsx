'use client';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface DisplaySettingsPanelProps {
  displayId: string;
  displayName: string;
  description: string;
  canvasWidth: number;
  canvasHeight: number;
  refreshInterval: number;
  userRole: string;
  onClose: () => void;
  onSaved: (updates: { name: string; description: string; canvasWidth: number; canvasHeight: number; refreshInterval: number }) => void;
  onDeleted: () => void;
}

export function DisplaySettingsPanel({
  displayId,
  displayName,
  description,
  canvasWidth,
  canvasHeight,
  refreshInterval,
  userRole,
  onClose,
  onSaved,
  onDeleted,
}: DisplaySettingsPanelProps) {
  const [name, setName] = useState(displayName);
  const [desc, setDesc] = useState(description);
  const [width, setWidth] = useState(String(canvasWidth));
  const [height, setHeight] = useState(String(canvasHeight));
  const [intervalVal, setIntervalVal] = useState(String(refreshInterval));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isAdmin = userRole === 'admin';

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const w = parseInt(width, 10);
    const h = parseInt(height, 10);
    const ri = parseInt(intervalVal, 10);
    if (isNaN(w) || w < 100 || w > 10000) { setError('Width must be between 100 and 10,000'); return; }
    if (isNaN(h) || h < 100 || h > 10000) { setError('Height must be between 100 and 10,000'); return; }
    if (isNaN(ri) || ri < 1 || ri > 3600) { setError('Refresh interval must be between 1 and 3600 seconds'); return; }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/displays/${displayId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, description: desc || undefined, canvasWidth: w, canvasHeight: h, refreshInterval: ri }),
      });
      if (!res.ok) { setError('Failed to save settings'); return; }
      onSaved({ name, description: desc, canvasWidth: w, canvasHeight: h, refreshInterval: ri });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/displays/${displayId}`, { method: 'DELETE' });
      if (res.status === 204 || res.status === 404) { onDeleted(); return; }
      setDeleteError('Failed to delete display — please try again');
    } catch {
      setDeleteError('Failed to delete display — please try again');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="absolute right-0 top-0 h-full w-72 border-l bg-white shadow-lg z-50 flex flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="font-semibold text-sm">Display Settings</h2>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-700 text-xl leading-none"
          aria-label="Close settings"
        >
          ×
        </button>
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-3 p-4 flex-1 overflow-y-auto">
        <div className="space-y-1">
          <label className="text-xs text-gray-500">Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-gray-500">Description</label>
          <textarea
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            rows={2}
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-gray-500">Canvas width (px)</label>
          <input
            type="number"
            min={100}
            max={10000}
            value={width}
            onChange={(e) => setWidth(e.target.value)}
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-gray-500">Canvas height (px)</label>
          <input
            type="number"
            min={100}
            max={10000}
            value={height}
            onChange={(e) => setHeight(e.target.value)}
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-gray-500">Default refresh interval (s)</label>
          <input
            type="number"
            min={1}
            max={3600}
            value={intervalVal}
            onChange={(e) => setIntervalVal(e.target.value)}
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={saving || !name.trim()}
          className="w-full rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save settings'}
        </button>

        {isAdmin && (
          <div className="mt-auto pt-4 border-t">
            <button
              type="button"
              onClick={() => { setConfirmDelete(true); setDeleteError(null); }}
              className="w-full rounded border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100"
            >
              Delete display
            </button>
          </div>
        )}
      </form>

      {confirmDelete && (
        <ConfirmDialog
          title="Delete display?"
          message={`This will permanently delete "${displayName}" and all its elements. This cannot be undone.`}
          confirmLabel="Delete"
          onConfirm={handleDelete}
          onCancel={() => { setConfirmDelete(false); setDeleteError(null); }}
          pending={deleting}
          errorMessage={deleteError ?? undefined}
        />
      )}
    </div>
  );
}

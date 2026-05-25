'use client';
import { useEffect, useState } from 'react';
import { DiagramCanvas } from './canvas/DiagramCanvas';

interface Layer {
  id: string;
  diagramFormat: string;
}

interface DisplayData {
  id: string;
  name: string;
  slug: string;
  diagramWidth: number | null;
  diagramHeight: number | null;
  status: string;
  layers: Layer[];
}

interface Props {
  slug: string;
  userRole: string;
}

export default function DisplayViewer({ slug, userRole }: Props) {
  const [display, setDisplay] = useState<DisplayData | null>(null);
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);

  useEffect(() => {
    fetch(`/api/displays/${slug}`)
      .then(async (res) => {
        if (res.status === 404) { setError('Display not found'); return; }
        if (!res.ok) { setError('Failed to load display'); return; }
        const data: DisplayData = await res.json();
        setDisplay(data);

        const svgLayer = data.layers.find((l) => l.diagramFormat === 'svg');
        if (svgLayer) {
          const svgRes = await fetch(`/api/uploads/${svgLayer.id}`);
          if (svgRes.ok) setSvgContent(await svgRes.text());
        }
      })
      .catch(() => setError('Network error'));
  }, [slug]);

  if (error) {
    return <div className="flex h-full items-center justify-center text-red-600 text-sm">{error}</div>;
  }

  if (!display) {
    return <div className="flex h-full items-center justify-center text-gray-400 text-sm">Loading…</div>;
  }

  const baseLayer = display.layers[0] ?? null;
  const canvasW = display.diagramWidth ?? 1200;
  const canvasH = display.diagramHeight ?? 900;

  if (!baseLayer) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-gray-500 text-sm">
        <p>No diagram uploaded yet.</p>
        {(userRole === 'designer' || userRole === 'admin') && (
          <UploadArea displayId={display.id} onUploaded={() => window.location.reload()} />
        )}
      </div>
    );
  }

  return (
    <DiagramCanvas
      displayId={display.id}
      displayName={display.name}
      diagramWidth={canvasW}
      diagramHeight={canvasH}
      svgContent={svgContent}
      baseLayerId={baseLayer.id}
      userRole={userRole}
      editMode={editMode}
      onToggleEdit={() => setEditMode((e) => !e)}
    />
  );
}

function UploadArea({ displayId, onUploaded }: { displayId: string; onUploaded: () => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploadRes = await fetch('/api/upload/diagram', { method: 'POST', body: form });
      if (!uploadRes.ok) {
        const body = await uploadRes.json();
        setError(body.error ?? 'Upload failed');
        return;
      }
      const { fileId, format, width, height } = await uploadRes.json();
      const layerRes = await fetch(`/api/displays/${displayId}/layers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fileId, format, width, height }),
      });
      if (!layerRes.ok) { setError('Failed to attach diagram'); return; }
      onUploaded();
    } finally {
      setUploading(false);
    }
  }

  return (
    <label className="cursor-pointer rounded border-2 border-dashed border-gray-300 px-6 py-4 text-center hover:border-blue-400">
      <input
        type="file"
        accept=".svg,.png,.jpg,.jpeg"
        className="hidden"
        disabled={uploading}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
      />
      {uploading ? 'Uploading…' : 'Click to upload a diagram (SVG, PNG, JPEG — max 20 MB)'}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </label>
  );
}

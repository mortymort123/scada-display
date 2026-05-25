'use client';
import { useEffect, useState } from 'react';
// Temporary stubs — react-zoom-pan-pinch removed; replaced by DiagramCanvas in Task 8
const TransformWrapper = ({ children }: { children: React.ReactNode }) => <>{children}</>;
const TransformComponent = ({ children }: { children: React.ReactNode }) => <>{children}</>;

interface Layer {
  id: string;
  diagramFormat: string;
  diagramUrl: string;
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

  const isDesigner = userRole === 'designer' || userRole === 'admin';

  useEffect(() => {
    fetch(`/api/displays/${slug}`)
      .then(async (res) => {
        if (res.status === 404) { setError('Display not found'); return; }
        if (!res.ok) { setError('Failed to load display'); return; }
        const data: DisplayData = await res.json();
        setDisplay(data);

        const base = data.layers.find((l) => l.diagramFormat === 'svg');
        if (base) {
          const svgRes = await fetch(`/api/uploads/${base.id}`);
          if (svgRes.ok) setSvgContent(await svgRes.text());
        }
      })
      .catch(() => setError('Network error'));
  }, [slug]);

  if (error) {
    return (
      <div className="flex h-full items-center justify-center text-red-600 text-sm">{error}</div>
    );
  }

  if (!display) {
    return <div className="flex h-full items-center justify-center text-gray-400 text-sm">Loading…</div>;
  }

  const anyBaseLayer = display.layers[0] ?? null;
  const canvasW = display.diagramWidth ?? 1200;
  const canvasH = display.diagramHeight ?? 900;

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{display.name}</span>
        <span
          className={`text-xs px-1.5 py-0.5 rounded ${
            display.status === 'published' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'
          }`}
        >
          {display.status}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {isDesigner && (
            <button
              onClick={() => setEditMode((e) => !e)}
              className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                editMode
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {editMode ? 'Editing' : 'Edit'}
            </button>
          )}
        </div>
      </div>

      {editMode && (
        <div className="shrink-0 bg-blue-50 border-b border-blue-200 px-3 py-1.5 text-xs text-blue-700">
          Edit mode — tag placement available in Phase 3
        </div>
      )}

      {/* Canvas */}
      <div className="relative flex-1 overflow-hidden bg-gray-200">
        {display.layers.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-gray-500 text-sm">
            <p>No diagram uploaded yet.</p>
            {isDesigner && (
              <UploadArea displayId={display.id} onUploaded={() => window.location.reload()} />
            )}
          </div>
        ) : (
          <TransformWrapper initialScale={1} minScale={0.05} maxScale={20} centerOnInit>
            <TransformComponent
              wrapperStyle={{ width: '100%', height: '100%' }}
              contentStyle={{ width: canvasW, height: canvasH }}
            >
              <div style={{ width: canvasW, height: canvasH, position: 'relative' }}>
                {svgContent ? (
                  <div
                    className="absolute inset-0"
                    dangerouslySetInnerHTML={{ __html: svgContent }}
                  />
                ) : anyBaseLayer ? (
                  <img
                    src={`/api/uploads/${anyBaseLayer.id}`}
                    alt={display.name}
                    className="absolute inset-0 w-full h-full object-contain"
                    draggable={false}
                  />
                ) : null}
              </div>
            </TransformComponent>
          </TransformWrapper>
        )}
      </div>
    </div>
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

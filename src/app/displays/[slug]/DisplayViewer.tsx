'use client';
import { useEffect, useState } from 'react';
import { DiagramCanvas } from './canvas/DiagramCanvas';

interface DisplayData {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  diagramWidth: number | null;
  diagramHeight: number | null;
  refreshInterval: number;
  status: string;
}

interface Props {
  slug: string;
  userRole: string;
}

export default function DisplayViewer({ slug, userRole }: Props) {
  const [display, setDisplay] = useState<DisplayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);

  useEffect(() => {
    fetch(`/api/displays/${slug}`)
      .then(async (res) => {
        if (res.status === 404) { setError('Display not found'); return; }
        if (!res.ok) { setError('Failed to load display'); return; }
        setDisplay(await res.json());
      })
      .catch(() => setError('Network error'));
  }, [slug]);

  if (error) {
    return <div className="flex h-full items-center justify-center text-red-600 text-sm">{error}</div>;
  }

  if (!display) {
    return <div className="flex h-full items-center justify-center text-gray-400 text-sm">Loading…</div>;
  }

  return (
    <DiagramCanvas
      displayId={display.id}
      displayName={display.name}
      displayDescription={display.description ?? ''}
      canvasWidth={display.diagramWidth ?? 1920}
      canvasHeight={display.diagramHeight ?? 1080}
      refreshInterval={display.refreshInterval ?? 10}
      userRole={userRole}
      editMode={editMode}
      onEnterEdit={() => setEditMode(true)}
      onSaveComplete={() => setEditMode(false)}
    />
  );
}

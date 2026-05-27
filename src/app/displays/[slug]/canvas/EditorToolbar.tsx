'use client';
import { useEffect, useRef, useState } from 'react';
import { SHAPE_TYPES, SHAPE_LABELS, type ShapeType } from '@/lib/canvas/shape-paths';
import type { SaveStatus } from './useCanvasSave';

export type ActiveTool = 'select' | 'connector' | 'delete' | 'image' | 'tag' | ShapeType;

interface EditorToolbarProps {
  activeTool: ActiveTool;
  onToolChange: (tool: ActiveTool) => void;
  saveStatus: SaveStatus;
  uploadStatus: 'idle' | 'uploading' | 'error';
  onImagePicked: (file: File) => void;
}

export function EditorToolbar({
  activeTool,
  onToolChange,
  saveStatus,
  uploadStatus,
  onImagePicked,
}: EditorToolbarProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'v' || e.key === 'V') onToolChange('select');
      if (e.key === 'l' || e.key === 'L') onToolChange('connector');
      if (e.key === 'd' || e.key === 'D') onToolChange('delete');
      if (e.key === 'i' || e.key === 'I') onToolChange('image');
      if (e.key === 't' || e.key === 'T') onToolChange('tag');
      if (e.key === 's' || e.key === 'S') setPaletteOpen((o) => !o);
      if (e.key === 'Escape') { onToolChange('select'); setPaletteOpen(false); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToolChange]);

  // Open file picker whenever image tool is activated
  useEffect(() => {
    if (activeTool === 'image') {
      fileInputRef.current?.click();
    }
  }, [activeTool]);

  const isShape = SHAPE_TYPES.includes(activeTool as ShapeType);

  const statusLabel = (() => {
    if (uploadStatus === 'uploading') return 'Uploading…';
    if (uploadStatus === 'error') return 'Upload failed';
    const map: Record<SaveStatus, string> = {
      idle: '', saving: 'Saving…', saved: 'Saved', error: 'Error — click to retry',
    };
    return map[saveStatus];
  })();

  return (
    <div className="absolute left-3 top-1/2 z-50 -translate-y-1/2 flex flex-col gap-1">
      {/* Select */}
      <ToolButton label="Select" shortcut="V" active={activeTool === 'select'}
        onClick={() => { onToolChange('select'); setPaletteOpen(false); }}>
        ↖
      </ToolButton>

      {/* Shapes */}
      <div className="relative">
        <ToolButton label="Shapes" shortcut="S" active={isShape || paletteOpen}
          onClick={() => setPaletteOpen((o) => !o)}>
          ⬜
        </ToolButton>
        {paletteOpen && (
          <div className="absolute left-12 top-0 z-50 w-64 rounded-lg border bg-white shadow-lg p-2">
            <div className="grid grid-cols-4 gap-1">
              {SHAPE_TYPES.map((type) => (
                <button key={type}
                  onClick={() => { onToolChange(type); setPaletteOpen(false); }}
                  className={`rounded px-1 py-1.5 text-xs text-center transition-colors hover:bg-blue-50 ${
                    activeTool === type ? 'bg-blue-100 text-blue-700' : 'text-gray-700'
                  }`}>
                  {SHAPE_LABELS[type]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Connector */}
      <ToolButton label="Connector" shortcut="L" active={activeTool === 'connector'}
        onClick={() => { onToolChange('connector'); setPaletteOpen(false); }}>
        —
      </ToolButton>

      {/* Delete */}
      <ToolButton label="Delete" shortcut="D" active={activeTool === 'delete'}
        onClick={() => { onToolChange('delete'); setPaletteOpen(false); }}>
        ✕
      </ToolButton>

      {/* Image */}
      <ToolButton label="Image" shortcut="I" active={activeTool === 'image'}
        onClick={() => { onToolChange('image'); setPaletteOpen(false); }}>
        ▣
      </ToolButton>

      {/* Tag */}
      <ToolButton label="Tag" shortcut="T" active={activeTool === 'tag'}
        onClick={() => { onToolChange('tag'); setPaletteOpen(false); }}>
        ⬡
      </ToolButton>

      <input
        ref={fileInputRef}
        type="file"
        accept=".svg,.png,.jpg,.jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) { onImagePicked(f); e.target.value = ''; }
          onToolChange('select');
        }}
      />

      {statusLabel && (
        <span className={`mt-1 text-center text-xs whitespace-nowrap ${
          uploadStatus === 'error' ? 'text-red-500' : 'text-gray-500'
        }`}>
          {statusLabel}
        </span>
      )}
    </div>
  );
}

function ToolButton({
  children, label, shortcut, active, onClick,
}: {
  children: React.ReactNode;
  label: string;
  shortcut: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      title={`${label} (${shortcut})`}
      onClick={onClick}
      className={`w-10 h-10 rounded-lg text-sm font-medium transition-colors flex items-center justify-center shadow-sm border ${
        active
          ? 'bg-blue-600 text-white border-blue-700'
          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
      }`}
    >
      {children}
    </button>
  );
}

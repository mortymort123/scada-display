'use client';
import { useEffect, useState } from 'react';
import { type NodeProps, NodeResizer } from '@xyflow/react';

export interface ImageNodeData {
  uploadId: string | null;
  format: string;
  displayId: string;
  [key: string]: unknown;
}

export function ImageNode({ data, selected }: NodeProps) {
  const { uploadId, format, displayId } = data as ImageNodeData;
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const src = uploadId
    ? `/api/displays/${displayId}/uploads/${uploadId}`
    : null;

  useEffect(() => {
    if (!src || format !== 'svg') return;
    setSvgContent(null);
    setError(false);
    fetch(src)
      .then((r) => {
        if (!r.ok) { setError(true); return null; }
        return r.text();
      })
      .then((text) => { if (text) setSvgContent(text); })
      .catch(() => setError(true));
  }, [src, format]);

  if (!src || error) {
    return (
      <div className="relative w-full h-full">
        <NodeResizer isVisible={selected} minWidth={20} minHeight={20} />
        <div className="flex w-full h-full items-center justify-center bg-gray-100 text-gray-400 text-xs">
          Image unavailable
        </div>
      </div>
    );
  }

  if (format === 'svg') {
    return (
      <div className="relative w-full h-full overflow-hidden">
        <NodeResizer isVisible={selected} minWidth={20} minHeight={20} />
        {svgContent ? (
          <div
            className="absolute inset-0"
            // SVG is re-sanitized at serve time before reaching this component
            dangerouslySetInnerHTML={{ __html: svgContent }}
          />
        ) : (
          <div className="flex w-full h-full items-center justify-center bg-gray-50 text-gray-300 text-xs">
            Loading…
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden">
      <NodeResizer isVisible={selected} minWidth={20} minHeight={20} />
      <img
        src={src}
        alt=""
        className="absolute inset-0 w-full h-full object-contain"
        draggable={false}
        onError={() => setError(true)}
      />
    </div>
  );
}

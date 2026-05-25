'use client';
import { type NodeProps } from '@xyflow/react';

export interface BackgroundNodeData {
  svgContent: string | null;
  layerId: string | null;
  diagramWidth: number;
  diagramHeight: number;
  [key: string]: unknown;
}

export function BackgroundNode({ data }: NodeProps) {
  const { svgContent, layerId, diagramWidth, diagramHeight } = data as BackgroundNodeData;
  return (
    <div
      style={{ width: diagramWidth, height: diagramHeight, userSelect: 'none', pointerEvents: 'none' }}
    >
      {svgContent ? (
        <div
          className="absolute inset-0"
          // SVG is already sanitized at upload and re-sanitized at serve time
          dangerouslySetInnerHTML={{ __html: svgContent }}
        />
      ) : layerId ? (
        <img
          src={`/api/uploads/${layerId}`}
          alt="diagram background"
          className="absolute inset-0 w-full h-full object-contain"
          draggable={false}
        />
      ) : (
        <div className="flex h-full items-center justify-center text-gray-400 text-sm">
          No diagram uploaded
        </div>
      )}
    </div>
  );
}

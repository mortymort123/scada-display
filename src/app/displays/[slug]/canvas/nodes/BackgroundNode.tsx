'use client';
import { type NodeProps } from '@xyflow/react';

export interface BackgroundNodeData {
  canvasWidth: number;
  canvasHeight: number;
  [key: string]: unknown;
}

export function BackgroundNode({ data }: NodeProps) {
  const { canvasWidth, canvasHeight } = data as BackgroundNodeData;
  return (
    <div
      style={{
        width: canvasWidth,
        height: canvasHeight,
        backgroundColor: '#ffffff',
        userSelect: 'none',
        pointerEvents: 'none',
      }}
    />
  );
}

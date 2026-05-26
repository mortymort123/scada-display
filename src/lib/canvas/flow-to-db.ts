import type { Node, Edge } from '@xyflow/react';
import { pixelsToPercent, pixelWidthToPct, pixelHeightToPct } from './percent-convert';
import type { ElementNodeData, ImageNodeData } from './db-to-flow';

export interface DbElementPayload {
  id: string;
  elementType: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  label: string | null;
  style: Record<string, unknown>;
  uploadId: string | null;
}

export interface DbConnectorPayload {
  id: string;
  sourceId: string;
  targetId: string;
  sourceHandle: string | null;
  targetHandle: string | null;
  label: string | null;
  style: Record<string, unknown>;
}

export function nodeToDbElement(
  node: Node,
  canvasWidth: number,
  canvasHeight: number,
): DbElementPayload {
  const w = typeof node.style?.width === 'number' ? node.style.width : 120;
  const h = typeof node.style?.height === 'number' ? node.style.height : 80;
  const pct = pixelsToPercent(node.position.x, node.position.y, canvasWidth, canvasHeight);

  if (node.type === 'image') {
    const data = node.data as ImageNodeData;
    return {
      id: node.id,
      elementType: 'image',
      x: pct.x,
      y: pct.y,
      width: pixelWidthToPct(w, canvasWidth),
      height: pixelHeightToPct(h, canvasHeight),
      zIndex: node.zIndex ?? 1,
      label: null,
      style: { format: data.format ?? 'svg' },
      uploadId: data.uploadId ?? null,
    };
  }

  const data = node.data as ElementNodeData;
  return {
    id: node.id,
    elementType: data.shapeType,
    x: pct.x,
    y: pct.y,
    width: pixelWidthToPct(w, canvasWidth),
    height: pixelHeightToPct(h, canvasHeight),
    zIndex: node.zIndex ?? 1,
    label: data.label ?? null,
    style: data.style ?? {},
    uploadId: null,
  };
}

export function edgeToDbConnector(edge: Edge): DbConnectorPayload {
  return {
    id: edge.id,
    sourceId: edge.source,
    targetId: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
    label: typeof edge.label === 'string' ? edge.label : null,
    style: (edge.data as { style?: Record<string, unknown> })?.style ?? {},
  };
}

import type { Node, Edge } from '@xyflow/react';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import {
  percentToPixels,
  pctWidthToPixels,
  pctHeightToPixels,
} from './percent-convert';

export interface ElementNodeData {
  label: string | null;
  style: Record<string, unknown>;
  shapeType: string;
  [key: string]: unknown;
}

export interface ImageNodeData {
  uploadId: string | null;
  format: string;
  displayId: string;
  [key: string]: unknown;
}

export function dbElementToNode(
  el: DisplayElement,
  canvasWidth: number,
  canvasHeight: number,
  displayId: string,
): Node {
  const position = percentToPixels(el.x, el.y, canvasWidth, canvasHeight);
  const w = pctWidthToPixels(el.width, canvasWidth);
  const h = pctHeightToPixels(el.height, canvasHeight);

  if (el.elementType === 'image') {
    const style = (el.style as Record<string, unknown>) ?? {};
    return {
      id: el.id,
      type: 'image',
      position,
      data: {
        uploadId: el.uploadId ?? null,
        format: (style.format as string) ?? 'svg',
        displayId,
      } satisfies ImageNodeData,
      zIndex: el.zIndex,
      style: { width: w, height: h },
    };
  }

  return {
    id: el.id,
    type: 'shape',
    position,
    data: {
      label: el.label ?? null,
      style: (el.style as Record<string, unknown>) ?? {},
      shapeType: el.elementType,
    } satisfies ElementNodeData,
    zIndex: el.zIndex,
    style: { width: w, height: h },
  };
}

export function dbConnectorToEdge(conn: DisplayConnector): Edge {
  return {
    id: conn.id,
    source: conn.sourceId,
    target: conn.targetId,
    sourceHandle: conn.sourceHandle ?? undefined,
    targetHandle: conn.targetHandle ?? undefined,
    label: conn.label ?? undefined,
    data: { style: (conn.style as Record<string, unknown>) ?? {} },
  };
}

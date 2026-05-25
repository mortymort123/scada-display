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

export function dbElementToNode(
  el: DisplayElement,
  diagramWidth: number,
  diagramHeight: number,
): Node<ElementNodeData> {
  const position = percentToPixels(el.x, el.y, diagramWidth, diagramHeight);
  return {
    id: el.id,
    type: 'shape',
    position,
    data: {
      label: el.label ?? null,
      style: (el.style as Record<string, unknown>) ?? {},
      shapeType: el.elementType,
    },
    zIndex: el.zIndex,
    style: {
      width: pctWidthToPixels(el.width, diagramWidth),
      height: pctHeightToPixels(el.height, diagramHeight),
    },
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

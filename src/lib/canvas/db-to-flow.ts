import type { Node, Edge } from '@xyflow/react';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import type { UnitConfig } from '@/lib/units';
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

export interface TagNodeData {
  tagId: string;
  label: string;
  thresholds: Array<{ min: number; max: number | null; color: string }>;
  binding: {
    id: string;
    dataSourceId: string;
    queryMode: 'builder' | 'raw';
    queryText: string | null;
    queryBuilder: {
      table: string;
      valueColumn: string;
      timeColumn: string;
      filterColumn: string;
      filterValue: string;
    } | null;
    transform: { expression: string } | null;
    unitConfig: UnitConfig | null;
    enumMap: Record<string, string> | null;
    maxAgeMinutes?: number | null;
  } | null;
  liveValue?: unknown;
  liveTimestamp?: number;
  maxAgeMinutes?: number;
  quality?: 'good' | 'stale' | 'error';
  [key: string]: unknown;
}

export interface TagRow {
  id: string;
  label: string;
  x: number;
  y: number;
  thresholds: unknown;
  binding: TagNodeData['binding'];
}

export function dbTagToNode(
  tag: TagRow,
  canvasWidth: number,
  canvasHeight: number,
): Node {
  const position = percentToPixels(tag.x, tag.y, canvasWidth, canvasHeight);
  const maxAgeMinutes = tag.binding?.maxAgeMinutes === 0
    ? undefined
    : (tag.binding?.maxAgeMinutes ?? (tag.binding ? 30 : undefined));
  return {
    id: tag.id,
    type: 'tag',
    position,
    data: {
      tagId: tag.id,
      label: tag.label,
      thresholds: (tag.thresholds as TagNodeData['thresholds']) ?? [],
      binding: tag.binding,
      maxAgeMinutes,
    } satisfies TagNodeData,
    zIndex: 10,
    draggable: true,
    selectable: true,
  };
}

import { describe, it, expect } from 'vitest';
import { dbElementToNode, dbConnectorToEdge, dbTagToNode } from '@/lib/canvas/db-to-flow';
import type { TagRow, TagNodeData } from '@/lib/canvas/db-to-flow';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';
import type { Node, Edge } from '@xyflow/react';

const BASE_ELEMENT = {
  id: 'elem-1',
  displayId: 'disp-1',
  elementType: 'rect',
  x: 25,
  y: 50,
  width: 10,
  height: 20,
  zIndex: 2,
  label: 'Pump',
  style: { fill: '#fff', stroke: '#000' },
  uploadId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('dbElementToNode', () => {
  it('converts position from % to pixels', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600, 'disp-1');
    expect(node.position).toEqual({ x: 200, y: 300 });
  });

  it('converts size from % to pixels', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600, 'disp-1');
    expect(node.style).toMatchObject({ width: 80, height: 120 });
  });

  it('sets node type to "shape"', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600, 'disp-1');
    expect(node.type).toBe('shape');
  });

  it('copies label, style, shapeType into data', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600, 'disp-1');
    expect(node.data.label).toBe('Pump');
    expect(node.data.shapeType).toBe('rect');
    expect(node.data.style).toEqual({ fill: '#fff', stroke: '#000' });
  });

  it('sets zIndex from element', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600, 'disp-1');
    expect(node.zIndex).toBe(2);
  });
});

describe('dbConnectorToEdge', () => {
  const conn = {
    id: 'conn-1',
    displayId: 'disp-1',
    sourceId: 'elem-1',
    targetId: 'elem-2',
    sourceHandle: 'right',
    targetHandle: 'left',
    label: 'flow',
    style: { stroke: '#333' },
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('maps source/target ids', () => {
    const edge = dbConnectorToEdge(conn);
    expect(edge.source).toBe('elem-1');
    expect(edge.target).toBe('elem-2');
  });

  it('maps handle positions', () => {
    const edge = dbConnectorToEdge(conn);
    expect(edge.sourceHandle).toBe('right');
    expect(edge.targetHandle).toBe('left');
  });
});

describe('round-trip: nodeToDbElement → dbElementToNode', () => {
  it('round-trips position and size within floating-point tolerance', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600, 'disp-1');
    const payload = nodeToDbElement(node as Node, 800, 600);
    expect(payload.x).toBeCloseTo(25);
    expect(payload.y).toBeCloseTo(50);
    expect(payload.width).toBeCloseTo(10);
    expect(payload.height).toBeCloseTo(20);
  });
});

describe('edgeToDbConnector', () => {
  it('maps ids and handles', () => {
    const edge: Edge = {
      id: 'e1',
      source: 'n1',
      target: 'n2',
      sourceHandle: 'top',
      targetHandle: 'bottom',
      label: 'label',
      data: { style: { stroke: '#000' } },
    };
    const payload = edgeToDbConnector(edge);
    expect(payload.sourceId).toBe('n1');
    expect(payload.targetId).toBe('n2');
    expect(payload.sourceHandle).toBe('top');
    expect(payload.label).toBe('label');
  });
});

// ── Image element tests ──────────────────────────────────────────────────────

const CW = 1920;
const CH = 1080;
const DID = 'display-uuid-1';

const BASE_EL = {
  displayId: DID,
  x: 0, y: 0, width: 100, height: 100,
  zIndex: 1, label: null, uploadId: null,
  createdAt: new Date(), updatedAt: new Date(),
};

describe('dbElementToNode — image', () => {
  it('maps element_type:image to type:image with correct data', () => {
    const el = { ...BASE_EL, id: 'img-1', elementType: 'image', style: { format: 'svg' }, uploadId: 'upload-1' };
    const node = dbElementToNode(el as any, CW, CH, DID);
    expect(node.type).toBe('image');
    expect((node.data as any).uploadId).toBe('upload-1');
    expect((node.data as any).format).toBe('svg');
    expect((node.data as any).displayId).toBe(DID);
  });

  it('handles null uploadId gracefully', () => {
    const el = { ...BASE_EL, id: 'img-2', elementType: 'image', style: { format: 'png' }, uploadId: null };
    const node = dbElementToNode(el as any, CW, CH, DID);
    expect(node.type).toBe('image');
    expect((node.data as any).uploadId).toBeNull();
  });
});

describe('dbElementToNode — shape (regression)', () => {
  it('still maps rect to type:shape with correct data', () => {
    const el = { ...BASE_EL, id: 'rect-1', elementType: 'rect', style: { fill: '#eee' }, label: 'Tank', uploadId: null };
    const node = dbElementToNode(el as any, CW, CH, DID);
    expect(node.type).toBe('shape');
    expect((node.data as any).shapeType).toBe('rect');
    expect((node.data as any).label).toBe('Tank');
  });
});

describe('nodeToDbElement — image node', () => {
  it('maps ImageNode to db payload with uploadId and style.format', () => {
    const node = {
      id: 'img-1', type: 'image',
      position: { x: 0, y: 0 },
      data: { uploadId: 'upload-1', format: 'svg', displayId: DID },
      zIndex: 2,
      style: { width: 960, height: 540 },
    };
    const payload = nodeToDbElement(node as any, CW, CH);
    expect(payload.elementType).toBe('image');
    expect(payload.uploadId).toBe('upload-1');
    expect(payload.label).toBeNull();
    expect(payload.style).toEqual({ format: 'svg' });
    expect(payload.zIndex).toBe(2);
  });
});

describe('nodeToDbElement — shape node (regression)', () => {
  it('maps ShapeNode to db payload with null uploadId', () => {
    const node = {
      id: 'rect-1', type: 'shape',
      position: { x: 192, y: 108 },
      data: { shapeType: 'rect', label: 'Tank', style: { fill: '#eee' } },
      zIndex: 1,
      style: { width: 200, height: 100 },
    };
    const payload = nodeToDbElement(node as any, CW, CH);
    expect(payload.elementType).toBe('rect');
    expect(payload.uploadId).toBeNull();
    expect(payload.label).toBe('Tank');
  });
});

describe('dbTagToNode', () => {
  it('converts tag percentage position to canvas pixels', () => {
    const tag: TagRow = {
      id: 'tag-1', label: 'Temp', x: 50, y: 25,
      thresholds: [], binding: null,
    };
    const node = dbTagToNode(tag, 1920, 1080);
    expect(node.type).toBe('tag');
    expect(node.position).toEqual({ x: 960, y: 270 });
    expect((node.data as TagNodeData).label).toBe('Temp');
  });
});

const BASE_BINDING = {
  id: 'b1',
  dataSourceId: 'ds-1',
  queryMode: 'builder' as const,
  queryText: null,
  queryBuilder: { table: 't', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'f', filterValue: 'x' },
  transform: null,
  unitConfig: null,
  enumMap: null,
};

describe('dbTagToNode — maxAgeMinutes resolution', () => {
  it('resolves null maxAgeMinutes to 30 (default)', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [],
      binding: { ...BASE_BINDING, maxAgeMinutes: null } };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBe(30);
  });

  it('resolves absent maxAgeMinutes field to 30 (same as null)', () => {
    // BASE_BINDING has no maxAgeMinutes key — field is absent/undefined
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [],
      binding: { ...BASE_BINDING } };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBe(30);
  });

  it('resolves 0 maxAgeMinutes to undefined (disabled)', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [],
      binding: { ...BASE_BINDING, maxAgeMinutes: 0 } };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBeUndefined();
  });

  it('passes through explicit positive maxAgeMinutes', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [],
      binding: { ...BASE_BINDING, maxAgeMinutes: 5 } };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBe(5);
  });

  it('sets maxAgeMinutes to undefined when binding is null', () => {
    const tag: TagRow = { id: 't1', label: 'T', x: 0, y: 0, thresholds: [], binding: null };
    const node = dbTagToNode(tag, 1920, 1080);
    expect((node.data as TagNodeData).maxAgeMinutes).toBeUndefined();
  });
});

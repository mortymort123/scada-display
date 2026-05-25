import { describe, it, expect } from 'vitest';
import { dbElementToNode, dbConnectorToEdge, type ElementNodeData } from '@/lib/canvas/db-to-flow';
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
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('dbElementToNode', () => {
  it('converts position from % to pixels', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.position).toEqual({ x: 200, y: 300 });
  });

  it('converts size from % to pixels', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.style).toMatchObject({ width: 80, height: 120 });
  });

  it('sets node type to "shape"', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.type).toBe('shape');
  });

  it('copies label, style, shapeType into data', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.data.label).toBe('Pump');
    expect(node.data.shapeType).toBe('rect');
    expect(node.data.style).toEqual({ fill: '#fff', stroke: '#000' });
  });

  it('sets zIndex from element', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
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
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    const payload = nodeToDbElement(node as Node<ElementNodeData>, 800, 600);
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

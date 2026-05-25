'use client';
import { useEffect } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  ConnectionMode,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { BackgroundNode, type BackgroundNodeData } from './nodes/BackgroundNode';
import { ShapeNode } from './nodes/ShapeNode';
import { dbElementToNode, dbConnectorToEdge, type ElementNodeData } from '@/lib/canvas/db-to-flow';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';

const nodeTypes = { background: BackgroundNode, shape: ShapeNode };

const BACKGROUND_NODE_ID = '__background__';

interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  diagramWidth: number;
  diagramHeight: number;
  svgContent: string | null;
  baseLayerId: string | null;
  userRole: string;
  editMode: boolean;
  onToggleEdit: () => void;
}

function DiagramCanvasInner({
  displayId,
  displayName,
  diagramWidth,
  diagramHeight,
  svgContent,
  baseLayerId,
  userRole,
  editMode,
  onToggleEdit,
}: DiagramCanvasProps) {
  const isDesigner = userRole === 'designer' || userRole === 'admin';
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Load elements from API once per displayId
  useEffect(() => {
    const bgNode: Node<BackgroundNodeData> = {
      id: BACKGROUND_NODE_ID,
      type: 'background',
      position: { x: 0, y: 0 },
      data: { svgContent, layerId: baseLayerId, diagramWidth, diagramHeight },
      zIndex: 0,
      draggable: false,
      selectable: false,
      deletable: false,
    };
    fetch(`/api/displays/${displayId}/elements`)
      .then((r) => {
        if (!r.ok) throw new Error(`elements fetch failed: ${r.status}`);
        return r.json() as Promise<{ elements: DisplayElement[]; connectors: DisplayConnector[] }>;
      })
      .then(({ elements, connectors }) => {
        const shapeNodes = elements.map((el) =>
          dbElementToNode(el, diagramWidth, diagramHeight),
        );
        setNodes([bgNode, ...shapeNodes]);
        setEdges(connectors.map((c) => dbConnectorToEdge(c)));
      })
      .catch((err) => console.error('[DiagramCanvas] failed to load elements:', err));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // Intentional: reload only when display changes; svgContent/baseLayerId updated by the effect below
  }, [displayId]);

  // Sync background node data when SVG content or dimensions change after initial load
  useEffect(() => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === BACKGROUND_NODE_ID
          ? { ...n, data: { svgContent, layerId: baseLayerId, diagramWidth, diagramHeight } }
          : n,
      ),
    );
  }, [svgContent, baseLayerId, diagramWidth, diagramHeight, setNodes]);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{displayName}</span>
        <div className="ml-auto flex items-center gap-2">
          {isDesigner && (
            <button
              onClick={onToggleEdit}
              className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                editMode ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {editMode ? 'Editing' : 'Edit'}
            </button>
          )}
        </div>
      </div>

      {/* Canvas */}
      <div className="relative flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          fitView
          fitViewOptions={{ padding: 0.05 }}
          minZoom={0.05}
          maxZoom={20}
        >
          <Background />
        </ReactFlow>
      </div>
    </div>
  );
}

export function DiagramCanvas(props: DiagramCanvasProps) {
  return (
    <ReactFlowProvider>
      <DiagramCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

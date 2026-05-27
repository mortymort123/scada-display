'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  ConnectionMode,
  useNodesState,
  useEdgesState,
  addEdge,
  useReactFlow,
  type Node,
  type Edge,
  type Connection,
  type NodeMouseHandler,
  type EdgeMouseHandler,
  type OnNodeDrag,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { v4 as uuid } from 'uuid';
import { BackgroundNode, type BackgroundNodeData } from './nodes/BackgroundNode';
import { ShapeNode } from './nodes/ShapeNode';
import { ImageNode } from './nodes/ImageNode';
import { TagNode } from './nodes/TagNode';
import { EditorToolbar, type ActiveTool } from './EditorToolbar';
import { PropertyPanel } from './PropertyPanel';
import { DisplaySettingsPanel } from './DisplaySettingsPanel';
import { useCanvasSave } from './useCanvasSave';
import { dbElementToNode, dbConnectorToEdge, dbTagToNode, type ElementNodeData, type TagRow } from '@/lib/canvas/db-to-flow';
import { pixelsToPercent } from '@/lib/canvas/percent-convert';
import { SHAPE_TYPES, type ShapeType } from '@/lib/canvas/shape-paths';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import { useRouter } from 'next/navigation';

const nodeTypes = { background: BackgroundNode, shape: ShapeNode, image: ImageNode, tag: TagNode };
const BACKGROUND_NODE_ID = '__background__';

interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  displayDescription: string;
  canvasWidth: number;
  canvasHeight: number;
  userRole: string;
  editMode: boolean;
  onToggleEdit: () => void;
}

function DiagramCanvasInner({
  displayId,
  displayName,
  displayDescription,
  canvasWidth,
  canvasHeight,
  userRole,
  editMode,
  onToggleEdit,
}: DiagramCanvasProps) {
  const isDesigner = userRole === 'designer' || userRole === 'admin';
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [selectedNode, setSelectedNode] = useState<Node<ElementNodeData> | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'error'>('idle');

  const [localName, setLocalName] = useState(displayName);
  const [localDesc, setLocalDesc] = useState(displayDescription);
  const [localCanvasWidth, setLocalCanvasWidth] = useState(canvasWidth);
  const [localCanvasHeight, setLocalCanvasHeight] = useState(canvasHeight);

  const router = useRouter();

  const drawingRef = useRef<{
    isDrawing: boolean;
    startX: number;
    startY: number;
    shapeType: ShapeType;
    ghostId: string;
  } | null>(null);
  const globalMouseUpRef = useRef<((e: MouseEvent) => void) | null>(null);

  const { screenToFlowPosition } = useReactFlow();
  const { saveStatus, scheduleSave } = useCanvasSave(displayId, localCanvasWidth, localCanvasHeight);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    const bgNode: Node<BackgroundNodeData> = {
      id: BACKGROUND_NODE_ID,
      type: 'background',
      position: { x: 0, y: 0 },
      data: { canvasWidth: localCanvasWidth, canvasHeight: localCanvasHeight },
      zIndex: 0,
      draggable: false,
      selectable: false,
      deletable: false,
    };
    Promise.all([
      fetch(`/api/displays/${displayId}/elements`).then((r) => {
        if (!r.ok) throw new Error(`elements fetch failed: ${r.status}`);
        return r.json() as Promise<{ elements: DisplayElement[]; connectors: DisplayConnector[] }>;
      }),
      fetch(`/api/displays/${displayId}/tags`).then((r) => {
        if (!r.ok) return [] as TagRow[];
        return r.json() as Promise<TagRow[]>;
      }).catch(() => [] as TagRow[]),
    ])
      .then(([{ elements, connectors }, tagRows]) => {
        const elementNodes = elements.map((el) =>
          dbElementToNode(el, localCanvasWidth, localCanvasHeight, displayId),
        );
        const tagNodes = tagRows.map((tag) =>
          dbTagToNode(tag, localCanvasWidth, localCanvasHeight),
        );
        setNodes([bgNode, ...elementNodes, ...tagNodes]);
        setEdges(connectors.map((c) => dbConnectorToEdge(c)));
        hasLoadedRef.current = true;
      })
      .catch((err) => {
        console.error('[DiagramCanvas] failed to load elements:', err);
        setNodes([bgNode]);
        hasLoadedRef.current = true;
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayId]);

  useEffect(() => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === BACKGROUND_NODE_ID
          ? { ...n, data: { canvasWidth: localCanvasWidth, canvasHeight: localCanvasHeight } }
          : n,
      ),
    );
  }, [localCanvasWidth, localCanvasHeight, setNodes]);

  useEffect(() => {
    if (!editMode || !hasLoadedRef.current) return;
    scheduleSave(nodes, edges);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, editMode]);

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((es) => addEdge({ ...connection, id: uuid() }, es));
    },
    [setEdges],
  );

  const onNodeClick: NodeMouseHandler = useCallback(
    (_e, node) => {
      if (node.id === BACKGROUND_NODE_ID) return;
      if (activeTool === 'delete') {
        setNodes((ns) => ns.filter((n) => n.id !== node.id));
        setEdges((es) => es.filter((e) => e.source !== node.id && e.target !== node.id));
        setSelectedNode(null);
      } else {
        setSelectedNode(node as Node<ElementNodeData>);
        setSelectedEdge(null);
      }
    },
    [activeTool, setNodes, setEdges],
  );

  const onEdgeClick: EdgeMouseHandler = useCallback(
    (_e, edge) => {
      if (activeTool === 'delete') {
        setEdges((es) => es.filter((e) => e.id !== edge.id));
        setSelectedEdge(null);
      } else {
        setSelectedEdge(edge);
        setSelectedNode(null);
      }
    },
    [activeTool, setEdges],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key !== 'Backspace' && e.key !== 'Delete') return;
      if (selectedNode) {
        setNodes((ns) => ns.filter((n) => n.id !== selectedNode.id));
        setEdges((es) => es.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
        setSelectedNode(null);
      }
      if (selectedEdge) {
        setEdges((es) => es.filter((e) => e.id !== selectedEdge.id));
        setSelectedEdge(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNode, selectedEdge, setNodes, setEdges]);

  const onPaneMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!editMode || !SHAPE_TYPES.includes(activeTool as ShapeType)) return;
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const ghostId = uuid();
      drawingRef.current = { isDrawing: true, startX: pos.x, startY: pos.y, shapeType: activeTool as ShapeType, ghostId };
      const cleanup = () => {
        if (drawingRef.current?.ghostId === ghostId) {
          setNodes((ns) => ns.filter((n) => n.id !== ghostId));
          drawingRef.current = null;
        }
        window.removeEventListener('mouseup', cleanup);
        globalMouseUpRef.current = null;
      };
      globalMouseUpRef.current = cleanup;
      window.addEventListener('mouseup', cleanup, { once: true });
      setNodes((ns) => [...ns, {
        id: ghostId, type: 'shape',
        position: { x: pos.x, y: pos.y },
        data: { label: null, style: { fill: '#dbeafe', stroke: '#3B82F6', opacity: 0.7 }, shapeType: activeTool as ShapeType },
        zIndex: 99, style: { width: 0, height: 0 }, draggable: false, selectable: false,
      }]);
    },
    [editMode, activeTool, screenToFlowPosition, setNodes],
  );

  const onPaneMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!drawingRef.current?.isDrawing) return;
      const { startX, startY, ghostId } = drawingRef.current;
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const x = Math.min(startX, pos.x);
      const y = Math.min(startY, pos.y);
      const w = Math.abs(pos.x - startX);
      const h = Math.abs(pos.y - startY);
      setNodes((ns) => ns.map((n) =>
        n.id === ghostId ? { ...n, position: { x, y }, style: { ...n.style, width: w, height: h } } : n,
      ));
    },
    [screenToFlowPosition, setNodes],
  );

  const onPaneMouseUp = useCallback(
    (e: React.MouseEvent) => {
      if (!drawingRef.current?.isDrawing) return;
      const { startX, startY, shapeType, ghostId } = drawingRef.current;
      drawingRef.current = null;
      if (globalMouseUpRef.current) {
        window.removeEventListener('mouseup', globalMouseUpRef.current);
        globalMouseUpRef.current = null;
      }
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const x = Math.min(startX, pos.x);
      const y = Math.min(startY, pos.y);
      const w = Math.abs(pos.x - startX);
      const h = Math.abs(pos.y - startY);
      if (w < 10 || h < 10) { setNodes((ns) => ns.filter((n) => n.id !== ghostId)); return; }
      const finalId = uuid();
      const newNode: Node<ElementNodeData> = {
        id: finalId, type: 'shape',
        position: { x, y },
        data: { label: null, style: { fill: 'transparent', stroke: '#374151', strokeWidth: 1.5, opacity: 1, fontSize: 12 }, shapeType },
        zIndex: 1,
        style: { width: w, height: h },
      };
      setNodes((ns) => ns.filter((n) => n.id !== ghostId).concat(newNode));
      setSelectedNode(newNode);
      setActiveTool('select');
    },
    [screenToFlowPosition, setNodes],
  );

  const placeTag = useCallback(
    async (xPct: number, yPct: number) => {
      try {
        const res = await fetch(`/api/displays/${displayId}/tags`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ label: 'New Tag', x: xPct, y: yPct }),
        });
        if (!res.ok) return;
        const tag: TagRow & { binding: null } = await res.json();
        setNodes((nds) => [...nds, dbTagToNode(tag, localCanvasWidth, localCanvasHeight)]);
      } catch { /* silent */ }
    },
    [displayId, localCanvasWidth, localCanvasHeight, setNodes],
  );

  const onNodeDragStop: OnNodeDrag = useCallback(
    async (_: React.MouseEvent, node: Node) => {
      if (node.type !== 'tag') return;
      const { x, y } = pixelsToPercent(
        node.position.x,
        node.position.y,
        localCanvasWidth,
        localCanvasHeight,
      );
      try {
        await fetch(`/api/tags/${node.id}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ x, y }),
        });
      } catch { /* silent — position restores on reload */ }
    },
    [localCanvasWidth, localCanvasHeight],
  );

  const handlePaneClick = useCallback(
    (e: React.MouseEvent) => {
      setSelectedNode(null);
      setSelectedEdge(null);
      if (activeTool === 'tag' && editMode) {
        const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        const { x, y } = pixelsToPercent(pos.x, pos.y, localCanvasWidth, localCanvasHeight);
        void placeTag(x, y);
        setActiveTool('select');
      }
    },
    [activeTool, editMode, screenToFlowPosition, localCanvasWidth, localCanvasHeight, placeTag],
  );

  async function handleImagePicked(file: File) {
    setUploadStatus('uploading');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/displays/${displayId}/uploads`, { method: 'POST', body: form });
      if (!res.ok) { setUploadStatus('error'); return; }
      const { uploadId, format, width: nativeW, height: nativeH } = await res.json() as {
        uploadId: string; format: string; width: number | null; height: number | null;
      };

      const nW = nativeW ?? 800;
      const nH = nativeH ?? 600;
      const scale = Math.min(1, localCanvasWidth / nW, localCanvasHeight / nH);
      const scaledW = Math.round(nW * scale);
      const scaledH = Math.round(nH * scale);
      const x = (localCanvasWidth - scaledW) / 2;
      const y = (localCanvasHeight - scaledH) / 2;

      setNodes((ns) => [...ns, {
        id: uuid(), type: 'image',
        position: { x, y },
        data: { uploadId, format, displayId },
        zIndex: 1,
        style: { width: scaledW, height: scaledH },
      }]);
      setUploadStatus('idle');
    } catch {
      setUploadStatus('error');
    }
  }

  useEffect(() => {
    if (editMode) return;
    const socket = io({ path: '/api/realtime' });
    socket.emit('subscribe', { displayId });

    socket.on('batch_update', ({ updates }: { updates: Array<{ tagId: string; value: unknown; quality: string }> }) => {
      setNodes((nds) =>
        nds.map((n) => {
          if (n.type !== 'tag') return n;
          const u = updates.find((upd) => upd.tagId === n.id);
          if (!u) return n;
          return { ...n, data: { ...n.data, liveValue: u.value, quality: u.quality } };
        }),
      );
    });

    socket.on('tag_update', ({ tagId, value, quality }: { tagId: string; value: unknown; quality: string }) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === tagId && n.type === 'tag'
            ? { ...n, data: { ...n.data, liveValue: value, quality } }
            : n,
        ),
      );
    });

    return () => {
      socket.emit('unsubscribe', { displayId });
      socket.disconnect();
    };
  }, [displayId, editMode]);

  const canvasStyle: React.CSSProperties =
    editMode && SHAPE_TYPES.includes(activeTool as ShapeType)
      ? { cursor: 'crosshair' }
      : activeTool === 'delete'
      ? { cursor: 'not-allowed' }
      : {};

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{localName}</span>
        <div className="ml-auto flex items-center gap-2">
          {isDesigner && (
            <button
              onClick={() => setSettingsOpen((o) => !o)}
              className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                settingsOpen ? 'bg-gray-200 text-gray-900' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              ⚙ Settings
            </button>
          )}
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

      <div
        className="relative flex-1"
        style={canvasStyle}
        onMouseDown={onPaneMouseDown}
        onMouseMove={onPaneMouseMove}
        onMouseUp={onPaneMouseUp}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          onNodeDragStop={onNodeDragStop}
          onPaneClick={handlePaneClick}
          nodeTypes={nodeTypes}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={editMode && activeTool === 'select'}
          nodesConnectable={editMode && activeTool === 'connector'}
          elementsSelectable={editMode}
          panOnDrag={activeTool === 'select' || !editMode}
          fitView
          fitViewOptions={{ padding: 0.05 }}
          minZoom={0.05}
          maxZoom={20}
        >
          <Background />
        </ReactFlow>

        {editMode && isDesigner && (
          /* eslint-disable-next-line jsx-a11y/no-static-element-interactions */
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseMove={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
          >
            <EditorToolbar
              activeTool={activeTool}
              onToolChange={setActiveTool}
              saveStatus={saveStatus}
              uploadStatus={uploadStatus}
              onImagePicked={handleImagePicked}
            />
            {!settingsOpen && (
              <PropertyPanel selectedNode={selectedNode} selectedEdge={selectedEdge} />
            )}
          </div>
        )}

        {settingsOpen && isDesigner && (
          <DisplaySettingsPanel
            displayId={displayId}
            displayName={localName}
            description={localDesc}
            canvasWidth={localCanvasWidth}
            canvasHeight={localCanvasHeight}
            userRole={userRole}
            onClose={() => setSettingsOpen(false)}
            onSaved={({ name, description, canvasWidth, canvasHeight }) => {
              setLocalName(name);
              setLocalDesc(description);
              setLocalCanvasWidth(canvasWidth);
              setLocalCanvasHeight(canvasHeight);
              setSettingsOpen(false);
            }}
            onDeleted={() => router.push('/displays')}
          />
        )}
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

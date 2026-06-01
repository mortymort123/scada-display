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
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { v4 as uuid } from 'uuid';
import { BackgroundNode, type BackgroundNodeData } from './nodes/BackgroundNode';
import { ShapeNode } from './nodes/ShapeNode';
import { ImageNode } from './nodes/ImageNode';
import { TagNode } from './nodes/TagNode';
import { useDetailPanel } from './useDetailPanel';
import { ElementDetailPanel } from './detail-panel/ElementDetailPanel';
import { EditorToolbar, type ActiveTool } from './EditorToolbar';
import { PropertyPanel } from './PropertyPanel';
import { DisplaySettingsPanel } from './DisplaySettingsPanel';
import { useCanvasSave } from './useCanvasSave';
import { dbElementToNode, dbConnectorToEdge, dbTagToNode, type ElementNodeData, type TagRow, type TagNodeData } from '@/lib/canvas/db-to-flow';
import { pixelsToPercent } from '@/lib/canvas/percent-convert';
import { SHAPE_TYPES, type ShapeType } from '@/lib/canvas/shape-paths';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import { useRouter } from 'next/navigation';

const nodeTypes = { background: BackgroundNode, shape: ShapeNode, image: ImageNode, tag: TagNode };
const BACKGROUND_NODE_ID = '__background__';

function ConnectionStatus({ status }: { status: 'connected' | 'reconnecting' | 'disconnected' }) {
  if (status === 'connected')
    return <div className="h-2 w-2 rounded-full bg-blue-500" title="Connected" />;
  if (status === 'reconnecting')
    return <div className="h-2 w-2 animate-pulse rounded-full bg-yellow-600" title="Reconnecting…" />;
  return <div className="h-2 w-2 rounded-full bg-gray-400" title="Disconnected" />;
}

interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  displayDescription: string;
  canvasWidth: number;
  canvasHeight: number;
  refreshInterval: number;
  userRole: string;
  editMode: boolean;
  onEnterEdit: () => void;
  onSaveComplete: () => void;
}

function DiagramCanvasInner({
  displayId,
  displayName,
  displayDescription,
  canvasWidth,
  canvasHeight,
  refreshInterval,
  userRole,
  editMode,
  onEnterEdit,
  onSaveComplete,
}: DiagramCanvasProps) {
  const isDesigner = userRole === 'designer' || userRole === 'admin';
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'error'>('idle');
  const [socketStatus, setSocketStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');

  const [localName, setLocalName] = useState(displayName);
  const [localDesc, setLocalDesc] = useState(displayDescription);
  const [localCanvasWidth, setLocalCanvasWidth] = useState(canvasWidth);
  const [localCanvasHeight, setLocalCanvasHeight] = useState(canvasHeight);
  const [viewerInterval, setViewerInterval] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem(`refresh-interval:${displayId}`);
      return stored ? parseInt(stored, 10) : refreshInterval;
    }
    return refreshInterval;
  });

  const selectedNode = (nodes.find((n) => n.id === selectedNodeId) ?? null) as Node<ElementNodeData> | null;

  const router = useRouter();

  const socketRef = useRef<ReturnType<typeof io> | null>(null);

  const panel = useDetailPanel(socketRef);

  const activeTagNode = panel.activeTagId
    ? (nodes.find((n) => n.id === panel.activeTagId) ?? null)
    : null;
  const activeTagData = activeTagNode ? (activeTagNode.data as TagNodeData) : null;
  const viewerIntervalRef = useRef(viewerInterval);
  viewerIntervalRef.current = viewerInterval;
  const drawingRef = useRef<{
    isDrawing: boolean;
    startX: number;
    startY: number;
    shapeType: ShapeType;
    ghostId: string;
  } | null>(null);
  const globalMouseUpRef = useRef<((e: MouseEvent) => void) | null>(null);

  const { screenToFlowPosition } = useReactFlow();
  const { saveStatus, save } = useCanvasSave(displayId, localCanvasWidth, localCanvasHeight);
  const [isSaving, setIsSaving] = useState(false);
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

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((es) => addEdge({ ...connection, id: uuid() }, es));
    },
    [setEdges],
  );

  const placeTag = useCallback(
    (xPct: number, yPct: number) => {
      const x = Math.min(100, Math.max(0, xPct));
      const y = Math.min(100, Math.max(0, yPct));
      const newTag: TagRow = {
        id: uuid(),
        label: 'New Tag',
        x,
        y,
        thresholds: [],
        binding: null,
      };
      setNodes((nds) => [...nds, dbTagToNode(newTag, localCanvasWidth, localCanvasHeight)]);
    },
    [localCanvasWidth, localCanvasHeight, setNodes],
  );

  const onNodeClick: NodeMouseHandler = useCallback(
    (e, node) => {
      // Viewer mode: open detail panel on tag click
      if (!editMode && node.type === 'tag') {
        const d = node.data as TagNodeData;
        if (d.binding) panel.openPanel(node.id);
        return;
      }
      if (node.id === BACKGROUND_NODE_ID) {
        setSelectedNodeId(null);
        setSelectedEdge(null);
        if (activeTool === 'tag' && editMode) {
          const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
          const { x, y } = pixelsToPercent(pos.x, pos.y, localCanvasWidth, localCanvasHeight);
          placeTag(x, y);
          setActiveTool('select');
        }
        return;
      }
      if (activeTool === 'delete') {
        setNodes((ns) => ns.filter((n) => n.id !== node.id));
        setEdges((es) => es.filter((e) => e.source !== node.id && e.target !== node.id));
        setSelectedNodeId(null);
      } else if (activeTool !== 'tag') {
        setSelectedNodeId(node.id);
        setSelectedEdge(null);
      }
    },
    [activeTool, editMode, screenToFlowPosition, localCanvasWidth, localCanvasHeight, placeTag, setNodes, setEdges, panel],
  );

  const onEdgeClick: EdgeMouseHandler = useCallback(
    (_e, edge) => {
      if (activeTool === 'delete') {
        setEdges((es) => es.filter((e) => e.id !== edge.id));
        setSelectedEdge(null);
      } else {
        setSelectedEdge(edge);
        setSelectedNodeId(null);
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
        setSelectedNodeId(null);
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
      setSelectedNodeId(finalId);
      setActiveTool('select');
    },
    [screenToFlowPosition, setNodes],
  );

  const handlePaneClick = useCallback(
    () => {
      setSelectedNodeId(null);
      setSelectedEdge(null);
    },
    [],
  );

  async function handleSave() {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const elementsOk = await save(nodes, edges);
      if (!elementsOk) return;

      const tagNodes = nodes.filter((n) => n.type === 'tag');
      const tagsPayload = tagNodes.map((n) => {
        const d = n.data as TagNodeData;
        const pos = pixelsToPercent(n.position.x, n.position.y, localCanvasWidth, localCanvasHeight);
        return {
          id: n.id,
          label: d.label,
          x: pos.x,
          y: pos.y,
          thresholds: d.thresholds,
          binding: d.binding
            ? {
                dataSourceId: d.binding.dataSourceId,
                queryMode: d.binding.queryMode ?? 'builder',
                queryText: d.binding.queryText ?? null,
                queryBuilder: d.binding.queryBuilder,
                transform: d.binding.transform,
                unitConfig: d.binding.unitConfig ?? null,
                enumMap: d.binding.enumMap ?? null,
                maxAgeMinutes: d.binding.maxAgeMinutes ?? null,
              }
            : null,
        };
      });

      try {
        const res = await fetch(`/api/displays/${displayId}/tags`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tags: tagsPayload }),
        });
        if (res.ok) onSaveComplete();
      } catch { /* stay in edit mode on network error */ }
    } finally {
      setIsSaving(false);
    }
  }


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
    const socket = io({
      path: '/api/realtime',
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.3,
      reconnectionAttempts: Infinity,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketStatus('connected');
      socket.emit('subscribe', { displayId, refreshInterval: viewerIntervalRef.current });
    });

    socket.on('disconnect', () => setSocketStatus('disconnected'));
    socket.io.on('reconnect_attempt', () => setSocketStatus('reconnecting'));

    socket.on('batch_update', ({ updates }: { updates: Array<{ tagId: string; value: unknown; timestamp: number; quality: string }> }) => {
      setNodes((nds) =>
        nds.map((n) => {
          if (n.type !== 'tag') return n;
          const u = updates.find((upd) => upd.tagId === n.id);
          if (!u) return n;
          return { ...n, data: { ...n.data, liveValue: u.value, liveTimestamp: u.timestamp, quality: u.quality } };
        }),
      );
    });

    socket.on('tag_update', ({ tagId, value, timestamp, quality }: { tagId: string; value: unknown; timestamp: number; quality: string }) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === tagId && n.type === 'tag'
            ? { ...n, data: { ...n.data, liveValue: value, liveTimestamp: timestamp, quality } }
            : n,
        ),
      );
    });

    return () => {
      socket.emit('unsubscribe', { displayId });
      socket.io.off('reconnect_attempt');
      socket.disconnect();
      socketRef.current = null;
      setSocketStatus('disconnected');
    };
  }, [displayId, editMode]);

  const canvasStyle: React.CSSProperties =
    editMode && (SHAPE_TYPES.includes(activeTool as ShapeType) || activeTool === 'tag')
      ? { cursor: 'crosshair' }
      : activeTool === 'delete'
      ? { cursor: 'not-allowed' }
      : {};

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{localName}</span>
        <div className="ml-auto flex items-center gap-2">
          {!editMode && <ConnectionStatus status={socketStatus} />}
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
              onClick={editMode ? handleSave : onEnterEdit}
              disabled={isSaving}
              className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                editMode ? 'bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {editMode ? 'Save' : 'Edit'}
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
            onClick={(e) => e.stopPropagation()}
          >
            <EditorToolbar
              activeTool={activeTool}
              onToolChange={setActiveTool}
              saveStatus={saveStatus}
              uploadStatus={uploadStatus}
              onImagePicked={handleImagePicked}
            />
            {!settingsOpen && (
              <PropertyPanel selectedNode={selectedNode} selectedEdge={selectedEdge} userRole={userRole} />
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
            refreshInterval={refreshInterval}
            userRole={userRole}
            onClose={() => setSettingsOpen(false)}
            onSaved={({ name, description, canvasWidth, canvasHeight, refreshInterval: ri }) => {
              setLocalName(name);
              setLocalDesc(description);
              setLocalCanvasWidth(canvasWidth);
              setLocalCanvasHeight(canvasHeight);
              setViewerInterval(ri);
              setSettingsOpen(false);
            }}
            onDeleted={() => router.push('/displays')}
          />
        )}

        {!editMode && (
          <div className="absolute top-3 right-3 z-50 flex items-center gap-2 rounded-lg border bg-white px-3 py-1.5 shadow-sm text-xs text-gray-700">
            <span>Refresh:</span>
            <select
              className="rounded border px-1 py-0.5 text-xs"
              value={String(viewerInterval)}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                setViewerInterval(val);
                if (typeof window !== 'undefined') {
                  sessionStorage.setItem(`refresh-interval:${displayId}`, String(val));
                }
                socketRef.current?.emit('setRefreshInterval', { displayId, interval: val });
              }}>
              <option value="1">1s</option>
              <option value="5">5s</option>
              <option value="10">10s</option>
              <option value="30">30s</option>
              <option value="60">1m</option>
              <option value="300">5m</option>
              <option value="0">Off</option>
            </select>
            <button
              className="rounded border px-2 py-0.5 hover:bg-gray-50"
              title="Refresh now"
              onClick={() => socketRef.current?.emit('refreshNow', { displayId })}>
              ↺
            </button>
          </div>
        )}
      </div>
      <ElementDetailPanel panel={panel} activeTagData={activeTagData} />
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

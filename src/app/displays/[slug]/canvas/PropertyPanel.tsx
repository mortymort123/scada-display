'use client';
import { type Node, type Edge, useReactFlow } from '@xyflow/react';
import type { ElementNodeData } from '@/lib/canvas/db-to-flow';
import { TagConfigPanel } from './nodes/TagConfigPanel';

interface PropertyPanelProps {
  selectedNode: Node<ElementNodeData> | null;
  selectedEdge: Edge | null;
  userRole: string;
}

export function PropertyPanel({ selectedNode, selectedEdge, userRole }: PropertyPanelProps) {
  const { setNodes, setEdges } = useReactFlow();

  if (selectedNode?.type === 'tag') {
    return <TagConfigPanel node={selectedNode as unknown as Node} userRole={userRole} />;
  }

  if (!selectedNode && !selectedEdge) return null;

  function updateNodeStyle(key: string, value: unknown) {
    if (!selectedNode) return;
    setNodes((nodes) =>
      nodes.map((n) =>
        n.id === selectedNode.id
          ? { ...n, data: { ...n.data, style: { ...(n.data as ElementNodeData).style, [key]: value } } }
          : n,
      ),
    );
  }

  function updateNodeData(key: keyof ElementNodeData, value: unknown) {
    if (!selectedNode) return;
    setNodes((nodes) =>
      nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, data: { ...n.data, [key]: value } } : n,
      ),
    );
  }

  function updateNodeZIndex(zIndex: number) {
    if (!selectedNode) return;
    setNodes((nodes) =>
      nodes.map((n) => (n.id === selectedNode.id ? { ...n, zIndex } : n)),
    );
  }

  function bringToFront() {
    if (!selectedNode) return;
    setNodes((nodes) => {
      const max = Math.max(...nodes.map((n) => n.zIndex ?? 1));
      return nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, zIndex: max + 1 } : n,
      );
    });
  }

  function sendToBack() {
    if (!selectedNode) return;
    setNodes((nodes) => {
      const min = Math.min(...nodes.filter((n) => n.id !== '__background__').map((n) => n.zIndex ?? 1));
      return nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, zIndex: Math.max(1, min - 1) } : n,
      );
    });
  }

  function updateEdgeStyle(key: string, value: unknown) {
    if (!selectedEdge) return;
    setEdges((edges) =>
      edges.map((e) =>
        e.id === selectedEdge.id
          ? { ...e, data: { ...e.data, style: { ...((e.data as { style?: Record<string, unknown> })?.style ?? {}), [key]: value } } }
          : e,
      ),
    );
  }

  function updateEdgeLabel(label: string) {
    if (!selectedEdge) return;
    setEdges((edges) =>
      edges.map((e) => (e.id === selectedEdge.id ? { ...e, label } : e)),
    );
  }

  const nodeStyle = selectedNode ? ((selectedNode.data as ElementNodeData).style ?? {}) : {};
  const fillForColorInput = (() => {
    const f = nodeStyle.fill as string | undefined;
    return !f || f === 'transparent' ? '#ffffff' : f;
  })();
  const edgeStyle = selectedEdge ? (((selectedEdge.data as { style?: Record<string, unknown> })?.style) ?? {}) : {};

  return (
    <div className="absolute right-3 top-3 z-50 w-56 rounded-lg border bg-white shadow-lg p-3 text-xs space-y-3">
      <h3 className="font-semibold text-gray-700 text-sm">
        {selectedNode?.type === 'image' ? 'Image' : selectedNode ? 'Shape' : 'Connector'}
      </h3>

      {selectedNode && (
        <>
          {selectedNode.type !== 'image' && (
            <>
              <Field label="Label">
                <input
                  type="text"
                  value={(selectedNode.data as ElementNodeData).label ?? ''}
                  onChange={(e) => updateNodeData('label', e.target.value)}
                  className="w-full rounded border border-gray-200 px-2 py-1 text-xs"
                />
              </Field>

              <Field label="Fill">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={fillForColorInput}
                    onChange={(e) => updateNodeStyle('fill', e.target.value)}
                    className="w-7 h-7 cursor-pointer rounded border border-gray-200"
                  />
                  <button
                    onClick={() => updateNodeStyle('fill', 'transparent')}
                    className="text-gray-500 hover:text-gray-700 text-xs"
                  >
                    None
                  </button>
                </div>
              </Field>

              <Field label="Stroke">
                <input
                  type="color"
                  value={(nodeStyle.stroke as string) ?? '#374151'}
                  onChange={(e) => updateNodeStyle('stroke', e.target.value)}
                  className="w-7 h-7 cursor-pointer rounded border border-gray-200"
                />
              </Field>

              <Field label="Stroke width">
                <input
                  type="number"
                  min={0.5} max={10} step={0.5}
                  value={(nodeStyle.strokeWidth as number) ?? 1.5}
                  onChange={(e) => updateNodeStyle('strokeWidth', Number(e.target.value))}
                  className="w-16 rounded border border-gray-200 px-2 py-1 text-xs"
                />
              </Field>

              <Field label="Opacity">
                <input
                  type="range"
                  min={0} max={1} step={0.05}
                  value={(nodeStyle.opacity as number) ?? 1}
                  onChange={(e) => updateNodeStyle('opacity', Number(e.target.value))}
                  className="w-full"
                />
              </Field>

              <Field label="Font size">
                <input
                  type="number"
                  min={8} max={72} step={1}
                  value={(nodeStyle.fontSize as number) ?? 12}
                  onChange={(e) => updateNodeStyle('fontSize', Number(e.target.value))}
                  className="w-16 rounded border border-gray-200 px-2 py-1 text-xs"
                />
              </Field>
            </>
          )}

          <Field label="Z-index">
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                value={selectedNode.zIndex ?? 1}
                onChange={(e) => updateNodeZIndex(Number(e.target.value))}
                className="w-14 rounded border border-gray-200 px-2 py-1 text-xs"
              />
              <button onClick={bringToFront} className="rounded border border-gray-200 px-1.5 py-1 hover:bg-gray-50" title="Bring to Front">▲</button>
              <button onClick={sendToBack} className="rounded border border-gray-200 px-1.5 py-1 hover:bg-gray-50" title="Send to Back">▼</button>
            </div>
          </Field>
        </>
      )}

      {selectedEdge && (
        <>
          <Field label="Label">
            <input
              type="text"
              value={typeof selectedEdge.label === 'string' ? selectedEdge.label : ''}
              onChange={(e) => updateEdgeLabel(e.target.value)}
              className="w-full rounded border border-gray-200 px-2 py-1 text-xs"
            />
          </Field>

          <Field label="Stroke">
            <input
              type="color"
              value={(edgeStyle.stroke as string) ?? '#374151'}
              onChange={(e) => updateEdgeStyle('stroke', e.target.value)}
              className="w-7 h-7 cursor-pointer rounded border border-gray-200"
            />
          </Field>

          <Field label="Stroke width">
            <input
              type="number"
              min={0.5} max={10} step={0.5}
              value={(edgeStyle.strokeWidth as number) ?? 1.5}
              onChange={(e) => updateEdgeStyle('strokeWidth', Number(e.target.value))}
              className="w-16 rounded border border-gray-200 px-2 py-1 text-xs"
            />
          </Field>

          <Field label="Dashed">
            <input
              type="checkbox"
              checked={(edgeStyle.dashed as boolean) ?? false}
              onChange={(e) => updateEdgeStyle('dashed', e.target.checked)}
              className="rounded"
            />
          </Field>
        </>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <label className="text-gray-500">{label}</label>
      {children}
    </div>
  );
}

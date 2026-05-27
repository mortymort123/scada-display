'use client';
import { useState, useEffect } from 'react';
import { type Node, type Edge, useReactFlow } from '@xyflow/react';
import type { ElementNodeData, TagNodeData } from '@/lib/canvas/db-to-flow';

interface PropertyPanelProps {
  selectedNode: Node<ElementNodeData> | null;
  selectedEdge: Edge | null;
}

function ThresholdRow({
  threshold,
  onChange,
  onRemove,
}: {
  threshold: { min: number; max: number | null; color: string };
  onChange: (t: typeof threshold) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex gap-1 items-center text-xs">
      <input type="number" placeholder="min" className="w-16 rounded border px-1 py-0.5"
        value={threshold.min}
        onChange={(e) => onChange({ ...threshold, min: Number(e.target.value) })} />
      <span>–</span>
      <input type="number" placeholder="max" className="w-16 rounded border px-1 py-0.5"
        value={threshold.max ?? ''}
        onChange={(e) => onChange({ ...threshold, max: e.target.value === '' ? null : Number(e.target.value) })} />
      <input type="color" className="h-6 w-8 cursor-pointer rounded border p-0"
        value={threshold.color}
        onChange={(e) => onChange({ ...threshold, color: e.target.value })} />
      <button onClick={onRemove} className="text-red-500 hover:text-red-700">✕</button>
    </div>
  );
}

function TagConfigPanel({ node }: { node: { id: string; data: TagNodeData } }) {
  const data = node.data;
  const [label, setLabel] = useState(data.label);
  const [unit, setUnit] = useState(data.unit ?? '');
  const [decimals, setDecimals] = useState(data.decimalPlaces);
  const [thresholds, setThresholds] = useState(data.thresholds ?? []);
  const [dataSources, setDataSources] = useState<Array<{ id: string; name: string }>>([]);
  const [binding, setBinding] = useState(data.binding);
  const [qb, setQb] = useState(data.binding?.queryBuilder ?? {
    table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '',
  });
  const [pollInterval, setPollInterval] = useState(data.binding?.pollInterval ?? 5);
  const [transform, setTransform] = useState(data.binding?.transform?.expression ?? '');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testLoading, setTestLoading] = useState(false);

  useEffect(() => {
    fetch('/api/admin/data-sources')
      .then((r) => r.ok ? r.json() : [])
      .then(setDataSources)
      .catch(() => {});
  }, []);

  async function saveField(fields: Record<string, unknown>) {
    await fetch(`/api/tags/${node.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(fields),
    });
  }

  async function applyBinding() {
    const body = {
      dataSourceId: binding?.dataSourceId,
      queryBuilder: qb,
      pollInterval,
      transform: transform ? { expression: transform } : null,
    };
    await fetch(`/api/tags/${node.id}/binding`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function runTest() {
    setTestLoading(true);
    setTestResult(null);
    try {
      const res = await fetch(`/api/tags/${node.id}/test`, { method: 'POST' });
      const json = await res.json();
      setTestResult(json.error ? `Error: ${json.error}` : `Value: ${json.value}`);
    } catch {
      setTestResult('Network error');
    } finally {
      setTestLoading(false);
    }
  }

  async function deleteTag() {
    await fetch(`/api/tags/${node.id}`, { method: 'DELETE' });
    window.location.reload();
  }

  const noDataSources = dataSources.length === 0;

  return (
    <div className="absolute right-3 top-14 z-50 w-72 rounded-lg border bg-white p-3 shadow-lg text-xs space-y-3 overflow-y-auto max-h-[80vh]">
      <div className="font-semibold text-gray-700">Tag Config</div>

      <label className="block">
        <span className="text-gray-500">Label</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => saveField({ label })} />
      </label>

      <label className="block">
        <span className="text-gray-500">Unit</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          onBlur={() => saveField({ unit: unit || null })} />
      </label>

      <label className="block">
        <span className="text-gray-500">Decimal places</span>
        <input type="number" min={0} max={4} className="mt-0.5 w-20 rounded border px-2 py-1"
          value={decimals}
          onChange={(e) => setDecimals(Number(e.target.value))}
          onBlur={() => saveField({ decimalPlaces: decimals })} />
      </label>

      <div>
        <div className="text-gray-500 mb-1">Thresholds</div>
        <div className="space-y-1">
          {thresholds.map((t, i) => (
            <ThresholdRow key={i} threshold={t}
              onChange={(v) => {
                const next = thresholds.map((x, j) => j === i ? v : x);
                setThresholds(next);
                saveField({ thresholds: next });
              }}
              onRemove={() => {
                const next = thresholds.filter((_, j) => j !== i);
                setThresholds(next);
                saveField({ thresholds: next });
              }} />
          ))}
        </div>
        <button onClick={() => setThresholds([...thresholds, { min: 0, max: null, color: '#22c55e' }])}
          className="mt-1 text-blue-600 hover:underline">+ Add threshold</button>
      </div>

      <div className="border-t pt-2">
        <div className="font-semibold text-gray-700 mb-1">Data Binding</div>
        {noDataSources ? (
          <p className="text-gray-400 italic">No data sources configured — ask an admin to add one.</p>
        ) : (
          <div className="space-y-1">
            <label className="block">
              <span className="text-gray-500">Data source</span>
              <select className="mt-0.5 w-full rounded border px-2 py-1"
                value={binding?.dataSourceId ?? ''}
                onChange={(e) => setBinding((b) => ({ ...(b ?? { queryBuilder: qb, pollInterval, transform: null }), dataSourceId: e.target.value, id: b?.id ?? '' }))}>
                <option value="">— select —</option>
                {dataSources.map((ds) => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
              </select>
            </label>
            {(['table', 'valueColumn', 'timeColumn', 'filterColumn', 'filterValue'] as const).map((field) => (
              <label key={field} className="block">
                <span className="text-gray-500">{field}</span>
                <input className="mt-0.5 w-full rounded border px-2 py-1"
                  value={(qb as Record<string, string>)[field] ?? ''}
                  onChange={(e) => setQb((q) => ({ ...q, [field]: e.target.value }))} />
              </label>
            ))}
            <label className="block">
              <span className="text-gray-500">Poll interval (s)</span>
              <input type="number" min={1} className="mt-0.5 w-20 rounded border px-2 py-1"
                value={pollInterval}
                onChange={(e) => setPollInterval(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className="text-gray-500">Transform (optional)</span>
              <input className="mt-0.5 w-full rounded border px-2 py-1" placeholder="value * 0.01"
                value={transform}
                onChange={(e) => setTransform(e.target.value)} />
            </label>
            <div className="flex gap-1 pt-1">
              <button onClick={applyBinding}
                className="rounded bg-blue-600 px-2 py-1 text-white hover:bg-blue-700">Apply binding</button>
              <button onClick={runTest} disabled={testLoading}
                className="rounded bg-gray-100 px-2 py-1 text-gray-700 hover:bg-gray-200 disabled:opacity-50">
                {testLoading ? '…' : 'Test'}
              </button>
            </div>
            {testResult && <p className="text-gray-700 break-all">{testResult}</p>}
          </div>
        )}
      </div>

      <button onClick={deleteTag}
        className="w-full rounded border border-red-300 py-1 text-red-600 hover:bg-red-50">
        Delete tag
      </button>
    </div>
  );
}

export function PropertyPanel({ selectedNode, selectedEdge }: PropertyPanelProps) {
  const { setNodes, setEdges } = useReactFlow();

  if (selectedNode?.type === 'tag') {
    return <TagConfigPanel node={selectedNode as unknown as { id: string; data: TagNodeData }} />;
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

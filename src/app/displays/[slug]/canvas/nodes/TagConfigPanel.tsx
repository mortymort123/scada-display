'use client';
import { useState, useEffect } from 'react';
import { type Node, useReactFlow } from '@xyflow/react';
import { evaluate } from 'mathjs';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import { UNIT_REGISTRY, type UnitCategory, type UnitConfig, formatValue } from '@/lib/units';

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

function EnumMapRow({
  entryKey,
  value,
  onChange,
  onRemove,
}: {
  entryKey: string;
  value: string;
  onChange: (key: string, val: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex gap-1 items-center text-xs">
      <input type="text" placeholder="0" className="w-12 rounded border px-1 py-0.5"
        value={entryKey}
        onChange={(e) => onChange(e.target.value, value)} />
      <span>=</span>
      <input type="text" placeholder="Running" className="flex-1 rounded border px-1 py-0.5"
        value={value}
        onChange={(e) => onChange(entryKey, e.target.value)} />
      <button onClick={onRemove} className="text-red-500 hover:text-red-700">✕</button>
    </div>
  );
}

export function TagConfigPanel({ node, userRole }: { node: Node; userRole: string }) {
  const data = node.data as TagNodeData;
  const { setNodes } = useReactFlow();
  const [dataSources, setDataSources] = useState<Array<{ id: string; name: string }>>([]);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testLoading, setTestLoading] = useState(false);
  const [showEnumMap, setShowEnumMap] = useState(!!data.binding?.enumMap);
  const [schemaInfo, setSchemaInfo] = useState<{ tables: Record<string, Array<{ name: string; type: string }>> } | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [transformPreview, setTransformPreview] = useState<string | null>(null);
  const [enumEntries, setEnumEntries] = useState<Array<[string, string]>>(
    () => data.binding?.enumMap ? Object.entries(data.binding.enumMap) : []
  );
  const [transformedSample, setTransformedSample] = useState<number>(
    typeof data.liveValue === 'number' ? data.liveValue : 1000
  );
  const [queryMode, setQueryModeState] = useState<'builder' | 'raw'>(
    (data.binding?.queryMode ?? 'builder') as 'builder' | 'raw'
  );

  useEffect(() => {
    setQueryModeState((data.binding?.queryMode ?? 'builder') as 'builder' | 'raw');
  }, [node.id]);

  useEffect(() => {
    setEnumEntries(data.binding?.enumMap ? Object.entries(data.binding.enumMap) : []);
  }, [node.id]);

  useEffect(() => {
    fetch('/api/admin/data-sources')
      .then((r) => r.ok ? r.json() : [])
      .then(setDataSources)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const dsId = data.binding?.dataSourceId;
    if (!dsId) { setSchemaInfo(null); setSchemaLoading(false); return; }
    const controller = new AbortController();
    setSchemaLoading(true);
    fetch(`/api/data-sources/${dsId}/schema`, { signal: controller.signal })
      .then((r) => r.ok ? r.json() : null)
      .then((s) => { setSchemaInfo(s); })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name !== 'AbortError') setSchemaInfo(null);
      })
      .finally(() => setSchemaLoading(false));
    return () => controller.abort();
  }, [data.binding?.dataSourceId]);

  const expression = data.binding?.transform?.expression ?? '';
  const sampleValue = typeof data.liveValue === 'number' ? data.liveValue : 1000;

  useEffect(() => {
    setEnumEntries(data.binding?.enumMap ? Object.entries(data.binding.enumMap) : []);
  }, [data.binding?.enumMap]);

  useEffect(() => {
    if (!expression) {
      setTransformPreview(null);
      setTransformedSample(sampleValue);
      return;
    }
    const id = setTimeout(() => {
      try {
        const result = evaluate(expression, { value: sampleValue });
        if (typeof result === 'number' && isFinite(result)) {
          setTransformPreview(`raw ${sampleValue} → ${result}`);
          setTransformedSample(result);
        } else {
          setTransformPreview('invalid expression');
          setTransformedSample(sampleValue);
        }
      } catch {
        setTransformPreview('invalid expression');
        setTransformedSample(sampleValue);
      }
    }, 200);
    return () => clearTimeout(id);
  }, [expression, sampleValue]);

  function updateTagData(fields: Partial<TagNodeData>) {
    setNodes((nds) =>
      nds.map((n) => n.id === node.id ? { ...n, data: { ...n.data, ...fields } } : n),
    );
  }

  function updateBinding(fields: Partial<NonNullable<TagNodeData['binding']>>) {
    const base: NonNullable<TagNodeData['binding']> = data.binding ?? {
      id: '',
      dataSourceId: '',
      queryMode: 'builder',
      queryText: null,
      queryBuilder: { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' },
      transform: null,
      unitConfig: null,
      enumMap: null,
    };
    updateTagData({ binding: { ...base, ...fields } });
  }

  function updateQb(field: keyof NonNullable<NonNullable<TagNodeData['binding']>['queryBuilder']>, value: string) {
    const qb = data.binding?.queryBuilder ?? { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' };
    updateBinding({ queryBuilder: { ...qb, [field]: value } });
  }

  // Unit config
  const unitCategory = data.binding?.unitConfig?.category ?? '';
  const unitDetail = data.binding?.unitConfig?.detail ?? '';
  const unitDecimals = data.binding?.unitConfig?.decimals ?? 1;
  const categories = Object.keys(UNIT_REGISTRY) as UnitCategory[];
  const details = unitCategory in UNIT_REGISTRY
    ? Object.keys(UNIT_REGISTRY[unitCategory as UnitCategory])
    : [];
  const detailNames = unitCategory in UNIT_REGISTRY
    ? Object.fromEntries(
        Object.entries(UNIT_REGISTRY[unitCategory as UnitCategory]).map(
          ([k, v]) => [k, (v as { name: string }).name],
        ),
      )
    : {};
  const isBoolUnit = unitDetail === 'bool';

  function setUnitCategory(cat: string) {
    updateBinding({ unitConfig: cat ? { category: cat, detail: '', decimals: 1 } : null });
  }

  function setUnitDetail(detail: string) {
    if (!detail) {
      updateBinding({ unitConfig: { category: unitCategory, detail: '', decimals: 1 } });
      return;
    }
    updateBinding({
      unitConfig: { ...(data.binding?.unitConfig ?? { category: unitCategory, decimals: 1 }), detail } as UnitConfig,
    });
  }

  // Enum map
  const enumMap = data.binding?.enumMap ?? null;

  function handleEnumEntryChange(index: number, key: string, val: string) {
    const next = enumEntries.map((e, i) => (i === index ? [key, val] as [string, string] : e));
    setEnumEntries(next);
    updateBinding({ enumMap: Object.fromEntries(next) });
  }

  function addEnumEntry() {
    const next: Array<[string, string]> = [...enumEntries, ['', '']];
    setEnumEntries(next);
    // Don't persist an empty key to the binding yet
  }

  function removeEnumEntry(index: number) {
    const next = enumEntries.filter((_, i) => i !== index);
    setEnumEntries(next);
    updateBinding({ enumMap: next.length > 0 ? Object.fromEntries(next) : null });
    if (next.length === 0) setShowEnumMap(false);
  }

  async function runTest() {
    if (!data.binding?.dataSourceId) return;
    setTestLoading(true);
    setTestResult(null);
    try {
      const body = queryMode === 'raw'
        ? { queryMode: 'raw', dataSourceId: data.binding.dataSourceId, queryText: data.binding.queryText }
        : { queryMode: 'builder' as const, dataSourceId: data.binding.dataSourceId, queryBuilder: data.binding.queryBuilder, transform: data.binding.transform };
      const res = await fetch('/api/tags/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      setTestResult(json.error ? `Error: ${json.error}` : `Rows: ${json.rowCount} — Value: ${json.value}`);
    } catch {
      setTestResult('Network error');
    } finally {
      setTestLoading(false);
    }
  }

  function deleteTag() {
    setNodes((nds) => nds.filter((n) => n.id !== node.id));
  }

  const qb = data.binding?.queryBuilder ?? { table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '' };
  const noDataSources = dataSources.length === 0;

  const previewDisplay = unitDetail
    ? formatValue(transformedSample, data.binding?.unitConfig ?? null, null)
    : null;

  return (
    <div className="absolute right-3 top-14 z-50 w-72 rounded-lg border bg-white p-3 shadow-lg text-xs space-y-3 overflow-y-auto max-h-[80vh]">
      <div className="font-semibold text-gray-700">Tag Config</div>

      <label className="block">
        <span className="text-gray-500">Label</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={data.label}
          onChange={(e) => updateTagData({ label: e.target.value })} />
      </label>

      <div>
        <div className="text-gray-500 mb-1">Thresholds</div>
        <div className="space-y-1">
          {data.thresholds.map((t, i) => (
            <ThresholdRow key={i} threshold={t}
              onChange={(v) => updateTagData({ thresholds: data.thresholds.map((x, j) => j === i ? v : x) })}
              onRemove={() => updateTagData({ thresholds: data.thresholds.filter((_, j) => j !== i) })} />
          ))}
        </div>
        <button
          onClick={() => updateTagData({ thresholds: [...data.thresholds, { min: 0, max: null, color: '#22c55e' }] })}
          className="mt-1 text-blue-600 hover:underline">
          + Add threshold
        </button>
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
                value={data.binding?.dataSourceId ?? ''}
                onChange={(e) => {
                  const ds = e.target.value;
                  if (!ds) { updateTagData({ binding: null }); return; }
                  updateBinding({ dataSourceId: ds });
                }}>
                <option value="">— select —</option>
                {dataSources.map((ds) => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
              </select>
            </label>

            {userRole === 'admin' && (
              <div className="flex gap-1 mb-2">
                <button
                  onClick={() => { setQueryModeState('builder'); updateBinding({ queryMode: 'builder', queryText: null }); }}
                  className={`rounded px-2 py-0.5 text-xs border ${queryMode === 'builder' ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>
                  Builder
                </button>
                <button
                  onClick={() => { setQueryModeState('raw'); updateBinding({ queryMode: 'raw' }); }}
                  className={`rounded px-2 py-0.5 text-xs border ${queryMode === 'raw' ? 'bg-blue-600 text-white border-blue-700' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>
                  Raw SQL
                </button>
              </div>
            )}

            {queryMode === 'builder' && (
              <>
                {/* Table dropdown */}
                <label className="block">
                  <span className="text-gray-500">Table</span>
                  <select
                    className="mt-0.5 w-full rounded border px-2 py-1 disabled:opacity-50"
                    value={qb.table ?? ''}
                    disabled={schemaLoading || !schemaInfo}
                    onChange={(e) => updateQb('table', e.target.value)}>
                    <option value="">{schemaLoading ? 'Loading…' : '— select —'}</option>
                    {schemaInfo && Object.keys(schemaInfo.tables).map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </label>

                {/* Column dropdowns */}
                {(['valueColumn', 'timeColumn', 'filterColumn'] as const).map((field) => {
                  const label = { valueColumn: 'Value column', timeColumn: 'Time column', filterColumn: 'Filter column' }[field];
                  const cols: Array<{ name: string; type: string }> = (qb.table ? schemaInfo?.tables[qb.table] : undefined) ?? [];
                  return (
                    <label key={field} className="block">
                      <span className="text-gray-500">{label}</span>
                      <select
                        className="mt-0.5 w-full rounded border px-2 py-1 disabled:opacity-50"
                        value={qb[field] ?? ''}
                        disabled={!qb.table || cols.length === 0}
                        onChange={(e) => updateQb(field, e.target.value)}>
                        <option value="">— select —</option>
                        {cols.map((c) => (
                          <option key={c.name} value={c.name}>{c.name} ({c.type})</option>
                        ))}
                      </select>
                    </label>
                  );
                })}

                {/* Filter value — free-form text input */}
                <label className="block">
                  <span className="text-gray-500">Filter value</span>
                  <input className="mt-0.5 w-full rounded border px-2 py-1"
                    placeholder="e.g. TEMP-AHU-01"
                    value={qb.filterValue ?? ''}
                    onChange={(e) => updateQb('filterValue', e.target.value)} />
                </label>

                {/* Generated query preview */}
                {qb.table && qb.valueColumn && qb.filterColumn && qb.timeColumn ? (
                  <div className="rounded bg-gray-50 border p-2">
                    <pre className="text-[10px] text-gray-600 whitespace-pre-wrap font-mono">{
                      `SELECT ${qb.valueColumn} FROM ${qb.table}\nWHERE ${qb.filterColumn} = $1\nORDER BY ${qb.timeColumn} DESC LIMIT 1`
                    }</pre>
                  </div>
                ) : (
                  <p className="text-[10px] text-gray-400 italic">Select table and columns to preview query</p>
                )}

                <label className="block">
                  <span className="text-gray-500">Transform (optional)</span>
                  <input className="mt-0.5 w-full rounded border px-2 py-1" placeholder="value * 0.01"
                    value={data.binding?.transform?.expression ?? ''}
                    onChange={(e) => updateBinding({ transform: e.target.value ? { expression: e.target.value } : null })} />
                </label>
                {transformPreview && (
                  <p className="text-gray-500 text-[10px]">{transformPreview}</p>
                )}
              </>
            )}

            {queryMode === 'raw' && userRole === 'admin' && (
              <div className="space-y-1">
                <textarea
                  className="mt-0.5 w-full rounded border px-2 py-1 font-mono text-xs"
                  rows={5}
                  placeholder={`SELECT value FROM sensor_readings\nWHERE sensor_id = 'TEMP-AHU-01'\nORDER BY ts DESC LIMIT 1`}
                  value={data.binding?.queryText ?? ''}
                  onChange={(e) => updateBinding({ queryText: e.target.value })}
                />
                <p className="text-[10px] text-gray-400">Alias your value column as <code>value</code></p>
              </div>
            )}

            <div className="border-t pt-1 mt-1">
              <div className="text-gray-500 mb-1">Unit</div>
              <select className="w-full rounded border px-2 py-1"
                value={unitCategory}
                onChange={(e) => setUnitCategory(e.target.value)}>
                <option value="">— none —</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              {unitCategory && (
                <select className="mt-1 w-full rounded border px-2 py-1"
                  value={unitDetail}
                  onChange={(e) => setUnitDetail(e.target.value)}>
                  <option value="">— select —</option>
                  {details.map((d) => (
                    <option key={d} value={d}>{(detailNames as Record<string, string>)[d]}</option>
                  ))}
                </select>
              )}
              {unitDetail && !isBoolUnit && (
                <label className="block mt-1">
                  <span className="text-gray-500">Decimals</span>
                  <input type="number" min={0} max={6} className="mt-0.5 w-16 rounded border px-2 py-1"
                    value={unitDecimals}
                    onChange={(e) => updateBinding({
                      unitConfig: { ...(data.binding!.unitConfig!), decimals: Number(e.target.value) },
                    })} />
                </label>
              )}
              {previewDisplay && (
                <p className="text-gray-500 text-[10px] mt-0.5">Preview: "{previewDisplay}"</p>
              )}
            </div>

            <div className="border-t pt-1 mt-1">
              {!showEnumMap && !enumMap ? (
                <button
                  className="text-blue-600 hover:underline"
                  onClick={() => { setShowEnumMap(true); setEnumEntries([['', '']]); }}>
                  + Add enum map
                </button>
              ) : (
                <>
                  <div className="text-gray-500 mb-1">Enum map</div>
                  <div className="space-y-1">
                    {enumEntries.map(([k, v], i) => (
                      <EnumMapRow key={i} entryKey={k} value={v}
                        onChange={(key, val) => handleEnumEntryChange(i, key, val)}
                        onRemove={() => removeEnumEntry(i)} />
                    ))}
                  </div>
                  <button onClick={addEnumEntry} className="mt-1 text-blue-600 hover:underline">
                    + Add entry
                  </button>
                </>
              )}
            </div>

            {data.binding && (
              <div className="mt-2 flex flex-col gap-1">
                <label className="text-xs font-medium text-gray-500">Stale after (min)</label>
                <input
                  type="number"
                  min={0}
                  placeholder="default (30)"
                  className="w-28 rounded border px-1 py-0.5 text-xs"
                  value={data.binding.maxAgeMinutes ?? ''}
                  onChange={(e) =>
                    updateBinding({
                      maxAgeMinutes: e.target.value === '' ? null : Math.max(0, parseInt(e.target.value, 10)),
                    })
                  }
                />
                <span className="text-[10px] text-gray-400">blank = 30 min default, 0 = disabled</span>
              </div>
            )}

            <div className="pt-1">
              <button onClick={runTest}
                disabled={testLoading || !data.binding?.dataSourceId}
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

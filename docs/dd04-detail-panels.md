### Deep Dive 4: Clickable Element Detail Panels from a read-only dashboard into an actual operator tool. When an operator clicks a tag on the diagram, a detail panel slides out from the right side of the screen showing context-rich information about that element.

**Interaction model:**

```
Click tag on diagram → Panel slides in from right (400px wide)
  → Panel header: element label, type icon, live status indicator
  → Panel body: depends on element_type
  → Close button (×) or click outside to dismiss
  → Only one panel open at a time (clicking another tag replaces it)
  → Panel stays open and updates live while visible
```

The panel doesn't navigate away from the diagram — the operator keeps spatial context. This is critical for SCADA workflows: you're looking at the diagram, you click a sensor to check its trend, glance at it, and close. The diagram never leaves view.

**Panel types by element_type:**

#### Sensor Detail Panel

```
┌─────────────────────────────────────┐
│  × │ TEMP-AHU-01                    │
│     Supply air temperature          │
│     ● Live                          │
├─────────────────────────────────────┤
│                                     │
│  Current Value                      │
│  ┌───────────────────────────┐      │
│  │    24.3 °C         ▲ 0.5 │      │
│  │    ███████████████░░░░░░░ │      │  ← threshold bar
│  └───────────────────────────┘      │
│                                     │
│  Historical Trend                   │
│  [1h] [6h] [24h] [7d] [30d]       │  ← time window selector
│  ┌───────────────────────────┐      │
│  │   📈 Time-series chart    │      │  ← rendered with Recharts
│  │   (from PostgreSQL)       │      │
│  │                           │      │
│  └───────────────────────────┘      │
│                                     │
│  Statistics (over selected window)  │
│  Min: 21.1°C  Max: 26.8°C          │
│  Avg: 23.7°C  StdDev: 1.2°C        │
│                                     │
└─────────────────────────────────────┘
```

**How the history query works:**

The `detail_config` on the tag stores the mapping to your existing process data tables:

```json
{
  "history_table": "sensor_readings",
  "sensor_id_column": "sensor_id",
  "value_column": "value",
  "timestamp_column": "recorded_at",
  "sensor_id": "TEMP-AHU-01",
  "default_window": "24h"
}
```

The API endpoint `/api/tags/:id/history?window=24h` generates a query like:

```sql
SELECT recorded_at, value
FROM sensor_readings
WHERE sensor_id = 'TEMP-AHU-01'
  AND recorded_at >= NOW() - INTERVAL '24 hours'
ORDER BY recorded_at ASC
```

For large time windows (7d, 30d), the API applies **downsampling** to avoid sending thousands of points to the browser. The strategy depends on your data density:

- If you have a TimescaleDB extension: use `time_bucket('5 minutes', recorded_at)` with `AVG(value)` — this is the ideal path.
- Plain PostgreSQL: use a subquery with `ROW_NUMBER()` and sample every Nth row, or use `date_trunc('minute', recorded_at)` with `AVG`. Target ~500 data points per chart regardless of window size.

```sql
-- Downsampled query for 7-day window (~500 points)
SELECT
  date_trunc('minute', recorded_at) AS bucket,
  AVG(value) AS value,
  MIN(value) AS min_value,
  MAX(value) AS max_value
FROM sensor_readings
WHERE sensor_id = 'TEMP-AHU-01'
  AND recorded_at >= NOW() - INTERVAL '7 days'
GROUP BY bucket
ORDER BY bucket ASC
```

The statistics (min, max, avg, stddev) are computed in the same query using window functions or a separate aggregate query — cheap for PostgreSQL.

#### VFD / Equipment Detail Panel

```
┌─────────────────────────────────────┐
│  × │ VFD-AHU-01                     │
│     AHU supply fan drive            │
│     ● Running (no faults)           │
├─────────────────────────────────────┤
│                                     │
│  ▸ Operating Parameters             │  ← collapsible group
│  ┌───────────────────────────┐      │
│  │ Output frequency  48.5 Hz │      │  ← live from DB poll
│  │ Motor speed      1455 RPM │      │
│  │ Speed reference   50.0 Hz │      │
│  │ Run status       Running  │      │  ← enum-mapped from int
│  │ Run hours          12,847 │      │
│  └───────────────────────────┘      │
│                                     │
│  ▸ Electrical                       │
│  ┌───────────────────────────┐      │
│  │ Output current    12.3 A  │      │
│  │ Output voltage    380 V   │      │
│  │ Output power      4.2 kW  │      │
│  │ DC bus voltage    540 V   │      │
│  │ Motor torque       67 %   │      │
│  └───────────────────────────┘      │
│                                     │
│  ▾ Faults                           │  ← collapsed by default
│  ┌───────────────────────────┐      │
│  │ Active faults       None  │      │
│  │ Last fault      Overcurr. │      │
│  │ Last fault time  May 12   │      │
│  │ Fault count           3   │      │
│  └───────────────────────────┘      │
│                                     │
│  ▸ Trend                            │
│  ┌───────────────────────────┐      │
│  │ Select parameter to plot: │      │
│  │ [Output frequency ▾]     │      │
│  │   📈 Mini trend chart     │      │
│  └───────────────────────────┘      │
│                                     │
└─────────────────────────────────────┘
```

**How VFD parameters work:**

Each parameter row in `element_parameters` maps to one readable value. A typical VFD might have 15–30 parameters. They're grouped into collapsible sections:

- **Operating:** Output frequency, motor speed, reference, run status, run hours — the stuff operators check first.
- **Electrical:** Current, voltage, power, DC bus, torque — for troubleshooting.
- **Faults:** Active faults, fault history, fault count — collapsed by default since you don't want to alarm operators when things are fine.
- **Config:** Static parameters like accel/decel ramp times, motor nameplate data — rarely changes, but useful when commissioning.
- **Maintenance:** Run hours, fan run hours, capacitor age — for planned maintenance.

**Data flow for the VFD panel:**

When an operator clicks a VFD tag, the client sends `{ "type": "open_detail", "tagId": "..." }` over WebSocket. The server:

1. Loads all `element_parameters` for that tag from the database.
2. For each parameter's binding: starts DB polling (timer-based or LISTEN/NOTIFY depending on `poll_interval`).
3. Sends an initial `param_batch` with all current values.
4. Continues sending `param_update` messages as values change.
5. When the operator closes the panel (`close_detail`), stops polling for that element's parameters.

This lazy-poll approach is important because a display might have 20 VFD tags, each with 20 parameters — that's up to 400 active DB queries per cycle. You don't want all of them running simultaneously; only poll parameters for the VFD the operator is actually looking at.

**Enum mapping for status values:**

VFDs report status as integer codes over Modbus. The `enum_map` JSONB field translates these:

```json
{
  "0": "Stopped",
  "1": "Running",
  "2": "Fault",
  "3": "Alarm",
  "4": "Coast to stop",
  "5": "Quick stop"
}
```

The translation happens client-side. The server sends the raw integer; the React component looks up the display string and applies color coding (running = green, fault = red, stopped = gray).

**VFD trend within the panel:**

The operator can select any numeric parameter from a dropdown and see a mini trend chart — same mechanism as the sensor history chart, but using the `element_parameters` entry to build the query. This answers the question "has this drive been running hot all morning?" without switching to Grafana.

#### Frontend Implementation

```tsx
// The detail panel component
function ElementDetailPanel({ tag, onClose }) {
  const { liveValues, paramValues } = useWebSocket(tag.id);

  return (
    <motion.div
      initial={{ x: 400 }}
      animate={{ x: 0 }}
      exit={{ x: 400 }}
      className="fixed right-0 top-0 h-full w-[400px] bg-white dark:bg-gray-900
                 shadow-2xl border-l border-gray-200 dark:border-gray-700
                 overflow-y-auto z-50"
    >
      <PanelHeader tag={tag} currentValue={liveValues[tag.id]} onClose={onClose} />

      {tag.elementType === 'sensor' && (
        <SensorDetail tag={tag} currentValue={liveValues[tag.id]} />
      )}

      {tag.elementType === 'vfd' && (
        <VfdDetail tag={tag} paramValues={paramValues} />
      )}

      {tag.elementType === 'generic' && (
        <GenericDetail tag={tag} currentValue={liveValues[tag.id]} />
      )}

      {/* Motor, valve, pump use similar patterns */}
      {['motor', 'valve', 'pump'].includes(tag.elementType) && (
        <EquipmentDetail tag={tag} paramValues={paramValues} />
      )}
    </motion.div>
  );
}

// Sensor history chart with time window selector
function SensorDetail({ tag, currentValue }) {
  const [window, setWindow] = useState(tag.detailConfig?.default_window || '24h');
  const { data, stats, isLoading } = useSensorHistory(tag.id, window);

  return (
    <div className="p-4 space-y-4">
      <CurrentValueCard value={currentValue} unit={tag.unit} thresholds={tag.thresholds} />

      <div className="flex gap-1">
        {['1h', '6h', '24h', '7d', '30d'].map(w => (
          <button
            key={w}
            onClick={() => setWindow(w)}
            className={`px-3 py-1 rounded text-sm ${
              w === window ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800'
            }`}
          >
            {w}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Skeleton className="h-48" />
      ) : (
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={data}>
            <XAxis dataKey="timestamp" tickFormatter={formatTime} />
            <YAxis domain={['auto', 'auto']} />
            <Line type="monotone" dataKey="value" stroke="#3b82f6" dot={false} strokeWidth={1.5} />
            {/* Threshold reference lines */}
            {tag.thresholds.map((t, i) => (
              t.max && <ReferenceLine key={i} y={t.max} stroke={t.color} strokeDasharray="3 3" />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}

      {stats && (
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div>Min: {stats.min} {tag.unit}</div>
          <div>Max: {stats.max} {tag.unit}</div>
          <div>Avg: {stats.avg} {tag.unit}</div>
          <div>StdDev: {stats.stddev} {tag.unit}</div>
        </div>
      )}
    </div>
  );
}

// TimeRange discriminated union shared between SensorDetail, TimeRangeSelector, and HistoryChart
type TimeRange =
  | { type: 'window'; window: '1h' | '6h' | '24h' | '7d' | '30d' }
  | { type: 'custom'; from: Date; to: Date }

// HistoryChart: self-contained — takes tagId + timeRange, renders chart + stats + export button
function HistoryChart({ tag, timeRange, onRemove }: {
  tag: Tag;
  timeRange: TimeRange;
  onRemove?: () => void;  // present only on the comparison instance
}) {
  const { data, stats, isLoading } = useTagHistory(tag.id, timeRange);

  function exportCsv() {
    const rows = ['timestamp,value,min,max', ...data.map(d =>
      `${d.timestamp},${d.value},${d.min ?? ''},${d.max ?? ''}`
    )].join('\n');
    const label = tag.label.replace(/[^a-zA-Z0-9-]/g, '_');
    const { from, to } = resolvedRange(timeRange);
    const filename = `${label}_${fmtDate(from)}_${fmtDate(to)}.csv`;
    const blob = new Blob([rows], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: filename,
    });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-2 p-4">
      <div className="flex justify-between items-center text-sm font-medium">
        <span>{tag.label}</span>
        {onRemove && (
          <button onClick={onRemove} className="text-gray-400 hover:text-gray-600">×</button>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-48" />
      ) : (
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={data}>
            <XAxis dataKey="timestamp" tickFormatter={formatTime} />
            <YAxis domain={['auto', 'auto']} />
            <Line type="monotone" dataKey="value" stroke="#3b82f6" dot={false} strokeWidth={1.5} />
            {tag.thresholds.map((t, i) => (
              t.max && <ReferenceLine key={i} y={t.max} stroke={t.color} strokeDasharray="3 3" />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}

      {stats && (
        <div className="grid grid-cols-2 gap-1 text-sm">
          <span>Min: {stats.min} {tag.unit}</span>
          <span>Max: {stats.max} {tag.unit}</span>
          <span>Avg: {stats.avg} {tag.unit}</span>
          <span>StdDev: {stats.stddev} {tag.unit}</span>
        </div>
      )}

      <button onClick={exportCsv} className="text-xs text-blue-600 hover:underline">
        Export CSV
      </button>
    </div>
  );
}

// TimeRangeSelector: controlled — SensorDetail owns the timeRange state
function TimeRangeSelector({ value, onChange }: {
  value: TimeRange;
  onChange: (r: TimeRange) => void;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const presets: Array<TimeRange['window'] & string> = ['1h', '6h', '24h', '7d', '30d'];
  const isCustomActive = value.type === 'custom';

  function applyCustom() {
    // datetime-local gives local time; convert to UTC Date before storing
    onChange({ type: 'custom', from: new Date(from), to: new Date(to) });
    setCustomOpen(false);
  }

  const applyDisabled = !from || !to || new Date(from) >= new Date(to) || new Date(to) > new Date();

  return (
    <div className="px-4 pt-4 space-y-2">
      <div className="flex flex-wrap gap-1">
        {presets.map(w => (
          <button
            key={w}
            onClick={() => { onChange({ type: 'window', window: w }); setCustomOpen(false); }}
            className={`px-3 py-1 rounded text-sm ${
              value.type === 'window' && value.window === w
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 dark:bg-gray-800'
            }`}
          >
            {w}
          </button>
        ))}
        <button
          onClick={() => setCustomOpen(v => !v)}
          className={`px-3 py-1 rounded text-sm ${
            isCustomActive ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800'
          }`}
        >
          {isCustomActive
            ? `${fmtLabel(value.from)} – ${fmtLabel(value.to)}`
            : 'Custom'}
        </button>
      </div>

      {customOpen && (
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col gap-1">
            Start
            <input type="datetime-local" value={from} onChange={e => setFrom(e.target.value)}
              className="border rounded px-2 py-1 dark:bg-gray-800" />
          </label>
          <label className="flex flex-col gap-1">
            End
            <input type="datetime-local" value={to} onChange={e => setTo(e.target.value)}
              className="border rounded px-2 py-1 dark:bg-gray-800" />
          </label>
          <button onClick={applyCustom} disabled={applyDisabled}
            className="px-3 py-1 bg-blue-600 text-white rounded disabled:opacity-40">
            Apply
          </button>
        </div>
      )}
    </div>
  );
}

// Refactored SensorDetail: owns timeRange state, supports comparison mode
function SensorDetail({ tag, currentValue }) {
  const [timeRange, setTimeRange] = useState<TimeRange>({
    type: 'window',
    window: tag.detailConfig?.default_window ?? '24h',
  });
  const [comparisonTag, setComparisonTag] = useState<Tag | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <div className="space-y-4">
      <CurrentValueCard value={currentValue} unit={tag.unit} thresholds={tag.thresholds} />

      <TimeRangeSelector value={timeRange} onChange={setTimeRange} />

      <HistoryChart tag={tag} timeRange={timeRange} />

      {comparisonTag ? (
        <HistoryChart
          tag={comparisonTag}
          timeRange={timeRange}
          onRemove={() => setComparisonTag(null)}
        />
      ) : (
        <div className="px-4">
          {searchOpen ? (
            <TagSearchInput
              onSelect={t => { setComparisonTag(t); setSearchOpen(false); }}
              onCancel={() => setSearchOpen(false)}
            />
          ) : (
            <button onClick={() => setSearchOpen(true)}
              className="text-sm text-blue-600 hover:underline">
              + Compare with another sensor
            </button>
          )}
        </div>
      )}
    </div>
  );
}
```

**Y-axis scale sharing for comparison:** the two `HistoryChart` instances auto-scale independently unless both sensors share the same `tag.unit`, in which case their Y domains can be synchronized. Synchronization is opt-in and handled by lifting the resolved min/max from both fetches into `SensorDetail` and passing a fixed `domain` prop to each `HistoryChart`.

**How `useTagHistory` converts `TimeRange` to API params:**

```ts
function buildHistoryUrl(tagId: string, range: TimeRange): string {
  if (range.type === 'window') {
    return `/api/tags/${tagId}/history?window=${range.window}`;
  }
  return `/api/tags/${tagId}/history?from=${range.from.toISOString()}&to=${range.to.toISOString()}`;
}
```

**API endpoint extension** — `/api/tags/:id/history` now accepts either `?window=<preset>` or `?from=<ISO>&to=<ISO>`:

```
GET /api/tags/:id/history?window=24h              (existing behaviour)
GET /api/tags/:id/history?from=<ISO>&to=<ISO>     (new — custom range)
```

Validation rules: `from` must precede `to`; `to` must not be in the future. Return HTTP 400 with a descriptive message on violation. Downsampling still targets ~500 points; bucket size is computed as `floor((to_epoch - from_epoch) / 500)` seconds.

---

// VFD parameter table with collapsible groups
function VfdDetail({ tag, paramValues }) {
  const { parameters, isLoading } = useElementParameters(tag.id);
  const grouped = groupBy(parameters, 'param_group');

  const groupOrder = ['operating', 'electrical', 'faults', 'config', 'maintenance'];
  const defaultOpen = ['operating', 'electrical']; // Faults collapsed unless active

  return (
    <div className="p-4 space-y-2">
      {groupOrder.map(group => {
        if (!grouped[group]) return null;
        return (
          <Disclosure key={group} defaultOpen={defaultOpen.includes(group)}>
            <Disclosure.Button className="w-full flex justify-between items-center p-2
                                          bg-gray-50 dark:bg-gray-800 rounded text-sm font-medium">
              {capitalize(group)} parameters
              <ChevronIcon />
            </Disclosure.Button>
            <Disclosure.Panel className="border rounded mt-1">
              <table className="w-full text-sm">
                <tbody>
                  {grouped[group]
                    .sort((a, b) => a.display_order - b.display_order)
                    .map(param => (
                      <tr key={param.id} className="border-b last:border-0">
                        <td className="p-2 text-gray-600 dark:text-gray-400">{param.param_name}</td>
                        <td className="p-2 text-right font-mono">
                          <ParamValue
                            value={paramValues[param.param_key]}
                            format={param.format}
                            enumMap={param.enum_map}
                            unit={param.unit}
                          />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </Disclosure.Panel>
          </Disclosure>
        );
      })}
    </div>
  );
}
```

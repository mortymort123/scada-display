# Phase 7 — Clickable Detail Panels: Sensor History

## Scope

Clicking any tag that has a binding in viewer mode opens a 400px slide-in panel from the right showing historical trend data and statistics for that sensor.

**Delivers:**
- Detail panel slide-in on tag click (viewer mode only)
- Current value card with threshold bar and delta indicator
- Time window selector: 1h / 6h / 24h / 7d / 30d
- Downsampled history chart (Recharts LineChart) with threshold reference lines
- Statistics block: min, max, avg, stddev over selected window
- WebSocket-based request/response for history data

**Explicitly out of scope:**
- No schema migration — `detail_config`, `element_type`, `display_type` remain deferred to Phase 8
- No comparison mode — architecture supports it; UI deferred
- No auto-refreshing chart as new live values arrive — static snapshot, re-queries on window change
- No editor UI changes — all tags with bindings get panels automatically; nothing to configure
- VFD/equipment panels — Phase 8

---

## WebSocket Protocol

Uses the existing Socket.io connection in `server.ts`. Four new events added.

### Client → Server

| Event | Payload | When sent |
|---|---|---|
| `open_detail` | `{ tagId: string, window: TimeWindow }` | Panel opens OR user changes time window |
| `close_detail` | `{ tagId: string }` | Panel closes |

`open_detail` doubles as the window-change event — client always re-sends it with the new window. Server always responds with `detail_history`.

`close_detail` is a no-op in Phase 7 but included now because Phase 8 (VFD lazy parameter subscriptions) and Phase 7.5 (NOTIFY unsubscription per tag) will use it.

### Server → Client

| Event | Payload | When sent |
|---|---|---|
| `detail_history` | `{ tagId, data: HistoryPoint[], stats: HistoryStats }` | After successful history query |
| `detail_error` | `{ tagId, error: string }` | Query fails or tag not found |

```ts
type TimeWindow = '1h' | '6h' | '24h' | '7d' | '30d';

interface HistoryPoint {
  bucket: string;    // ISO timestamp
  value: number;     // AVG over bucket
  minValue: number;  // MIN over bucket
  maxValue: number;  // MAX over bucket
}

interface HistoryStats {
  min: number;
  max: number;
  avg: number;
  stddev: number;
}
```

---

## Server-Side History Query

### Flow on `open_detail { tagId, window }`

1. Validate `tagId` belongs to a display the socket has subscribed to (prevent cross-display data access)
2. Load the tag's binding from DB — need: `dataSourceId`, `queryBuilder` (table, valueColumn, timeColumn, filterColumn, filterValue)
3. Get the process DB connection via `DataSourceManager`
4. Run a combined CTE query: downsampled history + aggregate stats in one DB round-trip
5. Emit `detail_history` on success, `detail_error` on failure

### Downsampling Strategy

Target ≤500 points per chart. Fixed bucket sizes per window:

| Window | Bucket | Max points |
|---|---|---|
| 1h | 1 min (60s) | ~60 |
| 6h | 1 min (60s) | ~360 |
| 24h | 5 min (300s) | ~288 |
| 7d | 1 hour (3600s) | ~168 |
| 30d | 4 hours (14400s) | ~180 |

Plain Postgres only — no TimescaleDB required. Bucket computed with epoch arithmetic:

```sql
to_timestamp(
  floor(extract(epoch from <time_col>) / <bucket_seconds>) * <bucket_seconds>
) AS bucket
```

### Query Structure

```sql
WITH history AS (
  SELECT
    to_timestamp(
      floor(extract(epoch from <time_col>) / $1) * $1
    ) AS bucket,
    AVG(<value_col>) AS value,
    MIN(<value_col>) AS min_value,
    MAX(<value_col>) AS max_value
  FROM <table>
  WHERE <filter_col> = $2
    AND <time_col> >= NOW() - INTERVAL '<window>'
  GROUP BY bucket
  ORDER BY bucket ASC
),
stats AS (
  SELECT
    MIN(<value_col>) AS min,
    MAX(<value_col>) AS max,
    AVG(<value_col>) AS avg,
    STDDEV(<value_col>) AS stddev
  FROM <table>
  WHERE <filter_col> = $2
    AND <time_col> >= NOW() - INTERVAL '<window>'
)
SELECT
  (SELECT json_agg(history ORDER BY bucket) FROM history) AS data,
  (SELECT row_to_json(stats) FROM stats) AS stats
```

### Security

- Table/column names (`<table>`, `<value_col>`, `<time_col>`, `<filter_col>`) come from `queryBuilder` JSONB stored in our own DB — not from the WS event payload. Interpolated directly after identifier validation.
- `filterValue` (e.g. `'TEMP-AHU-01'`) is always a parameterized `$2`. No user-supplied values touch SQL structure.
- Query runs as `scada_reader` (SELECT-only role) via `DataSourceManager`.
- `statement_timeout = 5s` inherited from the connection.

---

## Component Architecture

### New Files

```
src/app/displays/[slug]/canvas/
├── useDetailPanel.ts
└── detail-panel/
    ├── ElementDetailPanel.tsx
    ├── CurrentValueCard.tsx
    ├── TimeRangeSelector.tsx
    └── HistoryChart.tsx
```

### `useDetailPanel(socketRef)`

Single owner of all panel state and socket communication. `HistoryChart` receives data as props — no socket awareness in any panel sub-component.

```ts
interface UseDetailPanelReturn {
  activeTagId: string | null;
  window: TimeWindow;
  historyData: HistoryPoint[] | null;
  stats: HistoryStats | null;
  isLoading: boolean;
  error: string | null;
  openPanel: (tagId: string) => void;   // emits open_detail; replaces any active panel
  closePanel: () => void;               // emits close_detail
  setWindow: (w: TimeWindow) => void;   // emits open_detail with new window
}
```

Listens for `detail_history` and `detail_error` events on the socket ref. When `openPanel` is called while another panel is open, emits `close_detail` for the old tag before emitting `open_detail` for the new one.

### `ElementDetailPanel`

Slide-in container. CSS transition only — no framer-motion.

```tsx
<div
  className={`fixed right-0 top-0 h-full w-[400px] bg-white dark:bg-gray-900
    shadow-2xl border-l border-gray-200 transition-transform duration-300 z-50
    overflow-y-auto ${activeTagId ? 'translate-x-0' : 'translate-x-full'}`}
>
```

Renders: `PanelHeader` (inline — label, live status dot, × button), `CurrentValueCard`, `TimeRangeSelector`, `HistoryChart`.

Closes on: × button click, Escape key, or `mousedown` outside the panel element.

### `CurrentValueCard`

Receives current `liveValue`, `liveTimestamp`, `thresholds`, and `unit` from the tag's node data. DiagramCanvas finds the active node via `nodes.find(n => n.id === activeTagId)?.data as TagNodeData` and passes it as a prop to `ElementDetailPanel`, which forwards the relevant fields to `CurrentValueCard`. Shows:
- Formatted current value + unit
- Threshold color bar (maps value range to threshold colors)
- Delta: difference from previous value (tracked via `useRef` in the card, updated when `liveValue` changes)

### `TimeRangeSelector`

Controlled component. Receives `value: TimeWindow` and `onChange: (w: TimeWindow) => void`. Renders five pill buttons (1h / 6h / 24h / 7d / 30d). Calls `setWindow` from the hook on click.

### `HistoryChart` (presentational)

Receives `data`, `stats`, `isLoading`, `thresholds`, `unit` as props. No socket, no hooks beyond display state.

```tsx
// Recharts structure
<ResponsiveContainer width="100%" height={200}>
  <LineChart data={data}>
    <XAxis dataKey="bucket" tickFormatter={formatBucket} />
    <YAxis domain={['auto', 'auto']} />
    <Tooltip />
    <Line type="monotone" dataKey="value" stroke="#3B82F6" dot={false} strokeWidth={1.5} />
    {thresholds.map((t, i) =>
      t.max && <ReferenceLine key={i} y={t.max} stroke={t.color} strokeDasharray="3 3" />
    )}
  </LineChart>
</ResponsiveContainer>

// Stats grid below chart
<div className="grid grid-cols-2 gap-1 text-sm font-mono">
  <span>Min: {fmt(stats.min)} {unit}</span>
  <span>Max: {fmt(stats.max)} {unit}</span>
  <span>Avg: {fmt(stats.avg)} {unit}</span>
  <span>σ: {fmt(stats.stddev)} {unit}</span>
</div>
```

Empty state: "No data in this window" when `data` is an empty array.

### `DiagramCanvas` Changes

Two additions only:

1. Call `useDetailPanel(socketRef)` at the top of the component. Find the active tag's node to pass `liveValue`/`liveTimestamp`/`thresholds` to `CurrentValueCard`.
2. In `onNodeClick`: when `!editMode && node.type === 'tag'` and `node.data.binding`, call `openPanel(node.id)`.

```ts
// In onNodeClick, before the existing edit-mode block:
if (!editMode && node.type === 'tag') {
  const d = node.data as TagNodeData;
  if (d.binding) openPanel(node.id);
  return;
}
```

---

## Error Handling

| Scenario | Server | Client |
|---|---|---|
| Tag not found / no binding | Emit `detail_error { error: 'not_found' }` | Show error state in chart area |
| DB query timeout (>5s) | Emit `detail_error { error: 'query_timeout' }` | Show "Query timed out" message |
| DB connection error | Emit `detail_error { error: 'connection_error' }` | Show error state |
| No rows in selected window | Return `data: [], stats: null` | Show "No data in this window" empty state |
| Socket disconnects while panel open | — | Panel stays open with last data; reconnect re-subscribes live values but does not auto-reopen detail |
| Tag has no binding | Don't call `openPanel` | No panel (click is silently ignored) |

---

## New Dependencies

| Package | Why |
|---|---|
| `recharts` | `LineChart`, `ReferenceLine`, `ResponsiveContainer` for the history chart |

No other new packages. `recharts` goes into `dependencies` (runtime).

---

## Boundaries with Adjacent Phases

**Phase 7.5 (WS push):** `close_detail` no-op becomes active — server unsubscribes from NOTIFY for that tag's table when the panel closes and no other panel references it. No Phase 7 code changes required; Phase 7.5 fills in the `close_detail` handler.

**Phase 8 (VFD panels):** `ElementDetailPanel` dispatches on `element_type` (not yet in schema). Phase 8 adds `element_type` column, and the panel renders `<SensorDetail>` or `<VfdDetail>` based on it. `useDetailPanel` gains a `comparisonTagId` and second `historyData` set for comparison mode. `HistoryChart` already accepts data as props — rendering a second instance for comparison requires no changes to the component itself.

**Phase 6 (stale detection):** Fully compatible. Stale rendering on the tag node continues unchanged. The panel's `CurrentValueCard` reads `liveTimestamp` from node state — if the tag is stale, the card can reflect that visually.

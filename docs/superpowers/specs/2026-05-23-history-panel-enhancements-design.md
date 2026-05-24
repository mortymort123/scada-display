# History Panel Enhancements Design

**Date:** 2026-05-23
**Status:** Approved

## Summary

Three enhancements to the sensor detail panel history section:

1. **Custom date range** — operators can specify an arbitrary start/end time in addition to the existing preset windows.
2. **CSV export** — export the currently visible (downsampled) chart data to a CSV file.
3. **Dual-series comparison** — overlay a second sensor's history in a stacked chart for analysis and correlation.

## Component Architecture

The existing `SensorDetail` component is refactored to extract all history-related UI into a new self-contained `HistoryChart` component. `SensorDetail` owns the shared `timeRange` state and passes it to both `HistoryChart` instances when comparison mode is active.

```
SensorDetail
  ├── CurrentValueCard            (unchanged)
  ├── TimeRangeSelector           (new — controlled component, receives timeRange + onChange from SensorDetail)
  │     ├── Preset buttons: [1h] [6h] [24h] [7d] [30d] [Custom]
  │     └── CustomDatePicker      (inline block, visible only when Custom active)
  ├── HistoryChart (primary)      (new component — tagId + timeRange props)
  │     ├── Recharts LineChart
  │     ├── Stats row (min/max/avg/stddev)
  │     └── Export CSV button
  └── HistoryChart (comparison)   (same component, second instance)
        ├── Recharts LineChart
        ├── Stats row
        ├── Export CSV button
        └── Remove comparison (×) button
```

A `[+ Compare with another sensor]` button sits between the primary chart and the bottom of the panel. Clicking it reveals a tag search input filtered against the current display's tags (already in client state — no extra API call). Once selected, the second `HistoryChart` renders below. The shared `timeRange` from `SensorDetail` is passed to both charts so any time window change updates both simultaneously.

## API Changes

The existing endpoint is extended to accept an explicit date range as an alternative to `window`:

```
GET /api/tags/:id/history?window=24h               (existing)
GET /api/tags/:id/history?from=<ISO>&to=<ISO>      (new)
```

- `from`/`to` are mutually exclusive with `window`. When both `from` and `to` are present, the backend ignores `window`.
- Downsampling still targets ~500 points. Bucket size is computed dynamically: `floor((to - from) / 500)` seconds per bucket.
- The response shape is unchanged: `{ data: [...], stats: { min, max, avg, stddev } }`.
- Input validation: `from` must be before `to`; `to` must not be in the future. Return 400 with a clear message on violation.

The comparison series uses the same endpoint with the second tag's ID — two independent fetches, no new endpoint needed.

The `timeRange` prop passed from `SensorDetail` to `HistoryChart` and `TimeRangeSelector` is a discriminated union:

```ts
type TimeRange =
  | { type: 'window'; window: '1h' | '6h' | '24h' | '7d' | '30d' }
  | { type: 'custom'; from: Date; to: Date }
```

The API layer converts this to either `?window=24h` or `?from=<ISO>&to=<ISO>` at fetch time.

## CSV Export

Export is entirely client-side. When the operator clicks `[Export CSV]`, the `data` array already held in the `HistoryChart` component's state is serialized to CSV and downloaded via a `<a download>` blob URL. No server round-trip.

CSV format:
```
timestamp,value,min,max
2026-05-20T09:00:00.000Z,24.3,23.1,25.4
...
```

Filename: `<tag-label>_<from>_<to>.csv` (e.g. `TEMP-AHU-01_2026-05-20_2026-05-21.csv`).

## Custom Date Range UI

When `[Custom]` is clicked, a compact inline block expands below the preset row:

```
[Start: ____-__-__ __:__] [End: ____-__-__ __:__] [Apply]
```

- Uses `<input type="datetime-local">` for both fields. The frontend converts the browser-local values to UTC ISO strings before constructing the API URL.
- `[Apply]` is disabled until `start < end` and `end <= now` (validated in local time before conversion).
- While a custom range is active, the `[Custom]` button stays highlighted and shows a short label (e.g. "May 20 09:00 – May 21 09:00").
- Clicking any preset dismisses the inline picker and reverts to window mode.

## Comparison UI Layout

```
┌─────────────────────────────────────┐
│  [1h] [6h] [24h] [7d] [30d] [Custom]│  ← shared time range
├─────────────────────────────────────┤
│  TEMP-AHU-01                        │
│  📈 Recharts LineChart              │
│  Min: 21.1  Max: 26.8  Avg: 23.7   │
│  StdDev: 1.2           [Export CSV] │
├─────────────────────────────────────┤
│  [+ Compare with another sensor]    │  ← tag search input on click
├─────────────────────────────────────┤
│  TEMP-AHU-02                  [×]   │  ← remove comparison
│  📈 Recharts LineChart              │
│  Min: 19.8  Max: 25.1  Avg: 22.4   │
│  StdDev: 1.0           [Export CSV] │
└─────────────────────────────────────┘
```

- Y-axis scales are shared only when both sensors have the same `tag.unit`; otherwise each chart auto-scales independently.
- The two charts use the same X-axis domain (the shared `timeRange`) so time alignment is always correct.
- Only one comparison series is supported (max two `HistoryChart` instances). There is no "add third series" button.

## Scope Boundaries

- The comparison feature is available on sensor-type tags only. VFD trend charts are out of scope for comparison mode.
- Export is downsampled data only (what the operator sees). Full-resolution export is out of scope.
- The tag search for comparison is scoped to the current display's tags. Cross-display tag search is out of scope.

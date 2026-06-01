# Phase 7 — Clickable Detail Panels: Sensor History — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clicking any bound tag in viewer mode opens a 400px slide-in panel showing a downsampled history chart, time window selector, and statistics — all over the existing WebSocket connection with zero schema migration.

**Architecture:** A `useDetailPanel` hook owns all socket state and event handling; `HistoryChart` is a presentational Recharts component that receives data as props. The server adds `open_detail`/`close_detail` handlers in `server.ts` that query the process DB via `DataSourceManager`, building SQL from the existing `tag_bindings.queryBuilder` fields. No new DB tables or columns.

**Tech Stack:** Recharts (new dep), Socket.io (existing), Drizzle ORM (existing), plain pg Pool for history queries, Tailwind CSS transitions (no framer-motion).

---

## File Map

**Create:**
- `src/lib/history-query.ts` — `TimeWindow` type, `validateIdentifier`, `buildHistoryQuery` (pure functions; no DB access)
- `src/app/displays/[slug]/canvas/useDetailPanel.ts` — hook: all socket state and event handling
- `src/app/displays/[slug]/canvas/detail-panel/ElementDetailPanel.tsx` — slide-in container + header
- `src/app/displays/[slug]/canvas/detail-panel/CurrentValueCard.tsx` — live value, threshold bar, delta
- `src/app/displays/[slug]/canvas/detail-panel/TimeRangeSelector.tsx` — window pill buttons
- `src/app/displays/[slug]/canvas/detail-panel/HistoryChart.tsx` — Recharts LineChart (presentational)
- `tests/unit/history-query.test.ts` — unit tests for pure query-builder functions

**Modify:**
- `server.ts` — add `open_detail` and `close_detail` socket event handlers
- `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` — call hook, render panel, viewer tag click
- `package.json` — add `recharts` to `dependencies`

> **Note on hook unit tests:** The vitest config uses `singleFork: true` + `environment: 'node'`, which prevents per-file jsdom overrides. React hook tests require jsdom. A separate vitest workspace config would be needed to test `useDetailPanel` in isolation. This is tracked as a future test infra task; the hook is covered by end-to-end verification in Task 10.

---

## Task 1: Install recharts

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install recharts**

```bash
pnpm add recharts
```

Expected output: `+ recharts X.X.X` added to `dependencies` in `package.json`.

- [ ] **Step 2: Verify types are included**

Recharts ships its own TypeScript types. Confirm by running:

```bash
pnpm typecheck
```

Expected: no new type errors.

- [ ] **Step 3: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore: add recharts dependency for Phase 7 history charts"
```

---

## Task 2: Build `src/lib/history-query.ts` (TDD)

**Files:**
- Create: `src/lib/history-query.ts`
- Create: `tests/unit/history-query.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/history-query.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  validateIdentifier,
  buildHistoryQuery,
  WINDOW_BUCKET_SECONDS,
  type TimeWindow,
} from '@/lib/history-query';

describe('validateIdentifier', () => {
  it('accepts valid column names', () => {
    expect(() => validateIdentifier('sensor_id')).not.toThrow();
    expect(() => validateIdentifier('recorded_at')).not.toThrow();
    expect(() => validateIdentifier('value')).not.toThrow();
    expect(() => validateIdentifier('sensor_readings')).not.toThrow();
  });

  it('rejects SQL injection attempts', () => {
    expect(() => validateIdentifier('value; DROP TABLE')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('value--')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('"value"')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('1bad')).toThrow('Invalid SQL identifier');
    expect(() => validateIdentifier('')).toThrow('Invalid SQL identifier');
  });
});

describe('WINDOW_BUCKET_SECONDS', () => {
  it('has entries for all five windows', () => {
    const windows: TimeWindow[] = ['1h', '6h', '24h', '7d', '30d'];
    for (const w of windows) {
      expect(WINDOW_BUCKET_SECONDS[w]).toBeGreaterThan(0);
    }
  });

  it('produces <=500 buckets for each window', () => {
    const windowSeconds: Record<TimeWindow, number> = {
      '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800, '30d': 2592000,
    };
    for (const [w, totalSeconds] of Object.entries(windowSeconds) as [TimeWindow, number][]) {
      const buckets = totalSeconds / WINDOW_BUCKET_SECONDS[w];
      expect(buckets).toBeLessThanOrEqual(500);
    }
  });
});

describe('buildHistoryQuery', () => {
  const baseParams = {
    table: 'sensor_readings',
    valueColumn: 'value',
    timeColumn: 'recorded_at',
    filterColumn: 'sensor_id',
    filterValue: 'TEMP-AHU-01',
    window: '24h' as TimeWindow,
  };

  it('returns an object with text and values', () => {
    const result = buildHistoryQuery(baseParams);
    expect(result).toHaveProperty('text');
    expect(result).toHaveProperty('values');
    expect(Array.isArray(result.values)).toBe(true);
  });

  it('uses $1 for bucket_seconds and $2 for filterValue', () => {
    const result = buildHistoryQuery(baseParams);
    expect(result.values[0]).toBe(WINDOW_BUCKET_SECONDS['24h']); // bucket_seconds
    expect(result.values[1]).toBe('TEMP-AHU-01');                 // filterValue
  });

  it('interpolates table and column names into SQL', () => {
    const result = buildHistoryQuery(baseParams);
    expect(result.text).toContain('"sensor_readings"');
    expect(result.text).toContain('"value"');
    expect(result.text).toContain('"recorded_at"');
    expect(result.text).toContain('"sensor_id"');
  });

  it('includes the correct interval string for each window', () => {
    const cases: Array<[TimeWindow, string]> = [
      ['1h', '1 hour'], ['6h', '6 hours'], ['24h', '24 hours'],
      ['7d', '7 days'], ['30d', '30 days'],
    ];
    for (const [window, interval] of cases) {
      const { text } = buildHistoryQuery({ ...baseParams, window });
      expect(text).toContain(interval);
    }
  });

  it('throws on invalid table name', () => {
    expect(() =>
      buildHistoryQuery({ ...baseParams, table: 'bad; DROP TABLE' })
    ).toThrow('Invalid SQL identifier');
  });

  it('throws on invalid column name', () => {
    expect(() =>
      buildHistoryQuery({ ...baseParams, valueColumn: 'val--comment' })
    ).toThrow('Invalid SQL identifier');
  });

  it('returns a CTE with both history and agg sections', () => {
    const { text } = buildHistoryQuery(baseParams);
    expect(text).toContain('WITH history AS');
    expect(text).toContain('agg AS');
    expect(text).toContain('AVG(');
    expect(text).toContain('MIN(');
    expect(text).toContain('MAX(');
    expect(text).toContain('STDDEV(');
  });
});
```

- [ ] **Step 2: Run to confirm failure**

```bash
pnpm test tests/unit/history-query.test.ts
```

Expected: `Error: Cannot find module '@/lib/history-query'`

- [ ] **Step 3: Create `src/lib/history-query.ts`**

```ts
export type TimeWindow = '1h' | '6h' | '24h' | '7d' | '30d';

export const WINDOW_BUCKET_SECONDS: Record<TimeWindow, number> = {
  '1h':  60,
  '6h':  60,
  '24h': 300,
  '7d':  3600,
  '30d': 14400,
};

const WINDOW_INTERVAL: Record<TimeWindow, string> = {
  '1h':  '1 hour',
  '6h':  '6 hours',
  '24h': '24 hours',
  '7d':  '7 days',
  '30d': '30 days',
};

const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

export function validateIdentifier(name: string): void {
  if (!IDENTIFIER_RE.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
}

export interface HistoryQueryParams {
  table: string;
  valueColumn: string;
  timeColumn: string;
  filterColumn: string;
  filterValue: string;
  window: TimeWindow;
}

export interface HistoryQueryResult {
  text: string;
  values: [number, string];
}

export function buildHistoryQuery(params: HistoryQueryParams): HistoryQueryResult {
  const { table, valueColumn, timeColumn, filterColumn, filterValue, window } = params;

  validateIdentifier(table);
  validateIdentifier(valueColumn);
  validateIdentifier(timeColumn);
  validateIdentifier(filterColumn);

  const bucketSeconds = WINDOW_BUCKET_SECONDS[window];
  const interval = WINDOW_INTERVAL[window];

  const text = `
    WITH history AS (
      SELECT
        to_timestamp(
          floor(extract(epoch from "${timeColumn}") / $1) * $1
        ) AS bucket,
        AVG("${valueColumn}") AS value,
        MIN("${valueColumn}") AS min_value,
        MAX("${valueColumn}") AS max_value
      FROM "${table}"
      WHERE "${filterColumn}" = $2
        AND "${timeColumn}" >= NOW() - INTERVAL '${interval}'
      GROUP BY bucket
      ORDER BY bucket ASC
    ),
    agg AS (
      SELECT
        MIN("${valueColumn}") AS min,
        MAX("${valueColumn}") AS max,
        AVG("${valueColumn}") AS avg,
        STDDEV("${valueColumn}") AS stddev
      FROM "${table}"
      WHERE "${filterColumn}" = $2
        AND "${timeColumn}" >= NOW() - INTERVAL '${interval}'
    )
    SELECT
      (SELECT json_agg(history ORDER BY bucket) FROM history) AS data,
      (SELECT row_to_json(agg) FROM agg) AS stats
  `;

  return { text, values: [bucketSeconds, filterValue] };
}
```

- [ ] **Step 4: Run tests to confirm pass**

```bash
pnpm test tests/unit/history-query.test.ts
```

Expected: all 8 test cases pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/history-query.ts tests/unit/history-query.test.ts
git commit -m "feat: add history query builder with downsampling config"
```

---

## Task 3: Server — add `open_detail` / `close_detail` handlers to `server.ts`

**Files:**
- Modify: `server.ts`

- [ ] **Step 1: Add imports at top of `server.ts`**

`tags as tagsTable`, `tagBindings`, `eq`, and `displays` are already imported in `server.ts`. Add only these two new imports:

```ts
import { buildHistoryQuery, validateIdentifier, type TimeWindow } from './src/lib/history-query';
import { dataSourceManager } from './src/lib/data-source-manager';
```

- [ ] **Step 2: Add the handlers inside `io.on('connection', (socket) => {`**

Place this block after the `refreshNow` handler and before the `disconnect` handler (around line 170 in `server.ts`):

```ts
socket.on('open_detail', async ({ tagId, window: win }: { tagId: string; window: string }) => {
  const subscribedDisplayId = (socket.data as { subscribedDisplayId?: string }).subscribedDisplayId;
  if (!subscribedDisplayId) {
    socket.emit('detail_error', { tagId, error: 'not_subscribed' });
    return;
  }

  const db = getDb();

  // Verify tagId belongs to the subscribed display (authorization check)
  const tagRows = await db
    .select({ displayId: tagsTable.displayId })
    .from(tagsTable)
    .where(eq(tagsTable.id, tagId))
    .limit(1);

  const tag = tagRows[0];
  if (!tag || tag.displayId !== subscribedDisplayId) {
    socket.emit('detail_error', { tagId, error: 'not_found' });
    return;
  }

  // Validate window value
  const VALID_WINDOWS: TimeWindow[] = ['1h', '6h', '24h', '7d', '30d'];
  if (!VALID_WINDOWS.includes(win as TimeWindow)) {
    socket.emit('detail_error', { tagId, error: 'invalid_window' });
    return;
  }

  // Load binding
  const bindingRows = await db
    .select()
    .from(tagBindings)
    .where(eq(tagBindings.tagId, tagId))
    .limit(1);

  const binding = bindingRows[0];
  if (!binding?.queryBuilder) {
    socket.emit('detail_error', { tagId, error: 'no_binding' });
    return;
  }

  const qb = binding.queryBuilder as {
    table: string;
    valueColumn: string;
    timeColumn: string;
    filterColumn: string;
    filterValue: string;
  };

  // Safety check identifiers before building query
  try {
    validateIdentifier(qb.table);
    validateIdentifier(qb.valueColumn);
    validateIdentifier(qb.timeColumn);
    validateIdentifier(qb.filterColumn);
  } catch (err) {
    logger.error({ err, tagId }, 'invalid identifier in queryBuilder');
    socket.emit('detail_error', { tagId, error: 'invalid_binding' });
    return;
  }

  try {
    const query = buildHistoryQuery({ ...qb, window: win as TimeWindow });
    const pool = await dataSourceManager.getPool(binding.dataSourceId);
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SET LOCAL statement_timeout = '5s'");
      const result = await client.query(query.text, query.values);
      await client.query('ROLLBACK');

      const row = result.rows[0] ?? { data: null, stats: null };
      socket.emit('detail_history', {
        tagId,
        data: row.data ?? [],
        stats: row.stats,
      });
    } finally {
      client.release();
    }
  } catch (err) {
    logger.error({ err, tagId }, 'history query failed');
    socket.emit('detail_error', { tagId, error: 'query_failed' });
  }
});

socket.on('close_detail', ({ tagId }: { tagId: string }) => {
  // No-op in Phase 7. Phase 7.5 will use this to unsubscribe NOTIFY listeners.
  logger.debug({ tagId, sid: socket.id }, 'detail panel closed');
});
```

- [ ] **Step 3: Run the full test suite to confirm no regressions**

```bash
pnpm test
```

Expected: all existing tests pass. The new handlers don't have their own unit test (the socket integration test infrastructure requires a full process DB; covered by manual smoke test in Task 10).

- [ ] **Step 4: Commit**

```bash
git add server.ts
git commit -m "feat: add open_detail/close_detail socket handlers for history queries"
```

---

## Task 4: Build `useDetailPanel` hook

**Files:**
- Create: `src/app/displays/[slug]/canvas/useDetailPanel.ts`

- [ ] **Step 1: Create the hook**

Create `src/app/displays/[slug]/canvas/useDetailPanel.ts`:

```ts
'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import type { Socket } from 'socket.io-client';
import type { TimeWindow, HistoryQueryResult } from '@/lib/history-query';

export type { TimeWindow };

export interface HistoryPoint {
  bucket: string;
  value: number;
  minValue: number;
  maxValue: number;
}

export interface HistoryStats {
  min: number;
  max: number;
  avg: number;
  stddev: number;
}

export interface UseDetailPanelReturn {
  activeTagId: string | null;
  window: TimeWindow;
  historyData: HistoryPoint[] | null;
  stats: HistoryStats | null;
  isLoading: boolean;
  error: string | null;
  openPanel: (tagId: string) => void;
  closePanel: () => void;
  setWindow: (w: TimeWindow) => void;
}

// Suppress unused import — HistoryQueryResult is a server-only type used for
// documentation only; not referenced at runtime.
void (undefined as unknown as HistoryQueryResult);

export function useDetailPanel(
  socketRef: React.RefObject<Socket | null>,
): UseDetailPanelReturn {
  const [activeTagId, setActiveTagId] = useState<string | null>(null);
  const [win, setWin] = useState<TimeWindow>('24h');
  const [historyData, setHistoryData] = useState<HistoryPoint[] | null>(null);
  const [stats, setStats] = useState<HistoryStats | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeTagIdRef = useRef<string | null>(null);
  activeTagIdRef.current = activeTagId;

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;

    function onDetailHistory({
      tagId,
      data,
      stats: s,
    }: {
      tagId: string;
      data: HistoryPoint[];
      stats: HistoryStats;
    }) {
      if (tagId !== activeTagIdRef.current) return;
      setHistoryData(data);
      setStats(s);
      setIsLoading(false);
      setError(null);
    }

    function onDetailError({ tagId, error: e }: { tagId: string; error: string }) {
      if (tagId !== activeTagIdRef.current) return;
      setError(e);
      setIsLoading(false);
    }

    socket.on('detail_history', onDetailHistory);
    socket.on('detail_error', onDetailError);
    return () => {
      socket.off('detail_history', onDetailHistory);
      socket.off('detail_error', onDetailError);
    };
  }, [socketRef]);

  const openPanel = useCallback(
    (tagId: string) => {
      const socket = socketRef.current;
      if (!socket) return;
      const prev = activeTagIdRef.current;
      if (prev && prev !== tagId) socket.emit('close_detail', { tagId: prev });
      setActiveTagId(tagId);
      setWin('24h');
      setHistoryData(null);
      setStats(null);
      setError(null);
      setIsLoading(true);
      socket.emit('open_detail', { tagId, window: '24h' });
    },
    [socketRef],
  );

  const closePanel = useCallback(() => {
    const socket = socketRef.current;
    const tagId = activeTagIdRef.current;
    if (tagId && socket) socket.emit('close_detail', { tagId });
    setActiveTagId(null);
    setHistoryData(null);
    setStats(null);
    setError(null);
    setIsLoading(false);
  }, [socketRef]);

  const setWindow = useCallback(
    (w: TimeWindow) => {
      const socket = socketRef.current;
      const tagId = activeTagIdRef.current;
      if (!tagId || !socket) return;
      setWin(w);
      setHistoryData(null);
      setStats(null);
      setIsLoading(true);
      socket.emit('open_detail', { tagId, window: w });
    },
    [socketRef],
  );

  return { activeTagId, window: win, historyData, stats, isLoading, error, openPanel, closePanel, setWindow };
}
```

- [ ] **Step 2: Typecheck**

```bash
pnpm typecheck
```

Expected: no errors in `useDetailPanel.ts`.

- [ ] **Step 3: Commit**

```bash
git add "src/app/displays/[slug]/canvas/useDetailPanel.ts"
git commit -m "feat: add useDetailPanel hook for detail panel socket state"
```

---

## Task 5: Build `TimeRangeSelector` component

**Files:**
- Create: `src/app/displays/[slug]/canvas/detail-panel/TimeRangeSelector.tsx`

- [ ] **Step 1: Create the component**

Create `src/app/displays/[slug]/canvas/detail-panel/TimeRangeSelector.tsx`:

```tsx
'use client';
import type { TimeWindow } from '../useDetailPanel';

const WINDOWS: TimeWindow[] = ['1h', '6h', '24h', '7d', '30d'];

interface Props {
  value: TimeWindow;
  onChange: (w: TimeWindow) => void;
}

export function TimeRangeSelector({ value, onChange }: Props) {
  return (
    <div className="flex gap-1 px-4 pt-3">
      {WINDOWS.map((w) => (
        <button
          key={w}
          onClick={() => onChange(w)}
          className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
            w === value
              ? 'bg-blue-600 text-white'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300'
          }`}
        >
          {w}
        </button>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

```bash
pnpm typecheck
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add "src/app/displays/[slug]/canvas/detail-panel/TimeRangeSelector.tsx"
git commit -m "feat: add TimeRangeSelector pill-button component"
```

---

## Task 6: Build `CurrentValueCard` component

**Files:**
- Create: `src/app/displays/[slug]/canvas/detail-panel/CurrentValueCard.tsx`

- [ ] **Step 1: Create the component**

Create `src/app/displays/[slug]/canvas/detail-panel/CurrentValueCard.tsx`:

```tsx
'use client';
import { useEffect, useRef, useState } from 'react';
import { formatValue, type UnitConfig } from '@/lib/units';
import { resolveThresholdColor } from '../nodes/TagNode';

interface Props {
  liveValue: unknown;
  thresholds: Array<{ min: number; max: number | null; color: string }>;
  unit?: string | null;
  unitConfig?: UnitConfig | null;
  enumMap?: Record<string, string> | null;
}

export function CurrentValueCard({ liveValue, thresholds, unit, unitConfig, enumMap }: Props) {
  const prevValueRef = useRef<number | null>(null);
  const [delta, setDelta] = useState<number | null>(null);

  const num = liveValue != null ? Number(liveValue) : null;
  const isValid = num !== null && !Number.isNaN(num);

  useEffect(() => {
    if (!isValid || num === null) return;
    if (prevValueRef.current !== null) setDelta(num - prevValueRef.current);
    prevValueRef.current = num;
  }, [num, isValid]);

  const displayValue =
    isValid && num !== null
      ? formatValue(num, unitConfig ?? null, enumMap ?? null)
      : '–';

  const thresholdColor = isValid && num !== null
    ? resolveThresholdColor(num, thresholds ?? [])
    : null;

  // Threshold bar: find where the value sits across all threshold ranges
  // Compute a 0-100% fill based on the min/max of all defined thresholds
  const allMaxes = (thresholds ?? []).map((t) => t.max).filter((m): m is number => m !== null);
  const barMax = allMaxes.length ? Math.max(...allMaxes) : null;
  const barFill = isValid && num !== null && barMax !== null
    ? Math.min(100, Math.max(0, (num / barMax) * 100))
    : null;

  return (
    <div className="mx-4 mt-3 rounded-lg border border-gray-200 dark:border-gray-700 p-3">
      <div className="flex items-baseline gap-2">
        <span className="font-mono text-2xl font-semibold text-gray-900 dark:text-gray-100">
          {displayValue}
        </span>
        {unit && (
          <span className="text-sm text-gray-500">{unit}</span>
        )}
        {delta !== null && (
          <span
            className={`ml-auto text-xs font-medium ${
              delta > 0 ? 'text-red-500' : delta < 0 ? 'text-blue-500' : 'text-gray-400'
            }`}
          >
            {delta > 0 ? '▲' : delta < 0 ? '▼' : '–'}{' '}
            {Math.abs(delta).toFixed(1)}
          </span>
        )}
      </div>

      {barFill !== null && (
        <div className="mt-2 h-1.5 w-full rounded-full bg-gray-200 dark:bg-gray-700">
          <div
            className="h-1.5 rounded-full transition-all duration-500"
            style={{
              width: `${barFill}%`,
              backgroundColor: thresholdColor ?? '#6b7280',
            }}
          />
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

```bash
pnpm typecheck
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add "src/app/displays/[slug]/canvas/detail-panel/CurrentValueCard.tsx"
git commit -m "feat: add CurrentValueCard with threshold bar and delta indicator"
```

---

## Task 7: Build `HistoryChart` component

**Files:**
- Create: `src/app/displays/[slug]/canvas/detail-panel/HistoryChart.tsx`

- [ ] **Step 1: Create the presentational chart component**

Create `src/app/displays/[slug]/canvas/detail-panel/HistoryChart.tsx`:

```tsx
'use client';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import type { HistoryPoint, HistoryStats } from '../useDetailPanel';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';

interface Props {
  data: HistoryPoint[] | null;
  stats: HistoryStats | null;
  isLoading: boolean;
  thresholds: TagNodeData['thresholds'];
  unit?: string | null;
  error: string | null;
}

function formatBucket(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fmt(n: number | undefined | null, decimals = 1): string {
  if (n === null || n === undefined) return '–';
  return n.toFixed(decimals);
}

export function HistoryChart({ data, stats, isLoading, thresholds, unit, error }: Props) {
  if (isLoading) {
    return (
      <div className="mx-4 mt-3 h-52 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
    );
  }

  if (error) {
    const messages: Record<string, string> = {
      not_found: 'Tag not found',
      no_binding: 'No data binding configured',
      query_failed: 'Query failed — check data source',
      query_timeout: 'Query timed out',
      not_subscribed: 'Not subscribed to display',
      invalid_window: 'Invalid time window',
      invalid_binding: 'Binding configuration error',
    };
    return (
      <div className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-400">
        {messages[error] ?? 'Unknown error'}
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="mx-4 mt-3 flex h-52 items-center justify-center rounded-lg border border-dashed border-gray-300 dark:border-gray-600">
        <span className="text-sm text-gray-400">No data in this window</span>
      </div>
    );
  }

  // Recharts needs the data keyed as plain objects
  const chartData = data.map((p) => ({
    bucket: p.bucket,
    value: p.value,
    min: p.minValue,
    max: p.maxValue,
  }));

  return (
    <div className="px-4 pt-3 space-y-3">
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={chartData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
          <XAxis
            dataKey="bucket"
            tickFormatter={formatBucket}
            tick={{ fontSize: 10 }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10 }} tickLine={false} />
          <Tooltip
            formatter={(v: number) => [`${fmt(v)} ${unit ?? ''}`, 'Value']}
            labelFormatter={(l: string) => new Date(l).toLocaleString()}
            contentStyle={{ fontSize: 11 }}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="#3B82F6"
            dot={false}
            strokeWidth={1.5}
            isAnimationActive={false}
          />
          {(thresholds ?? []).map((t, i) =>
            t.max !== null ? (
              <ReferenceLine
                key={i}
                y={t.max}
                stroke={t.color}
                strokeDasharray="3 3"
                strokeWidth={1}
              />
            ) : null,
          )}
        </LineChart>
      </ResponsiveContainer>

      {stats && (
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-gray-50 dark:bg-gray-800 p-2 text-xs font-mono">
          <span className="text-gray-500">Min</span>
          <span>{fmt(stats.min)} {unit}</span>
          <span className="text-gray-500">Max</span>
          <span>{fmt(stats.max)} {unit}</span>
          <span className="text-gray-500">Avg</span>
          <span>{fmt(stats.avg)} {unit}</span>
          <span className="text-gray-500">σ</span>
          <span>{fmt(stats.stddev)} {unit}</span>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

```bash
pnpm typecheck
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add "src/app/displays/[slug]/canvas/detail-panel/HistoryChart.tsx"
git commit -m "feat: add HistoryChart Recharts component with stats grid"
```

---

## Task 8: Build `ElementDetailPanel` component

**Files:**
- Create: `src/app/displays/[slug]/canvas/detail-panel/ElementDetailPanel.tsx`

- [ ] **Step 1: Create the slide-in panel**

Create `src/app/displays/[slug]/canvas/detail-panel/ElementDetailPanel.tsx`:

```tsx
'use client';
import { useEffect, useRef } from 'react';
import { CurrentValueCard } from './CurrentValueCard';
import { TimeRangeSelector } from './TimeRangeSelector';
import { HistoryChart } from './HistoryChart';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import type { UseDetailPanelReturn } from '../useDetailPanel';

interface Props {
  panel: UseDetailPanelReturn;
  activeTagData: TagNodeData | null;
}

export function ElementDetailPanel({ panel, activeTagData }: Props) {
  const { activeTagId, window, historyData, stats, isLoading, error, closePanel, setWindow } = panel;
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && activeTagId) closePanel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTagId, closePanel, window]);

  // Close on click outside
  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node) && activeTagId) {
        closePanel();
      }
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [activeTagId, closePanel]);

  const isOpen = !!activeTagId;

  return (
    <div
      ref={panelRef}
      className={`fixed right-0 top-0 z-50 h-full w-[400px] overflow-y-auto border-l border-gray-200 bg-white shadow-2xl transition-transform duration-300 ease-in-out dark:border-gray-700 dark:bg-gray-900 ${
        isOpen ? 'translate-x-0' : 'translate-x-full'
      }`}
    >
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-700">
        <div className="flex-1 min-w-0">
          <div className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
            {activeTagData?.label ?? activeTagId ?? ''}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <div
              className={`h-1.5 w-1.5 rounded-full ${
                activeTagData?.quality === 'error'
                  ? 'bg-red-500'
                  : activeTagData?.liveValue != null
                  ? 'bg-blue-500'
                  : 'bg-gray-400'
              }`}
            />
            <span className="text-xs text-gray-400">
              {activeTagData?.quality === 'error'
                ? 'Error'
                : activeTagData?.liveValue != null
                ? 'Live'
                : 'No data'}
            </span>
          </div>
        </div>
        <button
          onClick={closePanel}
          className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
          aria-label="Close panel"
        >
          ×
        </button>
      </div>

      {/* Body — only render when a tag is active (avoids stale data flashing on open) */}
      {activeTagId && (
        <>
          <CurrentValueCard
            liveValue={activeTagData?.liveValue}
            thresholds={activeTagData?.thresholds ?? []}
            unit={activeTagData?.binding?.unitConfig?.unit ?? null}
            unitConfig={activeTagData?.binding?.unitConfig ?? null}
            enumMap={activeTagData?.binding?.enumMap ?? null}
          />
          <TimeRangeSelector value={window} onChange={setWindow} />
          <HistoryChart
            data={historyData}
            stats={stats}
            isLoading={isLoading}
            thresholds={activeTagData?.thresholds ?? []}
            unit={activeTagData?.binding?.unitConfig?.unit ?? null}
            error={error}
          />
        </>
      )}
    </div>
  );
}
```

> **Note on the `window.addEventListener` call in the Escape handler:** `window` inside the `useEffect` refers to the browser `window` global, not the `window: TimeWindow` prop destructured above. Rename the destructured prop to avoid shadowing:

Replace the `useEffect` Escape handler to use `globalThis` to avoid the shadowing issue:

```tsx
// Replace the keydown useEffect with:
useEffect(() => {
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && activeTagId) closePanel();
  }
  globalThis.addEventListener('keydown', onKey);
  return () => globalThis.removeEventListener('keydown', onKey);
}, [activeTagId, closePanel]);
```

And remove `window` from the destructured `panel` props in the component body — `window` (TimeWindow) is used only inside `TimeRangeSelector` via the `value` prop. The full corrected component body:

```tsx
'use client';
import { useEffect, useRef } from 'react';
import { CurrentValueCard } from './CurrentValueCard';
import { TimeRangeSelector } from './TimeRangeSelector';
import { HistoryChart } from './HistoryChart';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import type { UseDetailPanelReturn } from '../useDetailPanel';

interface Props {
  panel: UseDetailPanelReturn;
  activeTagData: TagNodeData | null;
}

export function ElementDetailPanel({ panel, activeTagData }: Props) {
  const { activeTagId, window: timeWindow, historyData, stats, isLoading, error, closePanel, setWindow } = panel;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && activeTagId) closePanel();
    }
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [activeTagId, closePanel]);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node) && activeTagId) {
        closePanel();
      }
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [activeTagId, closePanel]);

  const isOpen = !!activeTagId;

  return (
    <div
      ref={panelRef}
      className={`fixed right-0 top-0 z-50 h-full w-[400px] overflow-y-auto border-l border-gray-200 bg-white shadow-2xl transition-transform duration-300 ease-in-out dark:border-gray-700 dark:bg-gray-900 ${
        isOpen ? 'translate-x-0' : 'translate-x-full'
      }`}
    >
      <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-700">
        <div className="flex-1 min-w-0">
          <div className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
            {activeTagData?.label ?? activeTagId ?? ''}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <div
              className={`h-1.5 w-1.5 rounded-full ${
                activeTagData?.quality === 'error'
                  ? 'bg-red-500'
                  : activeTagData?.liveValue != null
                  ? 'bg-blue-500'
                  : 'bg-gray-400'
              }`}
            />
            <span className="text-xs text-gray-400">
              {activeTagData?.quality === 'error'
                ? 'Error'
                : activeTagData?.liveValue != null
                ? 'Live'
                : 'No data'}
            </span>
          </div>
        </div>
        <button
          onClick={closePanel}
          className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
          aria-label="Close panel"
        >
          ×
        </button>
      </div>

      {activeTagId && (
        <>
          <CurrentValueCard
            liveValue={activeTagData?.liveValue}
            thresholds={activeTagData?.thresholds ?? []}
            unit={activeTagData?.binding?.unitConfig?.unit ?? null}
            unitConfig={activeTagData?.binding?.unitConfig ?? null}
            enumMap={activeTagData?.binding?.enumMap ?? null}
          />
          <TimeRangeSelector value={timeWindow} onChange={setWindow} />
          <HistoryChart
            data={historyData}
            stats={stats}
            isLoading={isLoading}
            thresholds={activeTagData?.thresholds ?? []}
            unit={activeTagData?.binding?.unitConfig?.unit ?? null}
            error={error}
          />
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

```bash
pnpm typecheck
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add "src/app/displays/[slug]/canvas/detail-panel/ElementDetailPanel.tsx"
git commit -m "feat: add ElementDetailPanel slide-in container with header and body"
```

---

## Task 9: Wire into `DiagramCanvas`

**Files:**
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

- [ ] **Step 1: Add imports at the top of `DiagramCanvas.tsx`**

After the existing `TagNode` import, add:

```ts
import { useDetailPanel } from './useDetailPanel';
import { ElementDetailPanel } from './detail-panel/ElementDetailPanel';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
```

`TagNodeData` may already be imported — check and only add what is missing.

- [ ] **Step 2: Call the hook inside `DiagramCanvasInner`**

After the existing state declarations (around line 80, after `socketStatus` state), add:

```ts
const panel = useDetailPanel(socketRef);
```

- [ ] **Step 3: Find the active tag's node data**

After the `panel` line, add:

```ts
const activeTagNode = panel.activeTagId
  ? (nodes.find((n) => n.id === panel.activeTagId) ?? null)
  : null;
const activeTagData = activeTagNode ? (activeTagNode.data as TagNodeData) : null;
```

- [ ] **Step 4: Add viewer-mode tag click handling in `onNodeClick`**

Inside `onNodeClick`, add this block as the **first check** before the existing `if (node.id === BACKGROUND_NODE_ID)` block:

```ts
// Viewer mode: open detail panel on tag click
if (!editMode && node.type === 'tag') {
  const d = node.data as TagNodeData;
  if (d.binding) panel.openPanel(node.id);
  return;
}
```

- [ ] **Step 5: Render the panel in the JSX**

Inside the outer `<div className="flex h-full flex-col">`, add `<ElementDetailPanel>` as the **last child** (after the existing `ReactFlow` wrapper div):

```tsx
<ElementDetailPanel panel={panel} activeTagData={activeTagData} />
```

The full JSX return structure becomes:

```tsx
return (
  <div className="flex h-full flex-col">
    <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
      {/* ... existing header ... */}
    </div>

    <div
      className="relative flex-1"
      style={canvasStyle}
      onMouseDown={onPaneMouseDown}
      onMouseMove={onPaneMouseMove}
      onMouseUp={onPaneMouseUp}
    >
      {/* ... existing ReactFlow, toolbars, settings panel ... */}
    </div>

    <ElementDetailPanel panel={panel} activeTagData={activeTagData} />
  </div>
);
```

- [ ] **Step 6: Typecheck**

```bash
pnpm typecheck
```

Expected: no errors. If `panel.openPanel` reports a type mismatch on `onNodeClick`, ensure `panel` is in scope inside the `useCallback` dependency array:

```ts
const onNodeClick: NodeMouseHandler = useCallback(
  (e, node) => {
    // viewer-mode check first:
    if (!editMode && node.type === 'tag') {
      const d = node.data as TagNodeData;
      if (d.binding) panel.openPanel(node.id);
      return;
    }
    // ... rest of existing handler
  },
  [activeTool, editMode, screenToFlowPosition, localCanvasWidth, localCanvasHeight, placeTag, setNodes, setEdges, panel],
);
```

- [ ] **Step 7: Run full test suite**

```bash
pnpm test
```

Expected: all existing tests pass.

- [ ] **Step 8: Commit**

```bash
git add "src/app/displays/[slug]/canvas/DiagramCanvas.tsx"
git commit -m "feat: integrate detail panel into DiagramCanvas with viewer tag click"
```

---

## Task 10: End-to-end smoke test

No automated test covers this full path (requires a running process DB). Verify manually.

- [ ] **Step 1: Start the dev server**

```bash
pnpm dev
```

- [ ] **Step 2: Open a display in viewer mode**

Navigate to a display that has at least one tag with a binding configured. Log in as a viewer or designer (not in edit mode).

- [ ] **Step 3: Verify panel opens**

Click a bound tag. Expected:
- Panel slides in from the right (300ms transition)
- Header shows the tag's label and a live status dot
- `CurrentValueCard` shows the current value (or `–` if no live data yet)
- Chart area shows a loading skeleton

- [ ] **Step 4: Verify history data loads**

Wait 1–2 seconds for the `detail_history` socket response. Expected:
- Loading skeleton disappears
- Recharts `LineChart` renders with data points
- Stats grid shows min/max/avg/σ values
- If no data exists for the 24h window: "No data in this window" empty state

- [ ] **Step 5: Verify window switching**

Click `7d`. Expected:
- Loading skeleton re-appears
- Chart re-renders with wider time range (fewer, larger buckets)
- Stats update

- [ ] **Step 6: Verify close behaviors**

Test all three dismiss paths:
- Click `×` button → panel slides out
- Press `Escape` → panel slides out
- Click anywhere on the canvas → panel slides out

- [ ] **Step 7: Verify one-at-a-time**

With panel open on tag A, click tag B. Expected: panel slides directly to tag B's data without closing first.

- [ ] **Step 8: Verify edit mode is unaffected**

Click `Edit`. In edit mode, clicking a tag should NOT open the detail panel — it should select the tag for editing as before.

- [ ] **Step 9: Final commit**

```bash
git add -A
git commit -m "feat: Phase 7 complete — sensor history detail panels over WebSocket"
```

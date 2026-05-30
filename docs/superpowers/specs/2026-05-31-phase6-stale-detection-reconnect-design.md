# Phase 6: Stale Data Detection + Connection Health

**Date:** 2026-05-31
**Status:** Approved

## Goal

Operators can immediately see when sensor data is outdated. The WebSocket connection reconnects seamlessly after interruptions. Designers can verify bindings work before saving.

---

## Decisions Made

- **No server-side StaleDetector.** Stale detection is client-side only. The `BatchDbPoller` already emits on every poll cycle — the server does not need to push stale notifications.
- **`max_age_minutes` (not seconds).** Minutes are the natural granularity for industrial sensors.
- **Default: 30 minutes.** Fixed default regardless of `refreshInterval`. `0` = disabled.
- **Sensor timestamp, not poll time.** `BatchDbPoller` now returns `timeColumn` from the DB query. `timestamp` in `TagUpdate` represents when the sensor sent the measurement, not when we polled.
- **Stale semantics:** `now - sensorTimestamp > maxAgeMinutes * 60_000`. Detects a silent sensor, not just a connection drop.
- **Raw SQL mode:** uses `Date.now()` as fallback timestamp (admin-only mode, acceptable tradeoff).
- **Quality priority:** `error` > `stale` > `good`.

---

## 1. Schema

One new nullable integer column on `tag_bindings`:

```sql
ALTER TABLE scada_app.tag_bindings
  ADD COLUMN max_age_minutes INTEGER NULL;
```

- `NULL` → default to 30 minutes at query time
- `0` → stale detection disabled for this tag
- positive integer → use as-is

Drizzle schema addition to `tagBindings`:

```ts
maxAgeMinutes: integer('max_age_minutes'),
```

---

## 2. Server: BatchDbPoller

### Builder mode — return sensor timestamp

Change the `pollBuilderGroup` query to also select the time column:

```sql
SELECT DISTINCT ON (${filterColumn})
  ${filterColumn} AS filter_val,
  ${valueColumn} AS value,
  ${timeColumn} AS ts
FROM ${table}
WHERE ${filterColumn} = ANY($1)
ORDER BY ${filterColumn}, ${timeColumn} DESC
```

Emit the sensor's own timestamp:

```ts
const sensorTs = row.ts instanceof Date ? row.ts.getTime() : Number(row.ts);
const update: TagUpdate = { tagId, value, timestamp: sensorTs, quality: 'good' };
```

### Raw mode

No time column is guaranteed. Use `Date.now()` as the timestamp:

```ts
const update: TagUpdate = { tagId: rb.tagId, value, timestamp: Date.now(), quality: 'good' };
```

### TagBindingRow

Add `maxAgeMinutes: number | null` to the `TagBindingRow` interface. The server resolves `null` → `30` before passing to the client.

### loadBindingsForDisplay (server.ts)

Include `maxAgeMinutes` in the binding select, resolve `null` to `30`:

```ts
maxAgeMinutes: b.maxAgeMinutes ?? 30,
```

### subscribe handler (server.ts)

When emitting `batch_update` on subscribe/reconnect, the existing `getBatchUpdate` already includes `timestamp` — no changes needed. The reconnection path is handled transparently.

---

## 3. Client: Data Types

### TagUpdate (batch-db-poller.ts)

```ts
export interface TagUpdate {
  tagId: string;
  value: unknown;
  timestamp: number;       // sensor measurement time (epoch ms)
  quality: 'good' | 'error';
}
```

`'stale'` is never sent by the server — it is computed client-side only.

### TagNodeData (db-to-flow.ts)

```ts
export interface TagNodeData {
  // ... existing fields ...
  liveValue?: unknown;
  liveTimestamp?: number;           // epoch ms from last tag_update
  maxAgeMinutes?: number;           // undefined = stale detection disabled (max_age_minutes = 0)
  quality?: 'good' | 'stale' | 'error';
  [key: string]: unknown;
}
```

`maxAgeMinutes` is `undefined` (not 0) when disabled so the stale check can safely skip with a single `if (!data.maxAgeMinutes)` guard. The conversion from DB `0` → `undefined` happens in `dbTagToNode`: `maxAgeMinutes: binding.maxAgeMinutes === 0 ? undefined : (binding.maxAgeMinutes ?? 30)`.

### Tags API response

`GET /api/displays/[id]/tags` already returns binding fields. Add `maxAgeMinutes` (resolved: `null` → `30`, `0` → `0`) to the response so the canvas has it when loading.

---

## 4. Client: DiagramCanvas

### Socket connection

```ts
const socket = io({ path: '/api/realtime',
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  randomizationFactor: 0.3,
  reconnectionAttempts: Infinity,
});
```

### Connection state

```ts
const [socketStatus, setSocketStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');
```

Wired to socket events:
- `connect` → `'connected'`
- `disconnect` → `'disconnected'`
- `reconnect_attempt` → `'reconnecting'`

### On reconnect re-subscribe

```ts
socket.on('connect', () => {
  socket.emit('subscribe', { displayId, refreshInterval: viewerIntervalRef.current });
});
```

The server's existing `subscribe` handler responds with `batch_update` of current cached values — reconnect is transparent to the operator.

### batch_update and tag_update handlers

Store `liveTimestamp` alongside `liveValue` in node data:

```ts
socket.on('batch_update', ({ updates }) => {
  setNodes(nds => nds.map(n => {
    if (n.type !== 'tag') return n;
    const u = updates.find(upd => upd.tagId === n.id);
    if (!u) return n;
    return { ...n, data: { ...n.data, liveValue: u.value, liveTimestamp: u.timestamp, quality: u.quality } };
  }));
});

socket.on('tag_update', ({ tagId, value, timestamp, quality }) => {
  setNodes(nds => nds.map(n =>
    n.id === tagId && n.type === 'tag'
      ? { ...n, data: { ...n.data, liveValue: value, liveTimestamp: timestamp, quality } }
      : n,
  ));
});
```

### Loading tags

`dbTagToNode` is updated to include `maxAgeMinutes` from the tag's binding.

### Header bar

`<ConnectionStatus status={socketStatus} />` rendered in the header bar, right side before the Edit button.

---

## 5. Client: TagNode

### Stale check

```ts
const [isStale, setIsStale] = useState(false);
const [ageLabel, setAgeLabel] = useState('');

useEffect(() => {
  if (!data.maxAgeMinutes || !data.liveTimestamp) {
    setIsStale(false);
    return;
  }
  function check() {
    const ageMs = Date.now() - data.liveTimestamp!;
    const stale = ageMs > data.maxAgeMinutes! * 60_000;
    setIsStale(stale);
    if (stale) setAgeLabel(formatAge(ageMs));
  }
  check();
  const id = setInterval(check, 5_000);
  return () => clearInterval(id);
}, [data.liveTimestamp, data.maxAgeMinutes]);
```

### Rendering priority

1. `quality === 'error'` → red border, value "ERR" (existing behavior)
2. `isStale` → `opacity-50`, `border-dashed border-yellow-500`, yellow clock icon, age label
3. otherwise → normal rendering

### `formatAge` helper

```ts
function formatAge(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}
```

---

## 6. Client: ConnectionStatus component

New small component, ISA-101 compliant (no red/green):

```tsx
function ConnectionStatus({ status }: { status: 'connected' | 'reconnecting' | 'disconnected' }) {
  if (status === 'connected')
    return <div className="w-2 h-2 rounded-full bg-blue-500" title="Connected" />;
  if (status === 'reconnecting')
    return <div className="w-2 h-2 rounded-full bg-yellow-600 animate-pulse" title="Reconnecting…" />;
  return <div className="w-2 h-2 rounded-full bg-gray-400" title="Disconnected" />;
}
```

Rendered in the DiagramCanvas header bar (right side, before Edit button), visible in both view and edit modes.

---

## 7. Client: TagConfigPanel

### Stale after field

Add a "Stale after (min)" number input below the query config section:

- Blank / empty = default (30 min) → stores `null` in binding
- `0` = disabled → stores `0`
- Any positive integer → stores that value

```tsx
<label className="text-xs text-gray-500">Stale after (min)</label>
<input
  type="number"
  min={0}
  placeholder="default (30)"
  value={data.binding?.maxAgeMinutes ?? ''}
  onChange={(e) => updateBinding({
    maxAgeMinutes: e.target.value === '' ? null : Number(e.target.value)
  })}
  className="w-24 rounded border px-1 py-0.5 text-xs"
/>
```

### Test button result

The `/api/tags/test` endpoint response adds `rowCount`. Display changes from `Value: X` to `Rows: N — Value: X`.

---

## 8. API: /api/tags/test enhancement

Add `rowCount` to the response:

- Builder mode: the query already returns at most 1 row (`LIMIT 1`). Return `rowCount: result.rows.length`.
- Raw mode: return `rowCount: result.rows.length`.

Response shape:

```ts
{ value: unknown; timestamp: unknown; rowCount: number }
```

---

## Files Changed

| File | Change |
|------|--------|
| `src/lib/db/schema.ts` | Add `maxAgeMinutes` to `tagBindings` |
| `drizzle/` | New migration: add `max_age_minutes` column |
| `src/lib/batch-db-poller.ts` | Select `timeColumn AS ts`, emit sensor timestamp; add `maxAgeMinutes` to `TagBindingRow` |
| `server.ts` | Include `maxAgeMinutes` in `loadBindingsForDisplay`, resolve `null → 30` |
| `src/lib/canvas/db-to-flow.ts` | Add `liveTimestamp`, `maxAgeMinutes` to `TagNodeData`; populate in `dbTagToNode` |
| `src/app/api/displays/[id]/tags/route.ts` | Include `maxAgeMinutes` in response (resolved) |
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Reconnection config, re-subscribe on connect, store `liveTimestamp`, `socketStatus` state, `<ConnectionStatus>` |
| `src/app/displays/[slug]/canvas/nodes/TagNode.tsx` | Stale check interval, stale rendering, `formatAge` |
| `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx` | Stale after input, update test result display |
| `src/app/api/tags/test/route.ts` | Add `rowCount` to response |

---

## Out of Scope (Phase 6)

- Server-side StaleDetector (dropped — client-side is sufficient)
- LISTEN/NOTIFY mode (future phase)
- Per-tag stale badge in display header ("N tags stale")
- Raw SQL sensor timestamp (raw mode uses `Date.now()`)

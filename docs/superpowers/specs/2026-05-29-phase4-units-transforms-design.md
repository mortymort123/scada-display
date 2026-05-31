# Phase 4 — Unit System + Data Transforms

**Date:** 2026-05-29
**Status:** Approved

## Goal

Designers can configure how raw values are transformed and displayed — units, scaling, and formatting. Raw Modbus register values display as human-readable strings like "24.3 °C" or "Running" on the diagram.

## Key Decisions

- `unit_config` and `enum_map` live on `tag_bindings`, not `tags` — they are part of the transform pipeline, not tag geometry.
- `tags.decimal_places` is **dropped** and moved into `unit_config.decimals`. Tags without a `unit_config` fall back to 1 decimal.
- `tags.unit` (plain varchar) is **dropped** in favor of the structured `unit_config`.
- Transform preview uses **mathjs on the client** so expression semantics match the server exactly.
- `BatchDbPoller` is **unchanged** — transform is already applied server-side; unit formatting is a client concern.

## Data Model Changes

### Migration: `tag_bindings`
Add two nullable JSONB columns. Existing rows receive `null` and continue working.

```sql
ALTER TABLE scada_app.tag_bindings
  ADD COLUMN unit_config JSONB,
  ADD COLUMN enum_map    JSONB;
```

`unit_config` shape:
```json
{ "category": "temperature", "detail": "celsius", "decimals": 1, "prefix": "", "suffix": "" }
```

`enum_map` shape (integer key as string → display string):
```json
{ "0": "Stopped", "1": "Running", "2": "Fault" }
```

### Migration: `tags`
Drop the two columns made redundant by `unit_config`:

```sql
ALTER TABLE scada_app.tags
  DROP COLUMN unit,
  DROP COLUMN decimal_places;
```

### Drizzle schema (`src/lib/db/schema.ts`)
- `tagBindings`: add `unitConfig: jsonb('unit_config')` and `enumMap: jsonb('enum_map')`
- `tags`: remove `unit` and `decimalPlaces`

### `TagNodeData` / `TagRow` (`src/lib/canvas/db-to-flow.ts`)
- Remove `unit: string | null` and `decimalPlaces: number`
- Add to binding object: `unitConfig: UnitConfig | null` and `enumMap: Record<string, string> | null`

## Unit Registry (`src/lib/units.ts`)

Single shared module, imported by both client and server-side tests. No runtime deps.

```ts
export const UNIT_REGISTRY = {
  temperature: {
    celsius:    { symbol: '°C',   name: 'Celsius' },
    fahrenheit: { symbol: '°F',   name: 'Fahrenheit' },
    kelvin:     { symbol: 'K',    name: 'Kelvin' },
  },
  pressure: {
    bar:  { symbol: 'bar',  name: 'Bar' },
    psi:  { symbol: 'psi',  name: 'PSI' },
    kpa:  { symbol: 'kPa',  name: 'Kilopascal' },
    mbar: { symbol: 'mbar', name: 'Millibar' },
  },
  electrical: {
    volt: { symbol: 'V',   name: 'Volt' },
    amp:  { symbol: 'A',   name: 'Ampere' },
    watt: { symbol: 'W',   name: 'Watt' },
    kw:   { symbol: 'kW',  name: 'Kilowatt' },
    kwh:  { symbol: 'kWh', name: 'Kilowatt-hour' },
    ohm:  { symbol: 'Ω',   name: 'Ohm' },
  },
  flow: {
    lps: { symbol: 'L/s',  name: 'Liters/sec' },
    m3h: { symbol: 'm³/h', name: 'Cubic meters/hr' },
    gpm: { symbol: 'GPM',  name: 'Gallons/min' },
  },
  frequency: {
    hz:  { symbol: 'Hz',  name: 'Hertz' },
    khz: { symbol: 'kHz', name: 'Kilohertz' },
    rpm: { symbol: 'RPM', name: 'RPM' },
  },
  percentage: {
    percent:    { symbol: '%', name: 'Percent (0–100)' },
    percentDec: { symbol: '%', name: 'Percent (0–1)', scale: 100 },
  },
  misc: {
    none: { symbol: '',    name: 'None' },
    db:   { symbol: 'dB',  name: 'Decibel' },
    ppm:  { symbol: 'ppm', name: 'Parts per million' },
    bool: { symbol: '',    name: 'Boolean (ON/OFF)', boolean: true },
  },
} as const;

export type UnitCategory = keyof typeof UNIT_REGISTRY;

export interface UnitConfig {
  category: string;
  detail: string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}
```

### `formatValue(value, unitConfig, enumMap)`

Pure function, no side effects.

**Resolution order:**
1. If `enumMap` is set → look up `String(Math.round(value))` in the map; if found, return the string directly (`"1"` → `"Running"`). If the key is not found, fall through to numeric formatting.
2. If no `unitConfig` → `value.toFixed(1)` (legacy fallback, no unit symbol)
3. Look up `category` + `detail` in registry; if not found → `value.toFixed(decimals ?? 1)`
4. If `boolean: true` → return `value ? 'ON' : 'OFF'`
5. Apply `scale` if present (e.g. `percentDec` × 100)
6. Return `` `${prefix ?? ''}${scaled.toFixed(decimals ?? 1)} ${symbol}${suffix ?? ''}`.trim() ``

## Server-Side Changes

### Binding API (`PUT /api/tags/[id]/binding`)
Add to Zod schema:

```ts
unitConfig: z.object({
  category: z.string().min(1),
  detail: z.string().min(1),
  decimals: z.number().int().min(0).max(6).optional(),
  prefix: z.string().max(20).optional(),
  suffix: z.string().max(20).optional(),
}).nullable().optional(),
enumMap: z.record(z.string(), z.string()).nullable().optional(),
```

Both fields are passed through to the `onConflictDoUpdate` set clause. No other server logic.

### Tag test endpoint (`POST /api/tags/test`)
No changes. Returns raw/transformed numeric value; client applies `formatValue()` for the preview.

### `BatchDbPoller`
No changes. Transform is already applied server-side; poller emits plain numeric values.

## Client-Side Changes

### `TagNode` (`src/app/displays/[slug]/canvas/nodes/TagNode.tsx`)
Replace manual formatting:
```ts
// before
`${num.toFixed(decimals)}${unit ? ` ${unit}` : ''}`
// after
formatValue(num, data.binding?.unitConfig ?? null, data.binding?.enumMap ?? null)
```

Error and stale paths unchanged.

### `TagConfigPanel` (extracted to `src/app/displays/[slug]/canvas/nodes/TagConfigPanel.tsx`)
`PropertyPanel.tsx` is 430 lines and the tag panel grows further in Phase 4. Extract `TagConfigPanel` to its own file.

New sections added to the tag panel:

**Unit config section** (replaces the plain "Unit" text input):
- Category dropdown — `Object.keys(UNIT_REGISTRY)`
- Detail dropdown — `Object.keys(UNIT_REGISTRY[category])`, resets on category change
- Decimals input (0–6) — hidden when `boolean: true`
- Prefix / suffix inputs — collapsed behind an "advanced" toggle
- Live preview: `"24.3 °C"` — calls `formatValue()` with the current live value or fallback `1000`

**Transform section** (extends existing expression input):
- Expression input unchanged
- Live preview beneath it: `raw 2430 → 24.30` — calls mathjs `evaluate(expression, { value: sampleValue })` client-side, debounced 200 ms, shows "invalid expression" on error

**Enum map section** (new):
- Shown when `enumMap` is already set (non-null), or when the designer clicks "Add enum map" toggle — available for any tag, not just boolean types
- Key-value pair rows (integer key + display string), add/remove buttons
- Same pattern as existing `ThresholdRow`

All existing binding fields (data source, table, filter, poll interval) and the Delete tag button are unchanged.

### `db-to-flow.ts`
- `TagRow`: remove `unit` and `decimalPlaces`; add `unitConfig` and `enumMap` to the binding shape
- `dbTagToNode`: passes `unitConfig` and `enumMap` through; removes `unit` and `decimalPlaces`

## Testing

### `tests/units.test.ts` — `formatValue()` unit tests
- Numeric with unit: `formatValue(2430, { category: 'temperature', detail: 'celsius', decimals: 1 })` → `"2430.0 °C"`
- Scale: `formatValue(0.75, { category: 'percentage', detail: 'percentDec' })` → `"75.0 %"`
- Boolean: `formatValue(1, { category: 'misc', detail: 'bool' })` → `"ON"`
- Enum map precedence: `formatValue(1, null, { "1": "Running" })` → `"Running"`
- Unknown category/detail falls back to `value.toFixed(1)`
- Null `unitConfig` falls back to `value.toFixed(1)`
- Prefix/suffix: `formatValue(24.3, { category: 'temperature', detail: 'celsius', decimals: 1, prefix: '~' })` → `"~24.3 °C"`

### `tests/api/tags-binding.test.ts` — extend existing suite
- `unitConfig` round-trips through PUT and is returned correctly
- `enumMap` round-trips correctly
- Invalid `unitConfig` shape (missing `category`) returns 400

### Not tested at E2E level
Live preview is UI-only. The value pipeline is covered by existing poller and WebSocket tests.

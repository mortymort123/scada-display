### Deep Dive 8: Unit System and Data Transformation (Grafana-Style)

Grafana's unit and transformation system is one of its best design choices. Raw data from sensors and gateways is almost never in the right format for display. A temperature sensor might publish `2430` meaning `24.30°C`. A flow meter might report liters per second when the operator thinks in cubic meters per hour. The display layer needs a clean, composable pipeline: **raw value → transform → unit format → display string**.

**Transformation pipeline (server-side):**

Transforms run on the server during value processing, before the value is sent to the browser. This ensures all viewers see the same transformed value, and the transform is debuggable in one place.

```ts
import { evaluate } from 'mathjs';

// Safe expression evaluator — only arithmetic, no variable access or function calls
// beyond the built-in math functions
function evaluateTransform(expression: string, rawValue: number): number {
  try {
    // 'value' is the only allowed variable
    const result = evaluate(expression, { value: rawValue });
    if (typeof result !== 'number' || !isFinite(result)) {
      throw new Error(`Transform produced non-numeric result: ${result}`);
    }
    return result;
  } catch (err) {
    console.error(`Transform error: expression="${expression}", value=${rawValue}`, err);
    return rawValue; // Fall back to raw value on error
  }
}

// Usage in the DB poller — applied after the query returns a raw value:
for (const row of result.rows) {
  let value = row.value;

  // Apply transform if configured
  if (tagInfo.transform?.expression && typeof value === 'number') {
    value = evaluateTransform(tagInfo.transform.expression, value);
  }

  this.tagValues.set(tagInfo.tagId, { value, timestamp: Date.now(), quality: 'good' });
  this.wsServer.broadcastTagUpdate(tagInfo.tagId, { value, timestamp: Date.now(), quality: 'good' });
}
```

**Common transform examples:**

| Raw value | Expression | Result | Use case |
|---|---|---|---|
| `2430` | `value * 0.01` | `24.30` | Register scaling (Modbus 16-bit → real) |
| `72.5` | `(value - 32) * 5 / 9` | `22.50` | Fahrenheit → Celsius |
| `0.015` | `value * 1000` | `15.0` | Liters/s → mL/s |
| `3600` | `value / 3600` | `1.0` | Seconds → hours |
| `1023` | `value / 1023 * 100` | `100.0` | 10-bit ADC → percentage |

**Unit configuration system (client-side):**

Unit formatting happens on the frontend. The server sends the numeric value; the client formats it for display based on the tag's `unit_config`. This mirrors Grafana's architecture where units are a visualization concern, not a data concern.

```ts
// Unit registry — extensible, similar to Grafana's unit categories
const UNIT_CATEGORIES = {
  temperature: {
    celsius:    { symbol: '°C', name: 'Celsius' },
    fahrenheit: { symbol: '°F', name: 'Fahrenheit' },
    kelvin:     { symbol: 'K',  name: 'Kelvin' },
  },
  pressure: {
    bar:  { symbol: 'bar', name: 'Bar' },
    psi:  { symbol: 'psi', name: 'PSI' },
    kpa:  { symbol: 'kPa', name: 'Kilopascal' },
    mbar: { symbol: 'mbar', name: 'Millibar' },
  },
  frequency: {
    hz:  { symbol: 'Hz',  name: 'Hertz' },
    khz: { symbol: 'kHz', name: 'Kilohertz' },
    rpm: { symbol: 'RPM', name: 'Revolutions/min' },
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
    lps: { symbol: 'L/s',   name: 'Liters/sec' },
    m3h: { symbol: 'm³/h',  name: 'Cubic meters/hr' },
    gpm: { symbol: 'GPM',   name: 'Gallons/min' },
  },
  percentage: {
    percent:    { symbol: '%',  name: 'Percent (0-100)' },
    percentDec: { symbol: '%',  name: 'Percent (0-1)', scale: 100 },
  },
  misc: {
    none: { symbol: '',   name: 'None' },
    db:   { symbol: 'dB', name: 'Decibel' },
    ppm:  { symbol: 'ppm', name: 'Parts per million' },
    bool: { symbol: '',   name: 'Boolean', formatter: (v) => v ? 'ON' : 'OFF' },
  },
};

function formatValue(value: number, unitConfig: UnitConfig): string {
  const decimals = unitConfig.decimals ?? 1;
  const category = UNIT_CATEGORIES[unitConfig.unit];
  if (!category) return value.toFixed(decimals);

  const unitDef = category[unitConfig.unit_detail];
  if (!unitDef) return value.toFixed(decimals);

  // Apply display scale if defined (e.g., percent 0-1 → multiply by 100)
  let displayValue = unitDef.scale ? value * unitDef.scale : value;

  // Custom formatter (e.g., boolean)
  if (unitDef.formatter) return unitDef.formatter(displayValue);

  // Standard numeric format
  const prefix = unitConfig.prefix || '';
  const suffix = unitConfig.suffix || '';
  return `${prefix}${displayValue.toFixed(decimals)} ${unitDef.symbol}${suffix}`;
}
```

**Designer UI for unit + transform configuration:**

```
┌─────────────────────────────────────────────┐
│  Display Configuration                      │
│                                             │
│  Transform (optional):                      │
│  ┌─────────────────────────────────────┐    │
│  │  value * 0.01                       │    │  ← math expression, 'value' = raw input
│  └─────────────────────────────────────┘    │
│  Preview: raw 2430 → transformed 24.30      │
│                                             │
│  Unit:                                      │
│  Category: [Temperature          ▾]         │
│  Unit:     [Celsius (°C)         ▾]         │
│  Decimals: [1   ▾]                          │
│                                             │
│  Preview: "24.3 °C"                         │
│                                             │
│  Thresholds:                                │
│  [0  ] — [50 ] ● Green                     │
│  [50 ] — [80 ] ● Yellow                    │
│  [80 ] — [∞  ] ● Red                       │
└─────────────────────────────────────────────┘
```

The live preview is critical — the designer types a transform expression and immediately sees what the output looks like with a sample value. No save-and-pray.

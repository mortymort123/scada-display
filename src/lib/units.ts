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

type RegistryEntry = {
  symbol: string;
  name: string;
  scale?: number;
  boolean?: boolean;
};

export function formatValue(
  value: number,
  unitConfig: UnitConfig | null,
  enumMap: Record<string, string> | null,
): string {
  if (enumMap) {
    const key = String(Math.round(value));
    if (key in enumMap) return enumMap[key];
  }

  if (!unitConfig) return value.toFixed(1);

  const categoryMap = (UNIT_REGISTRY as Record<string, Record<string, RegistryEntry>>)[unitConfig.category];
  if (!categoryMap) return value.toFixed(unitConfig.decimals ?? 1);

  const unitDef = categoryMap[unitConfig.detail];
  if (!unitDef) return value.toFixed(unitConfig.decimals ?? 1);

  if (unitDef.boolean) return value ? 'ON' : 'OFF';

  const scaled = unitDef.scale != null ? value * unitDef.scale : value;
  const decimals = unitConfig.decimals ?? 1;
  const prefix = unitConfig.prefix ?? '';
  const suffix = unitConfig.suffix ?? '';
  return `${prefix}${scaled.toFixed(decimals)} ${unitDef.symbol}${suffix}`.trim();
}

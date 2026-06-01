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

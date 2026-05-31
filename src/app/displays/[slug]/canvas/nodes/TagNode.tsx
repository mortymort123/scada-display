'use client';
import { memo, useEffect, useState } from 'react';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import { formatValue } from '@/lib/units';
import { formatAge } from '@/lib/format-age';

export function resolveThresholdColor(
  value: number,
  thresholds: TagNodeData['thresholds'],
): string | null {
  for (const t of thresholds) {
    if (value >= t.min && (t.max === null || value < t.max)) return t.color;
  }
  return null;
}

function TagNodeInner({ data }: { data: TagNodeData }) {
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
      else setAgeLabel('');
    }
    check();
    const id = setInterval(check, 5_000);
    return () => clearInterval(id);
  }, [data.liveTimestamp, data.maxAgeMinutes]);

  if (data.quality === 'error') {
    return (
      <div
        className="min-w-[100px] rounded border-2 bg-white px-2 py-1 text-xs shadow-sm select-none"
        style={{ borderColor: '#ef4444' }}
      >
        <div className="truncate text-gray-500">{data.label}</div>
        <div className="font-mono text-sm text-red-600">ERR</div>
      </div>
    );
  }

  if (isStale) {
    const staleValue = data.liveValue != null
      ? formatValue(Number(data.liveValue), data.binding?.unitConfig ?? null, data.binding?.enumMap ?? null)
      : '–';
    return (
      <div className="min-w-[100px] animate-pulse rounded border-2 border-dashed border-yellow-500 bg-white px-2 py-1 text-xs shadow-sm select-none opacity-50">
        <div className="truncate text-gray-500">{data.label}</div>
        <div className="flex items-center gap-1">
          <span className="font-mono text-sm text-gray-900">{staleValue}</span>
          <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3 text-yellow-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
        </div>
        <div className="text-[10px] text-yellow-600">{ageLabel}</div>
      </div>
    );
  }

  let displayValue = '–';
  let borderColor = '#6b7280';

  if (data.liveValue != null) {
    const num = Number(data.liveValue);
    if (Number.isNaN(num)) {
      displayValue = 'ERR';
      borderColor = '#ef4444';
    } else {
      displayValue = formatValue(
        num,
        data.binding?.unitConfig ?? null,
        data.binding?.enumMap ?? null,
      );
      const color = resolveThresholdColor(num, data.thresholds ?? []);
      if (color) borderColor = color;
    }
  }

  return (
    <div
      className="min-w-[100px] rounded border-2 bg-white px-2 py-1 text-xs shadow-sm select-none"
      style={{ borderColor }}
    >
      <div className="truncate text-gray-500">{data.label}</div>
      <div className="font-mono text-sm text-gray-900">{displayValue}</div>
    </div>
  );
}

export const TagNode = memo(TagNodeInner);

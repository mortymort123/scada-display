'use client';
import { memo } from 'react';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';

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
  let displayValue = '–';
  let borderColor = '#6b7280';

  if (data.liveValue != null) {
    const num = Number(data.liveValue);
    if (Number.isNaN(num)) {
      displayValue = 'ERR';
      borderColor = '#ef4444';
    } else {
      const unitConfig = data.binding?.unitConfig;
      const decimals = unitConfig?.decimals ?? 1;
      const suffix = unitConfig?.suffix ?? '';
      displayValue = `${num.toFixed(decimals)}${suffix ? ` ${suffix}` : ''}`;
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

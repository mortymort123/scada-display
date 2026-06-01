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

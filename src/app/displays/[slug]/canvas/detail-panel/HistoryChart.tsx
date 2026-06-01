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

interface Props {
  data: HistoryPoint[] | null;
  stats: HistoryStats | null;
  isLoading: boolean;
  thresholds: Array<{ min: number; max: number | null; color: string }>;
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
            formatter={(v) => [`${fmt(v as number | null | undefined)} ${unit ?? ''}`, 'Value']}
            labelFormatter={(l) => new Date(String(l)).toLocaleString()}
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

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

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && activeTagId) closePanel();
    }
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [activeTagId, closePanel]);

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

      {/* Body — only render content when panel is open */}
      {activeTagId && (
        <>
          <CurrentValueCard
            liveValue={activeTagData?.liveValue}
            thresholds={activeTagData?.thresholds ?? []}
            unitConfig={activeTagData?.binding?.unitConfig ?? null}
            enumMap={activeTagData?.binding?.enumMap ?? null}
          />
          <TimeRangeSelector value={timeWindow} onChange={setWindow} />
          <HistoryChart
            data={historyData}
            stats={stats}
            isLoading={isLoading}
            thresholds={activeTagData?.thresholds ?? []}
            error={error}
          />
        </>
      )}
    </div>
  );
}

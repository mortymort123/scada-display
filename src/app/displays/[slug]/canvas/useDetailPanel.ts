'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import type { Socket } from 'socket.io-client';
import type { TimeWindow } from '@/lib/history-query';

export type { TimeWindow };

export interface HistoryPoint {
  bucket: string;
  value: number;
  minValue: number;
  maxValue: number;
}

export interface HistoryStats {
  min: number;
  max: number;
  avg: number;
  stddev: number;
}

export interface UseDetailPanelReturn {
  activeTagId: string | null;
  window: TimeWindow;
  historyData: HistoryPoint[] | null;
  stats: HistoryStats | null;
  isLoading: boolean;
  error: string | null;
  openPanel: (tagId: string) => void;
  closePanel: () => void;
  setWindow: (w: TimeWindow) => void;
}

export function useDetailPanel(
  socketRef: React.RefObject<Socket | null>,
): UseDetailPanelReturn {
  const [activeTagId, setActiveTagId] = useState<string | null>(null);
  const [win, setWin] = useState<TimeWindow>('24h');
  const [historyData, setHistoryData] = useState<HistoryPoint[] | null>(null);
  const [stats, setStats] = useState<HistoryStats | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeTagIdRef = useRef<string | null>(null);
  activeTagIdRef.current = activeTagId;

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return;

    function onDetailHistory({
      tagId,
      data,
      stats: s,
    }: {
      tagId: string;
      data: HistoryPoint[];
      stats: HistoryStats;
    }) {
      if (tagId !== activeTagIdRef.current) return;
      setHistoryData(data);
      setStats(s);
      setIsLoading(false);
      setError(null);
    }

    function onDetailError({ tagId, error: e }: { tagId: string; error: string }) {
      if (tagId !== activeTagIdRef.current) return;
      setError(e);
      setIsLoading(false);
    }

    socket.on('detail_history', onDetailHistory);
    socket.on('detail_error', onDetailError);
    return () => {
      socket.off('detail_history', onDetailHistory);
      socket.off('detail_error', onDetailError);
    };
  }, [socketRef]);

  const openPanel = useCallback(
    (tagId: string) => {
      const socket = socketRef.current;
      if (!socket) return;
      const prev = activeTagIdRef.current;
      if (prev && prev !== tagId) socket.emit('close_detail', { tagId: prev });
      setActiveTagId(tagId);
      setWin('24h');
      setHistoryData(null);
      setStats(null);
      setError(null);
      setIsLoading(true);
      socket.emit('open_detail', { tagId, window: '24h' });
    },
    [socketRef],
  );

  const closePanel = useCallback(() => {
    const socket = socketRef.current;
    const tagId = activeTagIdRef.current;
    if (tagId && socket) socket.emit('close_detail', { tagId });
    setActiveTagId(null);
    setHistoryData(null);
    setStats(null);
    setError(null);
    setIsLoading(false);
  }, [socketRef]);

  const setWindow = useCallback(
    (w: TimeWindow) => {
      const socket = socketRef.current;
      const tagId = activeTagIdRef.current;
      if (!tagId || !socket) return;
      setWin(w);
      setHistoryData(null);
      setStats(null);
      setIsLoading(true);
      socket.emit('open_detail', { tagId, window: w });
    },
    [socketRef],
  );

  return { activeTagId, window: win, historyData, stats, isLoading, error, openPanel, closePanel, setWindow };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Node, Edge } from '@xyflow/react';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const BACKGROUND_NODE_ID = '__background__';
const DEBOUNCE_MS = 1000;

export function useCanvasSave(
  displayId: string,
  canvasWidth: number,
  canvasHeight: number,
) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(
    async (nodes: Node[], edges: Edge[]) => {
      const elementNodes = nodes.filter(
        (n) => n.id !== BACKGROUND_NODE_ID && n.type !== 'tag',
      );
      const elements = elementNodes.map((n) => nodeToDbElement(n, canvasWidth, canvasHeight));
      const connectors = edges.map((e) => edgeToDbConnector(e));

      setSaveStatus('saving');
      try {
        const res = await fetch(`/api/displays/${displayId}/elements`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ elements, connectors }),
        });
        setSaveStatus(res.ok ? 'saved' : 'error');
      } catch {
        setSaveStatus('error');
      }
    },
    [displayId, canvasWidth, canvasHeight],
  );

  const scheduleSave = useCallback(
    (nodes: Node[], edges: Edge[]) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => save(nodes, edges), DEBOUNCE_MS);
    },
    [save],
  );

  useEffect(() => {
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

  return { saveStatus, scheduleSave };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Node, Edge } from '@xyflow/react';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';
import type { ElementNodeData } from '@/lib/canvas/db-to-flow';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const BACKGROUND_NODE_ID = '__background__';
const DEBOUNCE_MS = 1000;

export function useCanvasSave(
  displayId: string,
  diagramWidth: number,
  diagramHeight: number,
) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(
    async (nodes: Node[], edges: Edge[]) => {
      const shapeNodes = nodes.filter((n) => n.id !== BACKGROUND_NODE_ID);
      const elements = shapeNodes.map((n) =>
        nodeToDbElement(n as Node<ElementNodeData>, diagramWidth, diagramHeight),
      );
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
    [displayId, diagramWidth, diagramHeight],
  );

  const scheduleSave = useCallback(
    (nodes: Node[], edges: Edge[]) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => save(nodes, edges), DEBOUNCE_MS);
    },
    [save],
  );

  // Clear pending timer on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { saveStatus, scheduleSave };
}

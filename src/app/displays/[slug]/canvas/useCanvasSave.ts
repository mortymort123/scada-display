import { useCallback, useState } from 'react';
import type { Node, Edge } from '@xyflow/react';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const BACKGROUND_NODE_ID = '__background__';

export function useCanvasSave(
  displayId: string,
  canvasWidth: number,
  canvasHeight: number,
) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');

  const save = useCallback(
    async (nodes: Node[], edges: Edge[]): Promise<boolean> => {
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
        return res.ok;
      } catch {
        setSaveStatus('error');
        return false;
      }
    },
    [displayId, canvasWidth, canvasHeight],
  );

  return { saveStatus, save };
}

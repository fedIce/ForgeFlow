import { useEffect, useRef, useState } from 'react';
import type { CanvasDocument } from '@flowforge/canvas-core';
import { saveDraft } from '../api';

export type AutoSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export function useAutoSaveDraft(
  workflowId: string,
  canvas: CanvasDocument,
  options?: { enabled?: boolean; delayMs?: number }
): AutoSaveState {
  const enabled = options?.enabled ?? true;
  const delayMs = options?.delayMs ?? 1500;
  const [state, setState] = useState<AutoSaveState>('idle');
  const hydratedRef = useRef(false);
  const lastSavedRef = useRef<string>('');

  useEffect(() => {
    hydratedRef.current = false;
    lastSavedRef.current = '';
    setState('idle');
  }, [workflowId]);

  useEffect(() => {
    if (!enabled) return;

    const serialized = JSON.stringify(canvas);
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      lastSavedRef.current = serialized;
      return;
    }

    if (serialized === lastSavedRef.current) return;

    setState('pending');
    const timer = setTimeout(() => {
      setState('saving');
      void saveDraft(workflowId, canvas)
        .then(() => {
          lastSavedRef.current = serialized;
          setState('saved');
        })
        .catch(() => {
          setState('error');
        });
    }, delayMs);

    return () => clearTimeout(timer);
  }, [canvas, workflowId, enabled, delayMs]);

  return state;
}

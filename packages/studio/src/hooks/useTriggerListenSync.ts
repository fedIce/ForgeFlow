import { useEffect } from 'react';
import { fetchTriggerListen } from '../api';
import type { CanvasStoreApi } from '../store/canvasStore';

/** Restores and keeps Studio trigger-listen UI aligned with server-side listen sessions. */
export function useTriggerListenSync(
  store: CanvasStoreApi,
  workflowId: string,
  workflowPublished: boolean,
  enabled: boolean
) {
  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    const syncFromServer = async () => {
      try {
        const status = await fetchTriggerListen(workflowId);
        if (cancelled) return;

        const serverSessions = status.sessions ?? [];
        const local = store.getState().triggerListenSessions;
        const serverIds = new Set(serverSessions.map((session) => session.nodeId));

        if (serverSessions.length === 0) {
          if (Object.keys(local).length > 0) {
            store.getState().stopTriggerListen();
          }
          return;
        }

        for (const session of serverSessions) {
          const published = session.published ?? workflowPublished;
          if (!local[session.nodeId]) {
            store.getState().beginTriggerListen(session.nodeId, published);
            continue;
          }
          if (local[session.nodeId]?.published !== published) {
            store.getState().setTriggerListenPublished(published, session.nodeId);
          }
        }

        for (const nodeId of Object.keys(local)) {
          if (!serverIds.has(nodeId)) {
            store.getState().stopTriggerListen(nodeId);
          }
        }
      } catch {
        // API unavailable — keep local state until the next sync attempt.
      }
    };

    void syncFromServer();
    const interval = window.setInterval(() => {
      void syncFromServer();
    }, 5000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [enabled, store, workflowId, workflowPublished]);
}

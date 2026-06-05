import type { Express, Request, Response } from 'express';
import type { TriggerListenStore } from './trigger-listen-store.js';

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

function serializeSessions(sessions: ReturnType<TriggerListenStore['list']>) {
  return sessions.map((session) => ({
    nodeId: session.nodeId,
    published: session.published,
    startedAt: session.startedAt,
  }));
}

function listenResponse(sessions: ReturnType<TriggerListenStore['list']>) {
  const serialized = serializeSessions(sessions);
  return {
    listening: serialized.length > 0,
    sessions: serialized,
    ...(serialized.length === 1
      ? {
          nodeId: serialized[0]!.nodeId,
          published: serialized[0]!.published,
          startedAt: serialized[0]!.startedAt,
        }
      : {}),
  };
}

export interface TriggerListenRouterDeps {
  triggerListenStore: TriggerListenStore;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}

/** Register trigger-listen routes on the main app (not a sub-router) so they always match. */
export function registerTriggerListenRoutes(app: Express, deps: TriggerListenRouterDeps): void {
  app.get('/api/workflows/:id/trigger-listen', deps.requireAuth, (req: Request, res: Response) => {
    const workflowId = paramId(req.params.id);
    const sessions = deps.triggerListenStore.list(workflowId);
    res.json(listenResponse(sessions));
  });

  app.put(
    '/api/workflows/:id/nodes/:nodeId/trigger-listen',
    deps.requireAuth,
    (req: Request, res: Response) => {
      const workflowId = paramId(req.params.id);
      const nodeId = paramId(req.params.nodeId);
      const published = Boolean(req.body?.published);

      const session = deps.triggerListenStore.start(workflowId, nodeId, published);
      const sessions = deps.triggerListenStore.list(workflowId);
      res.json({
        ...listenResponse(sessions),
        session: {
          nodeId: session.nodeId,
          published: session.published,
          startedAt: session.startedAt,
        },
      });
    }
  );

  app.delete(
    '/api/workflows/:id/nodes/:nodeId/trigger-listen',
    deps.requireAuth,
    (req: Request, res: Response) => {
      const workflowId = paramId(req.params.id);
      const nodeId = paramId(req.params.nodeId);
      deps.triggerListenStore.stopNode(workflowId, nodeId);
      const sessions = deps.triggerListenStore.list(workflowId);
      res.json(listenResponse(sessions));
    }
  );

  app.delete('/api/workflows/:id/trigger-listen', deps.requireAuth, (req: Request, res: Response) => {
    const workflowId = paramId(req.params.id);
    deps.triggerListenStore.stop(workflowId);
    res.json({ listening: false, sessions: [] });
  });
}

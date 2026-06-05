import { Router, type Request, type Response } from 'express';
import {
  buildCallLogSessionKey,
  executeCallLogOperation,
  sharedCallLogStore,
  type CallLogNote,
} from '@flowforge/agent-runtime';

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

export function createCallLogRouter(options: {
  tenantId: string;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}): Router {
  const router = Router();

  router.get('/:id/call-log', options.requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const sessionId = String(req.query.sessionId ?? '').trim();
      if (!sessionId) {
        res.status(400).json({ error: 'sessionId query parameter is required' });
        return;
      }

      const tenantId = req.auth?.tenantId ?? options.tenantId;
      const sessionKey = buildCallLogSessionKey(tenantId, workflowId, sessionId);
      const notes = await sharedCallLogStore.list(sessionKey);
      const summary = await sharedCallLogStore.summary(sessionKey);

      res.json({
        sessionId,
        sessionKey,
        notes,
        summary: summary || 'No notes recorded yet for this call.',
        count: notes.length,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/:id/call-log', options.requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const { sessionId, operation, note, noteId, field, value } = req.body as {
        sessionId?: string;
        operation?: string;
        note?: string;
        noteId?: string;
        field?: string;
        value?: string;
      };

      const resolvedSessionId = String(sessionId ?? '').trim();
      if (!resolvedSessionId) {
        res.status(400).json({ error: 'sessionId is required' });
        return;
      }

      const tenantId = req.auth?.tenantId ?? options.tenantId;
      const sessionKey = buildCallLogSessionKey(tenantId, workflowId, resolvedSessionId);
      const result = await executeCallLogOperation(sharedCallLogStore, sessionKey, {
        operation: String(operation ?? 'list'),
        note,
        noteId,
        field,
        value,
      });

      res.json({
        sessionId: resolvedSessionId,
        sessionKey,
        ...result,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export type { CallLogNote };

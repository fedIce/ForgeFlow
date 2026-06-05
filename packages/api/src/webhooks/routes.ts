import { Router, type Request, type Response } from 'express';
import { handleWebhookRequest, type EngineExecutor } from '@flowforge/ingress';
import type { WebhookTestCaptureStore } from '../webhooks/test-capture-store.js';

type WorkflowStoreLike = {
  getTenantIdForWorkflow?: (workflowId: string) => Promise<string | null>;
  getDraft: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ script: import('@flowforge/contracts').WorkflowScript; layout: Record<string, unknown> } | null>;
  getActiveVersion: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ versionId: string; script: import('@flowforge/contracts').WorkflowScript } | null>;
  meta?: Map<string, { id: string }>;
};

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

function toHttpLikeRequest(req: Request) {
  return {
    method: req.method,
    headers: req.headers as Record<string, string | string[] | undefined>,
    query: req.query as Record<string, unknown>,
    body: req.body,
    path: req.path,
  };
}

export interface WebhookRouterDeps {
  workflowStore: WorkflowStoreLike;
  testCapture: WebhookTestCaptureStore;
  executor: EngineExecutor;
  defaultTenantId: string;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}

export function createWebhookRouter(deps: WebhookRouterDeps): Router {
  const router = Router({ mergeParams: true });

  router.all('/*', async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.workflowId);
      const mode = req.baseUrl.includes('/hooks/test') ? 'test' : 'production';

      const result = await handleWebhookRequest({
        mode,
        workflowId,
        req: toHttpLikeRequest(req),
        workflowStore: deps.workflowStore,
        defaultTenantId: deps.defaultTenantId,
        executor: deps.executor,
        testCapture: deps.testCapture,
      });

      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export function createWebhookWaitRouter(deps: {
  testCapture: WebhookTestCaptureStore;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}): Router {
  const router = Router();

  router.get(
    '/:id/nodes/:nodeId/webhook/wait',
    deps.requireAuth,
    async (req: Request, res: Response) => {
      try {
        const workflowId = paramId(req.params.id);
        const nodeId = paramId(req.params.nodeId);
        const timeoutMs = Math.min(Math.max(Number(req.query.timeout) || 60_000, 1_000), 120_000);

        const event = await deps.testCapture.waitForEvent(workflowId, nodeId, timeoutMs);
        if (!event) {
          res.status(204).end();
          return;
        }

        res.json({
          nodeId: event.nodeId,
          method: event.method,
          payload: event.payload,
          output: event.output,
          receivedAt: event.receivedAt,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  return router;
}

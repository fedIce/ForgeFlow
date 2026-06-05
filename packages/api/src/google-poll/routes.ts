import { Router, type Request, type Response } from 'express';
import { canvasToPersistedPair, type CanvasDocument } from '@flowforge/canvas-core';
import type { CredentialStore } from '@flowforge/plugin-sdk';
import type { GooglePollCursorStore } from './google-poll-cursor-store.js';
import { waitForGooglePollEvent } from './google-poll-service.js';

type WorkflowStoreLike = {
  getDraft: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ script: import('@flowforge/contracts').WorkflowScript; layout: Record<string, unknown> } | null>;
};

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

function tenantId(req: Request, fallback: string): string {
  return req.auth?.tenantId ?? fallback;
}

export function createGooglePollWaitRouter(deps: {
  workflowStore: WorkflowStoreLike;
  credentialStore: CredentialStore;
  cursorStore: GooglePollCursorStore;
  defaultTenantId: string;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}): Router {
  const router = Router();

  router.get(
    '/:id/nodes/:nodeId/google-poll/wait',
    deps.requireAuth,
    async (req: Request, res: Response) => {
      try {
        const workflowId = paramId(req.params.id);
        const nodeId = paramId(req.params.nodeId);
        const timeoutMs = Math.min(Math.max(Number(req.query.timeout) || 60_000, 1_000), 120_000);
        const tid = tenantId(req, deps.defaultTenantId);

        const draft = await deps.workflowStore.getDraft(tid, workflowId);
        if (!draft) {
          res.status(404).json({ error: 'Draft workflow not found' });
          return;
        }

        const node = draft.script.nodes.find((entry) => entry.id === nodeId);
        if (!node) {
          res.status(404).json({ error: 'Node not found' });
          return;
        }

        if (node.type !== 'trigger.gmail.inbound' && node.type !== 'trigger.google.sheets') {
          res.status(400).json({ error: 'Node is not a Google poll trigger' });
          return;
        }

        const output = await waitForGooglePollEvent({
          tenantId: tid,
          workflowId,
          nodeId,
          nodeType: node.type,
          config: node.config ?? {},
          credentialStore: deps.credentialStore,
          cursorStore: deps.cursorStore,
          timeoutMs,
        });

        if (!output) {
          res.status(204).end();
          return;
        }

        res.json({
          nodeId,
          method: 'POLL',
          payload: output,
          output,
          receivedAt: new Date().toISOString(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  return router;
}

export function resolveGoogleTriggerNodeConfig(
  canvas: CanvasDocument,
  nodeId: string
): { nodeType: string; config: Record<string, unknown> } | null {
  const { script } = canvasToPersistedPair(canvas);
  const node = script.nodes.find((entry) => entry.id === nodeId);
  if (!node) return null;
  if (node.type !== 'trigger.gmail.inbound' && node.type !== 'trigger.google.sheets') {
    return null;
  }
  return { nodeType: node.type, config: node.config ?? {} };
}

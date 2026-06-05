import type { Express, Request, Response } from 'express';
import {
  buildWhatsAppWebSessionKey,
  type WhatsAppWebSessionManager,
} from '@flowforge/whatsapp-web';
import type { WorkflowScript } from '@flowforge/contracts';

type WorkflowStoreLike = {
  getDraft: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ script: WorkflowScript; layout: Record<string, unknown> } | null>;
  getActiveVersion: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ versionId: string; script: WorkflowScript } | null>;
};

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

function tenantId(req: Request, fallback: string): string {
  return req.auth?.tenantId ?? fallback;
}

function isWebModeWhatsAppNode(node: { type: string; config?: Record<string, unknown> }): boolean {
  if (node.type !== 'trigger.whatsapp') return false;
  return String(node.config?.connectionMode ?? 'meta') === 'web';
}

/** Registers WhatsApp Web QR routes on the main Express app (same pattern as simulate-provider). */
export function registerWhatsAppWebRoutes(
  app: Express,
  deps: {
    workflowStore: WorkflowStoreLike;
    manager: WhatsAppWebSessionManager;
    defaultTenantId: string;
    requireAuth: (req: Request, res: Response, next: () => void) => void;
  }
): void {
  app.post(
    '/api/workflows/:id/nodes/:nodeId/whatsapp-web/connect',
    deps.requireAuth,
    async (req: Request, res: Response) => {
      try {
        const workflowId = paramId(req.params.id);
        const nodeId = paramId(req.params.nodeId);
        const tid = tenantId(req, deps.defaultTenantId);

        const draft = await deps.workflowStore.getDraft(tid, workflowId);
        if (!draft) {
          res.status(404).json({ error: 'Draft workflow not found' });
          return;
        }

        const node = draft.script.nodes.find((entry) => entry.id === nodeId);
        if (!node) {
          res.status(404).json({ error: 'Node not found in draft workflow' });
          return;
        }
        if (node.type !== 'trigger.whatsapp') {
          res.status(400).json({ error: 'Node is not a WhatsApp trigger' });
          return;
        }
        if (!isWebModeWhatsAppNode(node)) {
          res.status(400).json({
            error:
              'WhatsApp trigger is not in Web (QR) mode. Set Connection mode to "WhatsApp Web (QR login)" and connect again.',
          });
          return;
        }

        const active = await deps.workflowStore.getActiveVersion(tid, workflowId);
        const publishedNode = active?.script.nodes.find((entry) => entry.id === nodeId);
        const published = Boolean(publishedNode && isWebModeWhatsAppNode(publishedNode));

        const resetAuth = Boolean((req.body as { resetAuth?: boolean } | undefined)?.resetAuth);
        const status = await deps.manager.connect(
          {
            tenantId: tid,
            workflowId,
            nodeId,
            published,
          },
          { resetAuth }
        );

        res.json(status);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.get(
    '/api/workflows/:id/nodes/:nodeId/whatsapp-web/status',
    deps.requireAuth,
    async (req: Request, res: Response) => {
      try {
        const workflowId = paramId(req.params.id);
        const nodeId = paramId(req.params.nodeId);
        const tid = tenantId(req, deps.defaultTenantId);
        const sessionKey = buildWhatsAppWebSessionKey({ tenantId: tid, workflowId, nodeId });
        res.json(deps.manager.getStatus(sessionKey));
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.delete(
    '/api/workflows/:id/nodes/:nodeId/whatsapp-web/disconnect',
    deps.requireAuth,
    async (req: Request, res: Response) => {
      try {
        const workflowId = paramId(req.params.id);
        const nodeId = paramId(req.params.nodeId);
        const tid = tenantId(req, deps.defaultTenantId);
        const sessionKey = buildWhatsAppWebSessionKey({ tenantId: tid, workflowId, nodeId });
        await deps.manager.disconnect(sessionKey);
        res.json({ ok: true, sessionKey, status: 'idle' });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/workflows/:id/nodes/:nodeId/whatsapp-web/send-reply',
    deps.requireAuth,
    async (req: Request, res: Response) => {
      try {
        const workflowId = paramId(req.params.id);
        const nodeId = paramId(req.params.nodeId);
        const tid = tenantId(req, deps.defaultTenantId);
        const { to, message } = req.body as { to?: string; message?: string };

        const draft = await deps.workflowStore.getDraft(tid, workflowId);
        if (!draft) {
          res.status(404).json({ error: 'Draft workflow not found' });
          return;
        }

        const node = draft.script.nodes.find((entry) => entry.id === nodeId);
        if (!node || node.type !== 'trigger.whatsapp') {
          res.status(400).json({ error: 'Node is not a WhatsApp trigger' });
          return;
        }
        if (!isWebModeWhatsAppNode(node)) {
          res.status(400).json({ error: 'WhatsApp trigger is not in Web (QR) mode' });
          return;
        }

        const recipient = String(to ?? '').trim();
        const text = String(message ?? '').trim();
        if (!recipient) {
          res.status(400).json({ error: 'Recipient (to) is required' });
          return;
        }
        if (!text) {
          res.status(400).json({ error: 'Message text is required' });
          return;
        }

        const sessionKey = buildWhatsAppWebSessionKey({ tenantId: tid, workflowId, nodeId });
        const result = await deps.manager.sendTextMessage(sessionKey, recipient, text);
        res.json({ ok: true, sessionKey, messageId: result.messageId });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );
}

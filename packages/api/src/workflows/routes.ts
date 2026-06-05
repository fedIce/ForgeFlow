import { Router, type Request, type Response } from 'express';
import type { ChannelRegistry, ProviderBindingRegistry } from '@flowforge/ingress';
import type { TriggerListenStore } from '../trigger-listen/trigger-listen-store.js';
import type { GooglePollCursorStore } from '../google-poll/google-poll-cursor-store.js';

type WorkflowStoreLike = {
  getWorkflowMeta: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ id: string; name: string; description?: string; status: string } | null>;
  deleteWorkflow: (tenantId: string, workflowId: string) => Promise<boolean>;
};

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

export function createWorkflowManagementRouter(deps: {
  workflowStore: WorkflowStoreLike;
  triggerListenStore: TriggerListenStore;
  googlePollCursorStore: GooglePollCursorStore;
  channelRegistry: ChannelRegistry;
  bindingRegistry: ProviderBindingRegistry;
  tenantId: string;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}): Router {
  const router = Router();

  router.delete('/:id', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const tid = req.auth?.tenantId ?? deps.tenantId;
      const meta = await deps.workflowStore.getWorkflowMeta(tid, workflowId);
      if (!meta) {
        res.status(404).json({ error: 'Workflow not found' });
        return;
      }

      deps.triggerListenStore.stop(workflowId);
      deps.googlePollCursorStore.clearWorkflow(workflowId);
      await deps.channelRegistry.removeByWorkflow(tid, workflowId);
      await deps.bindingRegistry.removeByWorkflow(tid, workflowId);

      const deleted = await deps.workflowStore.deleteWorkflow(tid, workflowId);
      if (!deleted) {
        res.status(404).json({ error: 'Workflow not found' });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

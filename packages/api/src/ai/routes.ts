import { Router, type Request, type Response } from 'express';
import { createCompiler, type CompilerMode } from '@flowforge/ai';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import type { WorkflowScript } from '@flowforge/contracts';
import { requireAuth } from '../auth/middleware.js';

export interface AiRouterDeps {
  listManifests: (tenantId: string) => Promise<PluginManifest[]>;
  getCurrentScript: (
    tenantId: string,
    workflowId: string
  ) => Promise<WorkflowScript | null>;
}

export function createAiRouter(deps: AiRouterDeps): Router {
  const router = Router();
  const compiler = createCompiler(process.env.AI_COMPILER);

  router.post('/compile', requireAuth, async (req: Request, res: Response) => {
    try {
      const { prompt, workflowId, mode, workflowName } = req.body as {
        prompt?: string;
        workflowId?: string;
        mode?: CompilerMode;
        workflowName?: string;
      };

      if (!prompt?.trim()) {
        res.status(400).json({ error: 'Prompt is required' });
        return;
      }
      if (!workflowId?.trim()) {
        res.status(400).json({ error: 'workflowId is required' });
        return;
      }

      const tenantId = req.auth!.tenantId;
      const compileMode: CompilerMode = mode === 'patch' ? 'patch' : 'replace';
      const manifests = await deps.listManifests(tenantId);
      const currentScript =
        compileMode === 'patch'
          ? await deps.getCurrentScript(tenantId, workflowId.trim())
          : null;

      const result = await compiler.compile({
        prompt: prompt.trim(),
        workflowId: workflowId.trim(),
        workflowName,
        tenantId,
        mode: compileMode,
        manifests,
        currentScript,
      });

      if (!result.ok) {
        res.status(400).json({
          error: result.error,
          ...(result.suggestions ? { suggestions: result.suggestions } : {}),
        });
        return;
      }

      res.json({
        script: result.script,
        explanation: result.explanation,
        matchedPlugins: result.matchedPlugins,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

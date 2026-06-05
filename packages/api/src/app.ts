import { randomUUID } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express, type Request, type Response } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import {
  contractValidator,
  validateWorkflowGraphIntegrity,
  type NormalizedEventEnvelope,
} from '@flowforge/contracts';
import {
  autoLayout,
  canvasToPersistedPair,
  validateAgentGraph,
  normalizeCanvasAttachmentEdges,
  type CanvasDocument,
  type CanvasLayoutSnapshot,
} from '@flowforge/canvas-core';
import { ExecutionEngine } from '@flowforge/engine';
import {
  InMemoryChannelRegistry,
  InMemoryProviderBindingRegistry,
  InMemoryRateLimiter,
  InMemoryVoiceSessionStore,
  syncPublishedIngress,
  type ChannelRegistry,
  type ManifestLookup,
  type ProviderBindingRegistry,
  type RateLimiter,
  type VoiceSessionStore,
} from '@flowforge/ingress';
import { CompositeNodeExecutor, InMemoryCredentialStore, InMemoryPluginCatalogStore, type CredentialStore } from '@flowforge/plugin-sdk';
import { createBuiltinRegistry } from '@flowforge/plugins';
import {
  InMemoryRunHistoryStore,
  InMemoryRuntimeContextStore,
  InMemoryWorkflowStore,
  TelemetryFlushWorker,
  type PostgresWorkflowStore,
} from '@flowforge/storage';
import { executeSingleNode } from './execute-node.js';
import { canvasFromPersisted, prepareCanvasForExecution } from './workflow-resolution.js';
import { createAuthRouter } from './auth/routes.js';
import { createAiRouter } from './ai/routes.js';
import { InMemoryAuthStore, type AuthStore } from './auth/store.js';
import { requireAuth } from './auth/middleware.js';
import { WebhookTestCaptureStore } from './webhooks/test-capture-store.js';
import { createWebhookRouter, createWebhookWaitRouter } from './webhooks/routes.js';
import {
  createDynamicIngressCors,
  createIngressRouter,
  createWidgetConfigRouter,
  createWorkflowWidgetRouter,
} from './ingress/routes.js';
import { createCredentialReader } from './ingress/credential-reader.js';
import { simulateProviderTrigger } from './ingress/simulate-provider.js';
import { simulateChatTrigger, resolveChatTriggerNode } from './ingress/simulate-chat.js';
import { createCredentialsRouter } from './credentials/routes.js';
import { createGoogleWorkspaceOAuthRouter } from './oauth/routes.js';
import { createGoogleWorkspaceRouter } from './google/routes.js';
import { createGeminiRouter } from './gemini/routes.js';
import { createCallLogRouter } from './call-log/routes.js';
import { TriggerListenStore } from './trigger-listen/trigger-listen-store.js';
import { registerTriggerListenRoutes } from './trigger-listen/routes.js';
import { GooglePollCursorStore } from './google-poll/google-poll-cursor-store.js';
import { createGooglePollWaitRouter } from './google-poll/routes.js';
import { createWorkflowManagementRouter } from './workflows/routes.js';
import { extractAgentReplyFromRunSteps } from './lib/extract-agent-reply.js';
import { WhatsAppWebSessionManager } from '@flowforge/whatsapp-web';
import {
  createWhatsAppWebInboundHandler,
  restoreWhatsAppWebSessions,
  syncPublishedWhatsAppWebSessions,
} from './whatsapp-web/dispatch.js';
import { registerWhatsAppWebRoutes } from './whatsapp-web/routes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const widgetBookingPath = join(__dirname, '../../widget-booking/dist/widget-booking.js');
const repoRoot = resolve(__dirname, '../../..');

function resolveWhatsAppWebDataRoot(): string {
  const dataDir =
    process.env.WHATSAPP_WEB_DATA_DIR ??
    process.env.FLOWFORGE_DATA_DIR ??
    resolve(repoRoot, 'data');
  return join(dataDir, 'whatsapp-web');
}

export const DEFAULT_TENANT_ID = '660e8400-e29b-41d4-a716-446655440000';
export const DEV_USER_EMAIL = 'dev@flowforge.local';
export const DEV_USER_PASSWORD = 'password';

type ShelfPlugin = {
  pluginId: string;
  version: string;
  manifest: import('@flowforge/plugin-sdk').PluginManifest;
  source: 'builtin' | 'catalog';
  publisher?: string;
  publishedAt?: string;
};

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

function tenantId(req: Request, fallback: string): string {
  return req.auth?.tenantId ?? fallback;
}

export interface ApiContext {
  workflowStore: InMemoryWorkflowStore | PostgresWorkflowStore;
  historyStore: InMemoryRunHistoryStore;
  runtimeStore: InMemoryRuntimeContextStore;
  engine: ExecutionEngine;
  catalogStore: InMemoryPluginCatalogStore;
  authStore: AuthStore;
  tenantId: string;
  webhookTestCapture: WebhookTestCaptureStore;
  channelRegistry: ChannelRegistry;
  bindingRegistry: ProviderBindingRegistry;
  credentialStore: CredentialStore;
  ingressRateLimiter: RateLimiter;
  voiceSessionStore: VoiceSessionStore;
  triggerListenStore: TriggerListenStore;
  googlePollCursorStore: GooglePollCursorStore;
  whatsappWebSessionManager: WhatsAppWebSessionManager;
}

export function createApiContext(options?: {
  workflowStore?: InMemoryWorkflowStore | PostgresWorkflowStore;
  authStore?: AuthStore;
  tenantId?: string;
  seedDevUser?: boolean;
  channelRegistry?: ChannelRegistry;
  bindingRegistry?: ProviderBindingRegistry;
  credentialStore?: CredentialStore;
  ingressRateLimiter?: RateLimiter;
  whatsappWebSessionManager?: WhatsAppWebSessionManager;
}): ApiContext {
  const workflowStore = options?.workflowStore ?? new InMemoryWorkflowStore();
  const authStore = options?.authStore ?? new InMemoryAuthStore();
  const channelRegistry = options?.channelRegistry ?? new InMemoryChannelRegistry();
  const bindingRegistry =
    options?.bindingRegistry ?? new InMemoryProviderBindingRegistry(channelRegistry);
  const credentialStore = options?.credentialStore ?? new InMemoryCredentialStore();
  const historyStore = new InMemoryRunHistoryStore();
  const runtimeStore = new InMemoryRuntimeContextStore();
  const registry = createBuiltinRegistry(credentialStore);
  const engine = new ExecutionEngine({
    workflowStore,
    historyStore,
    runtimeStore,
    nodeExecutor: new CompositeNodeExecutor({ registry, credentialStore }),
    flushWorker: new TelemetryFlushWorker(runtimeStore, historyStore),
  });

  const whatsappWebSessionManager =
    options?.whatsappWebSessionManager ?? new WhatsAppWebSessionManager(resolveWhatsAppWebDataRoot());
  const webhookTestCapture = new WebhookTestCaptureStore();

  const ctx: ApiContext = {
    workflowStore,
    historyStore,
    runtimeStore,
    engine,
    catalogStore: new InMemoryPluginCatalogStore(),
    authStore,
    tenantId: options?.tenantId ?? DEFAULT_TENANT_ID,
    webhookTestCapture,
    channelRegistry,
    bindingRegistry,
    credentialStore,
    ingressRateLimiter:
      options?.ingressRateLimiter ??
      new InMemoryRateLimiter({
        defaultLimit: Number(process.env.INGRESS_RATE_LIMIT ?? 120),
        defaultWindowMs: Number(process.env.INGRESS_RATE_WINDOW_MS ?? 60_000),
      }),
    voiceSessionStore: new InMemoryVoiceSessionStore(),
    triggerListenStore: new TriggerListenStore(),
    googlePollCursorStore: new GooglePollCursorStore(),
    whatsappWebSessionManager,
  };

  whatsappWebSessionManager.setInboundHandler(
    createWhatsAppWebInboundHandler({
      workflowStore,
      engine,
      runtimeStore,
      testCapture: webhookTestCapture,
      whatsappWebSessionManager,
      triggerListenStore: ctx.triggerListenStore,
    })
  );

  if (options?.seedDevUser !== false && authStore instanceof InMemoryAuthStore) {
    authStore.seedDevUser({
      id: '00000000-0000-0000-0000-000000000001',
      tenantId: ctx.tenantId,
      email: DEV_USER_EMAIL,
      password: DEV_USER_PASSWORD,
      displayName: 'Dev User',
    });
  }

  return ctx;
}

function getWorkflowStore(ctx: ApiContext) {
  return ctx.workflowStore as InMemoryWorkflowStore & {
    saveDraft: (t: string, w: string, s: unknown, l: unknown) => Promise<void>;
    getDraft: (t: string, w: string) => Promise<{ script: unknown; layout: Record<string, unknown> } | null>;
    getActiveWithLayout: (t: string, w: string) => Promise<{ versionId: string; script: unknown; layout: Record<string, unknown> | null } | null>;
    publishWorkflow: (t: string, w: string, s: unknown, l?: unknown) => Promise<string>;
    createWorkflow: (t: string, w: string, name: string, d?: string) => Promise<void>;
    createNewWorkflow: (t: string, name: string) => Promise<{ id: string }>;
    listWorkflows: (t: string) => Promise<Array<Record<string, unknown>>>;
    getWorkflowMeta: (t: string, w: string) => Promise<{ id: string; name: string; status: string; updatedAt?: string } | null>;
  };
}

function isPublicIngressPath(path: string): boolean {
  return path.startsWith('/api/widgets') || path.startsWith('/api/ingress');
}

export function createApp(ctx: ApiContext): Express {
  const app = express();
  app.set('trust proxy', true);
  const studioOrigin = process.env.STUDIO_ORIGIN ?? 'http://localhost:5173';
  const ingressCors = createDynamicIngressCors(ctx.channelRegistry);
  const studioCors = cors({
    origin: studioOrigin,
    credentials: true,
  });

  // Widget embeds run on customer sites (or file:// during dev) — not Studio origin.
  app.use((req, res, next) => {
    if (isPublicIngressPath(req.path)) {
      return ingressCors(req, res, next);
    }
    return studioCors(req, res, next);
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  const store = getWorkflowStore(ctx);
  const registry = createBuiltinRegistry(ctx.credentialStore);
  const manifestLookup: ManifestLookup = {
    getChannelDelivery(nodeType: string) {
      return registry.get(nodeType)?.manifest.agentCapabilities?.channelDelivery;
    },
  };

  function assertAgentGraph(canvas: CanvasDocument): void {
    const manifestMap = new Map(registry.list().map((p) => [p.manifest.id, p.manifest]));
    const normalized = normalizeCanvasAttachmentEdges(canvas, manifestMap);
    const issues = validateAgentGraph(normalized, manifestMap);
    const blocking = issues.filter((i) => i.code !== 'TOOL_REQUIRED_USER_FIELD');
    if (blocking.length > 0) {
      throw new Error(blocking.map((i) => i.message).join('; '));
    }
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      auth: true,
      ai: true,
      webhooks: true,
      ingress: true,
      whatsappWeb: true,
    });
  });

  app.get('/widget-booking.js', (_req, res) => {
    res.sendFile(widgetBookingPath, (err) => {
      if (err) {
        res.status(404).send('Widget bundle not built. Run npm run build -w @flowforge/widget-booking');
      }
    });
  });

  const apiOrigin = process.env.API_ORIGIN ?? `http://localhost:${process.env.PORT ?? 3001}`;

  app.use('/api/widgets', createWidgetConfigRouter({ channelRegistry: ctx.channelRegistry }));
  app.use(
    '/api/ingress',
    createIngressRouter({
      channelRegistry: ctx.channelRegistry,
      bindingRegistry: ctx.bindingRegistry,
      rateLimiter: ctx.ingressRateLimiter,
      credentialReader: createCredentialReader(ctx.credentialStore),
      executor: (envelope) => ctx.engine.execute(envelope),
      workflowStore: store,
      apiOrigin,
      testCapture: ctx.webhookTestCapture,
      runtimeReader: ctx.runtimeStore,
      voiceSessionStore: ctx.voiceSessionStore,
      manifestLookup,
    })
  );

  app.use('/api/credentials', createCredentialsRouter({
    credentialStore: ctx.credentialStore,
    requireAuth,
    apiOrigin,
  }));
  app.use(
    '/api/oauth/google/workspace',
    createGoogleWorkspaceOAuthRouter({ credentialStore: ctx.credentialStore, requireAuth })
  );
  app.use(
    '/api/google/workspace',
    createGoogleWorkspaceRouter({ credentialStore: ctx.credentialStore, requireAuth })
  );
  app.use('/api/gemini', createGeminiRouter({ credentialStore: ctx.credentialStore, requireAuth }));

  app.use('/api/auth', createAuthRouter(ctx.authStore));

  app.use(
    '/api/hooks/test/:workflowId',
    createWebhookRouter({
      workflowStore: store,
      testCapture: ctx.webhookTestCapture,
      executor: (envelope) => ctx.engine.execute(envelope),
      defaultTenantId: ctx.tenantId,
      requireAuth,
    })
  );

  app.use(
    '/api/hooks/:workflowId',
    createWebhookRouter({
      workflowStore: store,
      testCapture: ctx.webhookTestCapture,
      executor: (envelope) => ctx.engine.execute(envelope),
      defaultTenantId: ctx.tenantId,
      requireAuth,
    })
  );

  app.use(
    '/api/workflows',
    createWorkflowManagementRouter({
      workflowStore: store,
      triggerListenStore: ctx.triggerListenStore,
      googlePollCursorStore: ctx.googlePollCursorStore,
      channelRegistry: ctx.channelRegistry,
      bindingRegistry: ctx.bindingRegistry,
      tenantId: ctx.tenantId,
      requireAuth,
    })
  );

  app.use(
    '/api/workflows',
    createWebhookWaitRouter({
      testCapture: ctx.webhookTestCapture,
      requireAuth,
    })
  );

  app.use(
    '/api/workflows',
    createGooglePollWaitRouter({
      workflowStore: store,
      credentialStore: ctx.credentialStore,
      cursorStore: ctx.googlePollCursorStore,
      defaultTenantId: ctx.tenantId,
      requireAuth,
    })
  );

  registerWhatsAppWebRoutes(app, {
    workflowStore: store,
    manager: ctx.whatsappWebSessionManager,
    defaultTenantId: ctx.tenantId,
    requireAuth,
  });

  app.use(
    '/api/workflows',
    createWorkflowWidgetRouter({
      channelRegistry: ctx.channelRegistry,
      workflowStore: store,
      requireAuth,
      apiOrigin,
    })
  );

  app.use('/api/workflows', createCallLogRouter({ tenantId: ctx.tenantId, requireAuth }));

  async function listManifestsForTenant(tid: string) {
    const builtins = registry.list().map((p) => p.manifest);
    const catalog = await ctx.catalogStore.listByCategory(tid);
    const merged = [...builtins];
    for (const entry of catalog) {
      if (!merged.some((m) => m.id === entry.manifest.id)) {
        merged.push(entry.manifest);
      }
    }
    return merged;
  }

  app.use(
    '/api/ai',
    createAiRouter({
      listManifests: listManifestsForTenant,
      getCurrentScript: async (tid, workflowId) => {
        const draft = await store.getDraft(tid, workflowId);
        if (draft) return draft.script as import('@flowforge/contracts').WorkflowScript;
        const active = await store.getActiveWithLayout(tid, workflowId);
        return (active?.script as import('@flowforge/contracts').WorkflowScript) ?? null;
      },
    })
  );

  app.get('/api/plugins', async (req: Request, res: Response) => {
    const category = req.query.category as string | undefined;
    const builtins: ShelfPlugin[] = registry.list().map((p) => ({
      pluginId: p.manifest.id,
      version: p.manifest.version,
      manifest: p.manifest,
      source: 'builtin' as const,
    }));

    const tid = tenantId(req, ctx.tenantId);
    const catalog = await ctx.catalogStore.listByCategory(tid);
    const catalogEntries: ShelfPlugin[] = catalog.map((e) => ({ ...e, source: 'catalog' as const }));

    const merged: ShelfPlugin[] = [...builtins];
    for (const entry of catalogEntries) {
      if (!merged.some((m) => m.pluginId === entry.pluginId)) {
        merged.push(entry);
      }
    }

    const filtered = category
      ? merged.filter((p) => p.manifest.category === category)
      : merged;

    res.json({ plugins: filtered });
  });

  app.get('/api/workflows', requireAuth, async (req: Request, res: Response) => {
    const tid = tenantId(req, ctx.tenantId);
    const workflows = await store.listWorkflows(tid);
    res.json({ workflows });
  });

  app.post('/api/workflows', requireAuth, async (req: Request, res: Response) => {
    try {
      const { name } = req.body as { name?: string };
      if (!name?.trim()) {
        res.status(400).json({ error: 'Workflow name is required' });
        return;
      }
      const tid = tenantId(req, ctx.tenantId);
      const created = await store.createNewWorkflow(tid, name.trim());
      res.status(201).json({ id: created.id, name: name.trim() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/workflows/:id', requireAuth, async (req: Request, res: Response) => {
    const workflowId = paramId(req.params.id);
    const tid = tenantId(req, ctx.tenantId);
    const draft = await store.getDraft(tid, workflowId);
    const active = await store.getActiveWithLayout(tid, workflowId);
    const meta = await store.getWorkflowMeta(tid, workflowId);

    if (!draft && !active && !meta) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }

    let canvas: CanvasDocument;
    if (draft) {
      canvas = canvasFromPersisted(workflowId, draft.script as import('@flowforge/contracts').WorkflowScript, draft.layout);
    } else if (active) {
      canvas = canvasFromPersisted(
        workflowId,
        active.script as import('@flowforge/contracts').WorkflowScript,
        (active.layout as unknown as CanvasLayoutSnapshot) ?? undefined
      );
    } else {
      canvas = {
        schemaVersion: '1.0.0',
        workflowId,
        name: meta!.name,
        nodes: [],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      };
    }

    res.json({ meta, canvas, draft: !!draft, published: !!active });
  });

  app.put('/api/workflows/:id/draft', requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const canvas = req.body.canvas as CanvasDocument;
      const tid = tenantId(req, ctx.tenantId);

      await store.createWorkflow(tid, workflowId, canvas.name, canvas.description);

      const { script, layout } = canvasToPersistedPair(canvas, { tenantId: tid });
      assertAgentGraph(canvas);
      contractValidator.validateWorkflowScript(script);
      validateWorkflowGraphIntegrity(script);

      await store.saveDraft(tid, workflowId, script, layout);
      res.json({ ok: true, script, layout });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workflows/:id/publish', requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const canvas = req.body.canvas as CanvasDocument;
      const tid = tenantId(req, ctx.tenantId);

      await store.createWorkflow(tid, workflowId, canvas.name, canvas.description);

      const { script, layout } = canvasToPersistedPair(canvas, { tenantId: tid });
      assertAgentGraph(canvas);
      contractValidator.validateWorkflowScript(script);
      validateWorkflowGraphIntegrity(script);

      const versionId = await store.publishWorkflow(tid, workflowId, script, layout);
      await syncPublishedIngress(ctx.channelRegistry, ctx.bindingRegistry, tid, script);
      await syncPublishedWhatsAppWebSessions({
        manager: ctx.whatsappWebSessionManager,
        tenantId: tid,
        script,
      });
      res.json({ ok: true, versionId });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workflows/:id/auto-layout', requireAuth, (req: Request, res: Response) => {
    try {
      const canvas = req.body.canvas as CanvasDocument;
      const laid = autoLayout(canvas);
      res.json({ canvas: laid });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workflows/:id/nodes/:nodeId/execute', requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const nodeId = paramId(req.params.nodeId);
      const tid = tenantId(req, ctx.tenantId);
      const { canvas, mockPayload, upstreamOutputs, singleNodeOnly, triggerNodeId } = req.body as {
        canvas: CanvasDocument;
        mockPayload?: Record<string, unknown>;
        upstreamOutputs?: Record<string, Record<string, unknown>>;
        singleNodeOnly?: boolean;
        triggerNodeId?: string;
      };

      if (!canvas || canvas.workflowId !== workflowId) {
        res.status(400).json({ error: 'Canvas workflowId mismatch' });
        return;
      }

      const draft = await store.getDraft(tid, workflowId);
      const active = await store.getActiveWithLayout(tid, workflowId);
      const persistedScript =
        (draft?.script as import('@flowforge/contracts').WorkflowScript | undefined) ??
        (active?.script as import('@flowforge/contracts').WorkflowScript | undefined);

      const executionCanvas = prepareCanvasForExecution(workflowId, canvas, persistedScript);

      const result = await executeSingleNode({
        canvas: executionCanvas,
        nodeId,
        mockPayload,
        upstreamOutputs,
        tenantId: tid,
        credentialStore: ctx.credentialStore,
        singleNodeOnly,
        triggerNodeId,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workflows/:id/nodes/:nodeId/simulate-provider', requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const nodeId = paramId(req.params.nodeId);
      const tid = tenantId(req, ctx.tenantId);
      const { message, callSid } = req.body as { message?: string; callSid?: string };

      const result = await simulateProviderTrigger(
        {
          workflowStore: store,
          bindingRegistry: ctx.bindingRegistry,
          credentialReader: createCredentialReader(ctx.credentialStore),
          executor: (envelope) => ctx.engine.execute(envelope),
          apiOrigin,
          testCapture: ctx.webhookTestCapture,
          runtimeReader: ctx.runtimeStore,
          voiceSessionStore: ctx.voiceSessionStore,
          manifestLookup,
        },
        {
          tenantId: tid,
          workflowId,
          nodeId,
          message: String(message ?? ''),
          callSid: callSid ? String(callSid) : undefined,
        }
      );

      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.status(result.status).json({
        ok: true,
        status: result.status,
        contentType: result.contentType,
        body: result.body,
        rawBody: result.rawBody,
        callSid: result.callSid,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workflows/:id/nodes/:nodeId/simulate-chat', requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const nodeId = paramId(req.params.nodeId);
      const tid = tenantId(req, ctx.tenantId);
      const { message, sessionId, userId } = req.body as {
        message?: string;
        sessionId?: string;
        userId?: string;
      };

      const draft = await store.getDraft(tid, workflowId);
      const active = await store.getActiveVersion(tid, workflowId);
      const script = draft?.script ?? active?.script;
      if (!script) {
        res.status(404).json({ error: 'Workflow not found' });
        return;
      }

      const result = await simulateChatTrigger(
        { testCapture: ctx.webhookTestCapture },
        script as import('@flowforge/contracts').WorkflowScript,
        {
          tenantId: tid,
          workflowId,
          nodeId,
          message: String(message ?? ''),
          sessionId: sessionId ? String(sessionId) : undefined,
          userId: userId ? String(userId) : undefined,
        }
      );

      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      res.status(result.status).json({
        ok: true,
        sessionId: result.sessionId,
        userId: result.userId,
        output: result.output,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workflows/:id/chat', requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const tid = tenantId(req, ctx.tenantId);
      const { message, sessionId, userId, entrypointNodeId } = req.body as {
        message?: string;
        sessionId?: string;
        userId?: string;
        entrypointNodeId?: string;
      };

      const draft = await store.getDraft(tid, workflowId);
      const active = await store.getActiveVersion(tid, workflowId);
      const draftScript = draft?.script as import('@flowforge/contracts').WorkflowScript | undefined;
      const activeScript = active?.script as import('@flowforge/contracts').WorkflowScript | undefined;
      const script = draftScript ?? activeScript;
      if (!script) {
        res.status(404).json({ error: 'Workflow not found' });
        return;
      }

      const chatNode = resolveChatTriggerNode(
        script,
        entrypointNodeId ? String(entrypointNodeId) : undefined
      );

      if (!chatNode) {
        res.status(404).json({ error: 'No chat trigger node in this workflow' });
        return;
      }

      const simulated = await simulateChatTrigger(
        { testCapture: ctx.webhookTestCapture },
        script,
        {
          tenantId: tid,
          workflowId,
          nodeId: chatNode.id,
          message: String(message ?? ''),
          sessionId: sessionId ? String(sessionId) : undefined,
          userId: userId ? String(userId) : undefined,
        }
      );

      if (!simulated.ok) {
        res.status(simulated.status).json({ error: simulated.error });
        return;
      }

      const publishedChatNode = activeScript
        ? resolveChatTriggerNode(
            activeScript,
            entrypointNodeId ? String(entrypointNodeId) : undefined
          )
        : undefined;

      if (!active || !activeScript || !publishedChatNode) {
        res.json({
          ok: true,
          sessionId: simulated.sessionId,
          output: simulated.output,
          status: 'captured',
          needsPublish: Boolean(active && !publishedChatNode),
        });
        return;
      }

      const envelope: NormalizedEventEnvelope = {
        schemaVersion: '1.0.0',
        eventId: randomUUID(),
        idempotencyKey: `chat-${randomUUID()}`,
        tenantId: tid,
        workflowId,
        entrypointNodeId: publishedChatNode.id,
        channel: 'manual',
        payload: simulated.output,
        receivedAt: new Date().toISOString(),
      };

      const result = await ctx.engine.execute(envelope);
      const steps = ctx.historyStore.steps
        .filter((s) => s.runId === result.runId)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const chain: Record<string, { status: 'success' | 'error'; output?: Record<string, unknown>; error?: import('@flowforge/contracts').ErrorEnvelope }> = {};
      for (const step of steps) {
        chain[step.nodeId] = {
          status: step.status === 'success' ? 'success' : 'error',
          ...(step.output !== undefined ? { output: step.output } : {}),
          ...(step.error !== undefined ? { error: step.error } : {}),
        };
      }

      const reply =
        extractAgentReplyFromRunSteps(activeScript, chain, publishedChatNode.id) ?? null;

      res.json({
        ok: true,
        sessionId: simulated.sessionId,
        output: simulated.output,
        status: result.status,
        runId: result.runId,
        reply,
        chain,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workflows/:id/run', requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const tid = tenantId(req, ctx.tenantId);
      const { payload, entrypointNodeId, idempotencyKey } = req.body as {
        payload?: Record<string, unknown>;
        entrypointNodeId?: string;
        idempotencyKey?: string;
      };

      const active = await store.getActiveVersion(tid, workflowId);
      if (!active) {
        res.status(400).json({ error: 'No published workflow version' });
        return;
      }

      const script = active.script as import('@flowforge/contracts').WorkflowScript;
      const entrypoint = entrypointNodeId ?? script.entrypoints[0]!;

      const envelope: NormalizedEventEnvelope = {
        schemaVersion: '1.0.0',
        eventId: randomUUID(),
        idempotencyKey: idempotencyKey ?? `run-${randomUUID()}`,
        tenantId: tid,
        workflowId,
        entrypointNodeId: entrypoint,
        channel: 'manual',
        payload: payload ?? {},
        receivedAt: new Date().toISOString(),
      };

      const result = await ctx.engine.execute(envelope);

      const steps = ctx.historyStore.steps
        .filter((s) => s.runId === result.runId)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const chain: Record<string, { status: 'success' | 'error'; output?: Record<string, unknown>; error?: import('@flowforge/contracts').ErrorEnvelope }> = {};
      for (const step of steps) {
        chain[step.nodeId] = {
          status: step.status === 'success' ? 'success' : 'error',
          ...(step.output !== undefined ? { output: step.output } : {}),
          ...(step.error !== undefined ? { error: step.error } : {}),
        };
      }

      res.json({ ...result, chain });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  registerTriggerListenRoutes(app, {
    triggerListenStore: ctx.triggerListenStore,
    requireAuth,
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}

export function createServer(ctx?: ApiContext, port = 3001) {
  const context = ctx ?? createApiContext();
  const app = createApp(context);
  void restoreWhatsAppWebSessions({
    manager: context.whatsappWebSessionManager,
    tenantId: context.tenantId,
    workflowStore: context.workflowStore,
  }).catch((err) => {
    console.warn(
      '[whatsapp-web] failed to restore published sessions:',
      err instanceof Error ? err.message : err
    );
  });
  return app.listen(port, () => {
    console.log(`FlowForge API listening on http://localhost:${port}`);
  });
}

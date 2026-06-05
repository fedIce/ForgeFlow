import { Router, type Request, type Response } from 'express';
import express from 'express';
import cors from 'cors';
import {
  extractWidgetToken,
  executeWidgetViaEngine,
  handleProviderWebhook,
  isOriginAllowed,
  normalizeWidgetBookingFields,
  rateLimitKey,
  buildProviderWebhookUrl,
  extractProviderTriggersFromScript,
  buildConversationalTwiml,
  buildVoiceHangupTwiml,
  buildTwilioWebhookUrlCandidates,
  type ChannelRegistry,
  type CredentialReader,
  type EngineExecutor,
  type ProviderBindingRegistry,
  type RateLimiter,
  type WebhookTestCapture,
} from '@flowforge/ingress';

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

function resolvePublicOrigin(req: Request, apiOrigin: string): string {
  const envOrigin = process.env.PUBLIC_API_URL ?? process.env.API_ORIGIN ?? apiOrigin;
  const trimmed = envOrigin.replace(/\/$/, '');
  if (!trimmed.includes('localhost') && !trimmed.includes('127.0.0.1')) {
    return trimmed;
  }

  const host = req.get('host');
  if (host && !host.includes('localhost') && !host.includes('127.0.0.1')) {
    return `${req.protocol}://${host}`;
  }

  const forwardedHost = req.headers['x-forwarded-host'] ?? req.headers.host;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (forwardedHost) {
    const fwdHost = String(Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost)
      .split(',')[0]!
      .trim();
    const protoRaw = forwardedProto
      ? Array.isArray(forwardedProto)
        ? forwardedProto[0]
        : forwardedProto
      : req.protocol;
    const proto = String(protoRaw ?? 'https').split(',')[0]!.trim();
    if (fwdHost && !fwdHost.includes('localhost') && !fwdHost.includes('127.0.0.1')) {
      return `${proto}://${fwdHost}`;
    }
  }

  return trimmed;
}

function buildSignatureUrlCandidates(req: Request, apiOrigin: string): string[] {
  const path = req.originalUrl;
  const origins = new Set<string>();
  origins.add(resolvePublicOrigin(req, apiOrigin));
  if (process.env.PUBLIC_API_URL) origins.add(process.env.PUBLIC_API_URL.replace(/\/$/, ''));
  if (process.env.API_ORIGIN) origins.add(process.env.API_ORIGIN.replace(/\/$/, ''));

  const host = req.get('host');
  if (host) {
    origins.add(`${req.protocol}://${host}`);
    if (req.protocol === 'http') origins.add(`https://${host}`);
  }

  const forwardedHost = req.headers['x-forwarded-host'];
  const forwardedProto = req.headers['x-forwarded-proto'] ?? 'https';
  if (forwardedHost) {
    const h = String(Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost)
      .split(',')[0]!
      .trim();
    const p = String(Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)
      .split(',')[0]!
      .trim();
    origins.add(`${p}://${h}`);
  }

  return buildTwilioWebhookUrlCandidates([...origins], path);
}

function voiceGatherUrl(req: Request, apiOrigin: string): string {
  return `${resolvePublicOrigin(req, apiOrigin)}/api/ingress/webhook/twilio/voice/gather`;
}

function isTwilioVoiceRequest(provider: string, subpath: string | undefined, req: Request): boolean {
  if (provider !== 'twilio') return false;
  if (subpath === 'voice') return true;
  return req.path.includes('/twilio/voice');
}

function sendVoiceErrorTwiml(res: Response, gatherUrl: string, message: string, endCall = false): void {
  res.status(200).type('text/xml').send(
    endCall
      ? buildVoiceHangupTwiml(message)
      : buildConversationalTwiml({
          speakText: message,
          gatherUrl,
          endCall: false,
          gatherTimeoutSec: 5,
        })
  );
}

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0]!.trim();
  }
  return req.ip ?? 'unknown';
}

function requestUrl(req: Request, apiOrigin: string): string {
  return `${resolvePublicOrigin(req, apiOrigin)}${req.originalUrl}`;
}

type WorkflowStoreLike = {
  getActiveVersion: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ versionId: string; script: import('@flowforge/contracts').WorkflowScript } | null>;
  getDraft: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ script: import('@flowforge/contracts').WorkflowScript; layout: Record<string, unknown> } | null>;
  getWorkflowMeta?: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ id: string; name: string; description?: string; status: string } | null>;
  createWorkflow?: (
    tenantId: string,
    workflowId: string,
    name: string,
    description?: string
  ) => Promise<void>;
};

async function ensureWorkflowRecord(
  store: WorkflowStoreLike,
  tenantId: string,
  workflowId: string
): Promise<boolean> {
  if (!store.getWorkflowMeta || !store.createWorkflow) {
    return true;
  }

  const meta = await store.getWorkflowMeta(tenantId, workflowId);
  if (meta) return true;

  const draft = await store.getDraft(tenantId, workflowId);
  if (draft) {
    await store.createWorkflow(tenantId, workflowId, draft.script.name, draft.script.description);
    return true;
  }

  return false;
}

export interface IngressRouterDeps {
  channelRegistry: ChannelRegistry;
  bindingRegistry: ProviderBindingRegistry;
  rateLimiter: RateLimiter;
  credentialReader: CredentialReader;
  executor: EngineExecutor;
  workflowStore: WorkflowStoreLike;
  apiOrigin: string;
  testCapture?: WebhookTestCapture;
  runtimeReader?: import('@flowforge/ingress').RuntimeContextReader;
  voiceSessionStore?: import('@flowforge/ingress').VoiceSessionStore;
  manifestLookup?: import('@flowforge/ingress').ManifestLookup;
}

export function createDynamicIngressCors(_channelRegistry: ChannelRegistry) {
  return cors({
    origin: (origin, callback) => {
      // file:// test pages and opaque/sandboxed embeds send the literal string "null"
      if (!origin || origin === 'null') {
        callback(null, true);
        return;
      }
      callback(null, true);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-flowforge-widget-token', 'x-widget-token'],
  });
}

export function createWidgetConfigRouter(deps: { channelRegistry: ChannelRegistry }): Router {
  const router = Router();

  router.get('/config', async (req: Request, res: Response) => {
    try {
      const token = String(req.query.token ?? '').trim();
      if (!token) {
        res.status(400).json({ error: 'token query parameter is required' });
        return;
      }

      const target = await deps.channelRegistry.resolveByToken(token);
      if (!target?.widgetConfig) {
        res.status(404).json({ error: 'Widget not found' });
        return;
      }

      const origin = req.headers.origin;
      if (!isOriginAllowed(origin, target.channel.allowedOrigins)) {
        res.status(403).json({ error: 'Origin not allowed' });
        return;
      }

      res.json({
        title: target.widgetConfig.title,
        submitLabel: target.widgetConfig.submitLabel,
        fields: target.widgetConfig.fields,
        theme: target.widgetConfig.theme,
        allowedOrigins: target.channel.allowedOrigins,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

async function applyRateLimit(
  rateLimiter: RateLimiter,
  req: Request,
  keyParts: string[]
): Promise<{ ok: true } | { ok: false; retryAfterMs?: number }> {
  const limit = await rateLimiter.check(rateLimitKey(keyParts));
  if (!limit.allowed) {
    return { ok: false, retryAfterMs: limit.retryAfterMs };
  }
  return { ok: true };
}

export function createIngressRouter(deps: IngressRouterDeps): Router {
  const router = Router();
  router.use(express.urlencoded({ extended: false }));

  router.post('/widget', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const token = extractWidgetToken(req.headers, body);
      if (!token) {
        res.status(401).json({ error: 'Widget token is required' });
        return;
      }

      const limited = await applyRateLimit(deps.rateLimiter, req, ['widget', token, clientIp(req)]);
      if (!limited.ok) {
        res.status(429).json({ error: 'Rate limit exceeded', retryAfterMs: limited.retryAfterMs });
        return;
      }

      const target = await deps.channelRegistry.resolveByToken(token);
      if (!target) {
        res.status(404).json({ error: 'Widget not found' });
        return;
      }

      const origin = req.headers.origin;
      if (!isOriginAllowed(origin, target.channel.allowedOrigins)) {
        res.status(403).json({ error: 'Origin not allowed' });
        return;
      }

      const active = await deps.workflowStore.getActiveVersion(target.tenantId, target.workflowId);
      if (!active) {
        res.status(400).json({ error: 'Workflow is not published' });
        return;
      }

      const fields = (body.fields ?? body) as Record<string, unknown>;
      const payload = normalizeWidgetBookingFields(fields);

      if (deps.testCapture) {
        const triggerNode = active.script.nodes.find((n) => n.id === target.entrypointNodeId);
        if (triggerNode?.type === 'trigger.webhook') {
          deps.testCapture.capture({
            workflowId: target.workflowId,
            nodeId: target.entrypointNodeId,
            pathSuffix: 'widget/booking',
            method: 'POST',
            payload: fields,
            output: payload,
            receivedAt: new Date().toISOString(),
          });
        }
      }

      const result = await executeWidgetViaEngine(deps.executor, {
        tenantId: target.tenantId,
        workflowId: target.workflowId,
        entrypointNodeId: target.entrypointNodeId,
        payload,
        idempotencyKey: `widget-${token}-${Date.now()}`,
        metadata: { token, origin: origin ?? null },
      });

      res.status(200).json({ received: true, runId: result.runId, status: result.status });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  async function handleProvider(req: Request, res: Response, provider: string, subpath?: string) {
    const gatherUrl = voiceGatherUrl(req, deps.apiOrigin);
    const isVoice = isTwilioVoiceRequest(provider, subpath, req);

    try {
      const limited = await applyRateLimit(deps.rateLimiter, req, [
        'provider',
        provider,
        subpath ?? 'root',
        clientIp(req),
      ]);

      if (!limited.ok) {
        if (isVoice) {
          sendVoiceErrorTwiml(
            res,
            gatherUrl,
            'We are receiving too many calls right now. Please try again in a moment.',
            true
          );
          return;
        }
        res.status(429).json({ error: 'Rate limit exceeded', retryAfterMs: limited.retryAfterMs });
        return;
      }

      const publicApiOrigin = resolvePublicOrigin(req, deps.apiOrigin);
      const result = await handleProviderWebhook({
        providerRoute: provider,
        subpath,
        req: {
          method: req.method,
          headers: req.headers as Record<string, string | string[] | undefined>,
          query: req.query as Record<string, unknown>,
          body: req.body,
          path: req.path,
        },
        url: requestUrl(req, deps.apiOrigin),
        publicApiOrigin,
        signatureUrlCandidates: buildSignatureUrlCandidates(req, deps.apiOrigin),
        bindingRegistry: deps.bindingRegistry,
        credentialReader: deps.credentialReader,
        executor: deps.executor,
        workflowStore: deps.workflowStore,
        verifyToken: process.env.WHATSAPP_VERIFY_TOKEN,
        greetingText: String(req.body?.greetingText ?? process.env.TWILIO_VOICE_GREETING ?? ''),
        skipVerify: process.env.INGRESS_SKIP_VERIFY === 'true',
        testCapture: deps.testCapture,
        runtimeReader: deps.runtimeReader,
        voiceSessionStore: deps.voiceSessionStore,
        manifestLookup: deps.manifestLookup,
      });

      if (result.contentType) res.setHeader('Content-Type', result.contentType);
      if (result.rawBody !== undefined) {
        res.status(result.status).send(result.rawBody);
        return;
      }
      if (isVoice && result.status >= 400) {
        const isGather = req.path.includes('/gather');
        const message =
          result.status === 404
            ? 'This phone line is not configured yet. Goodbye.'
            : result.status === 403
              ? 'We could not verify this call. Goodbye.'
              : result.status === 401
                ? 'This line is not fully configured yet. Goodbye.'
                : isGather
                  ? 'Sorry, something went wrong. Please try again.'
                  : 'Sorry, something went wrong. Goodbye.';
        sendVoiceErrorTwiml(res, gatherUrl, message, !isGather);
        return;
      }
      res.status(result.status).json(result.body ?? {});
    } catch (err) {
      if (isVoice) {
        sendVoiceErrorTwiml(
          res,
          gatherUrl,
          'Sorry, something went wrong. Please try again.',
          req.path.includes('/gather') ? false : true
        );
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  }

  router.get('/webhook/whatsapp', (req, res) => void handleProvider(req, res, 'whatsapp'));
  router.post('/webhook/whatsapp', (req, res) => void handleProvider(req, res, 'whatsapp'));
  router.post('/webhook/twilio', (req, res) => void handleProvider(req, res, 'twilio'));
  router.post('/webhook/twilio/voice', (req, res) => void handleProvider(req, res, 'twilio', 'voice'));
  router.post('/webhook/twilio/voice/gather', (req, res) => void handleProvider(req, res, 'twilio', 'voice'));
  router.post('/webhook/sendgrid', (req, res) => void handleProvider(req, res, 'sendgrid'));
  router.post('/webhook/:provider', (req, res) => {
    void handleProvider(req, res, paramId(req.params.provider));
  });

  return router;
}

export function createWorkflowWidgetRouter(deps: {
  channelRegistry: ChannelRegistry;
  workflowStore: WorkflowStoreLike;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
  apiOrigin: string;
}): Router {
  const router = Router();

  router.get('/:id/widget', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const channels = await deps.channelRegistry.listByWorkflow(tenantId, workflowId);
      const widget = channels.find((c) => c.channel === 'widget' && c.status === 'active');

      if (!widget?.publicToken) {
        res.status(404).json({ error: 'No widget install for this workflow. POST to create one.' });
        return;
      }

      const target = await deps.channelRegistry.resolveByToken(widget.publicToken);
      res.json({
        token: widget.publicToken,
        entrypointNodeId: widget.entrypointNodeId,
        snippet: buildWidgetSnippet(deps.apiOrigin, widget.publicToken),
        config: target?.widgetConfig ?? null,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/:id/widget', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const { entrypointNodeId, title, submitLabel, allowedOrigins, fields, theme } = req.body as {
        entrypointNodeId?: string;
        title?: string;
        submitLabel?: string;
        allowedOrigins?: string[];
        fields?: import('@flowforge/ingress').WidgetFieldDefinition[];
        theme?: Record<string, unknown>;
      };

      if (!entrypointNodeId?.trim()) {
        res.status(400).json({ error: 'entrypointNodeId is required' });
        return;
      }

      const workflowReady = await ensureWorkflowRecord(deps.workflowStore, tenantId, workflowId);
      if (!workflowReady) {
        res.status(404).json({
          error: 'Workflow not found. Save your workflow draft before generating an embed.',
        });
        return;
      }

      const existing = await deps.channelRegistry.listByWorkflow(tenantId, workflowId);
      if (existing.some((c) => c.channel === 'widget')) {
        await deps.channelRegistry.removeWidgetChannels(tenantId, workflowId);
      }

      const created = await deps.channelRegistry.createWidgetChannel({
        tenantId,
        workflowId,
        entrypointNodeId: entrypointNodeId.trim(),
        title,
        submitLabel,
        allowedOrigins,
        fields,
        theme,
      });

      res.status(201).json({
        token: created.publicToken,
        entrypointNodeId: created.channel.entrypointNodeId,
        snippet: buildWidgetSnippet(deps.apiOrigin, created.publicToken),
        config: created.config,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/:id/ingress/webhook-urls', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const workflowId = paramId(req.params.id);
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const draft = await deps.channelRegistry.listByWorkflow(tenantId, workflowId);
      const active = await deps.workflowStore.getActiveVersion(tenantId, workflowId);
      const draftScript = await deps.workflowStore.getDraft(tenantId, workflowId);
      const script = draftScript?.script ?? active?.script;

      const providerTriggers = script ? extractProviderTriggersFromScript(script) : [];
      const chatTriggers =
        script?.nodes
          .filter((node) => node.type === 'trigger.chat')
          .map((node) => ({
            nodeId: node.id,
            nodeType: node.type,
            provider: 'chat',
            resourceId: node.id,
            webhookUrl: `${deps.apiOrigin.replace(/\/$/, '')}/api/workflows/${workflowId}/chat`,
          })) ?? [];
      const urls = [...providerTriggers.map((trigger) => ({
        nodeId: trigger.nodeId,
        nodeType: trigger.nodeType,
        provider: trigger.provider,
        resourceId: trigger.resourceId,
        webhookUrl:
          trigger.nodeType === 'trigger.voice.twilio'
            ? buildProviderWebhookUrl(deps.apiOrigin, 'twilio', 'voice')
            : trigger.provider === 'twilio'
              ? buildProviderWebhookUrl(deps.apiOrigin, 'twilio')
              : trigger.provider === 'whatsapp'
                ? buildProviderWebhookUrl(deps.apiOrigin, 'whatsapp')
                : buildProviderWebhookUrl(deps.apiOrigin, 'sendgrid'),
      })), ...chatTriggers];

      res.json({ channels: draft, publicApiOrigin: deps.apiOrigin, webhookUrls: urls });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export function buildWidgetSnippet(apiOrigin: string, token: string): string {
  const origin = apiOrigin.replace(/\/$/, '');
  return `<script src="${origin}/widget-booking.js" data-token="${token}" data-api-origin="${origin}" async></script>`;
}

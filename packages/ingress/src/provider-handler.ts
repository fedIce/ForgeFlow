import { buildProviderTriggerOutput } from './providers/normalize-payload.js';
import { getProviderAdapter, resolveProviderSlug } from './providers/registry.js';
import { isVoiceGatherCallback, twilioVoiceAdapter } from './providers/twilio/voice-adapter.js';
import { readTwilioParams, twilioSignatureFromHeaders } from './providers/twilio/signature.js';
import {
  buildConversationalTwiml,
  buildVoiceGatherAckTwiml,
  buildVoiceGreetingTwiml,
  buildVoiceHangupTwiml,
  buildVoiceRepromptTwiml,
} from './providers/twilio/voice-twiml.js';
import { whatsAppVerifyChallenge } from './providers/whatsapp/adapter.js';
import type {
  CredentialReader,
  ProviderHandlerResult,
  ProviderInboundContext,
} from './providers/types.js';
import { executeViaEngine } from './execute-via-engine.js';
import type {
  EngineExecutor,
  HttpLikeRequest,
  RuntimeContextReader,
  WebhookCaptureEvent,
  WebhookTestCapture,
} from './types.js';
import type { ProviderBindingRegistry } from './registry/ProviderBindingRegistry.js';
import type { ResolvedProviderTarget } from './providers/types.js';
import type { WorkflowScript } from '@flowforge/contracts';
import type { VoiceSessionStore } from './voice/VoiceSessionStore.js';
import { resolveVoiceChannelReply, type ManifestLookup } from './voice/extract-voice-respond.js';
import { resolveWhatsAppChannelReply } from './voice/extract-whatsapp-reply.js';
import { sendWhatsAppCloudText } from './providers/whatsapp/send.js';
import { parseVoiceTriggerSettings } from './voice/voice-trigger-config.js';

type WorkflowStoreLike = {
  getDraft?: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ script: WorkflowScript; layout?: Record<string, unknown> } | null>;
  getActiveVersion: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ versionId: string; script: WorkflowScript } | null>;
};

export interface SimulateProviderTarget {
  tenantId: string;
  workflowId: string;
  entrypointNodeId: string;
  credentialRef?: string;
}

export interface HandleProviderWebhookInput {
  providerRoute: string;
  subpath?: string;
  req: HttpLikeRequest;
  url: string;
  /** Public origin for TwiML gather action URLs (must be reachable by Twilio). */
  publicApiOrigin?: string;
  /** Alternate webhook URLs Twilio may have signed (proxy/tunnel host mismatches). */
  signatureUrlCandidates?: string[];
  bindingRegistry: ProviderBindingRegistry;
  credentialReader: CredentialReader;
  executor: EngineExecutor;
  workflowStore: WorkflowStoreLike;
  runtimeReader?: RuntimeContextReader;
  voiceSessionStore?: VoiceSessionStore;
  verifyToken?: string;
  greetingText?: string;
  skipVerify?: boolean;
  testCapture?: WebhookTestCapture;
  /** Optional manifest lookup for channel-delivery tool discovery */
  manifestLookup?: ManifestLookup;
  /** Studio simulate: route to this workflow without provider_channel_bindings lookup */
  simulateTarget?: SimulateProviderTarget;
}

function toInboundContext(
  req: HttpLikeRequest,
  url: string,
  urlCandidates?: string[]
): ProviderInboundContext {
  const body =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  return {
    req,
    url,
    urlCandidates,
    body,
    query: req.query ?? {},
    headers: req.headers,
  };
}

function bindingProviderForSlug(slug: string, adapterProviderName: string): string {
  if (slug === 'twilio-voice') return 'twilio-voice';
  return adapterProviderName;
}

function pluginIdForProvider(slug: string): string {
  if (slug === 'twilio-voice') return 'trigger.voice.twilio';
  if (slug === 'twilio') return 'trigger.sms.twilio';
  if (slug === 'whatsapp') return 'trigger.whatsapp';
  if (slug === 'sendgrid') return 'trigger.email.inbound';
  return `trigger.${slug}`;
}

function ingressPathSuffix(req: HttpLikeRequest): string {
  const prefix = '/api/ingress/webhook/';
  const path = req.path.startsWith('/') ? req.path : `/${req.path}`;
  if (path.startsWith(prefix)) return path.slice(prefix.length);
  return path.replace(/^\//, '');
}

function triggerNodeConfig(
  script: WorkflowScript | undefined,
  entrypointNodeId: string
): Record<string, unknown> {
  return (script?.nodes.find((node) => node.id === entrypointNodeId)?.config ?? {}) as Record<
    string,
    unknown
  >;
}

function resolveGreetingText(
  input: HandleProviderWebhookInput,
  target: ResolvedProviderTarget,
  active: { script: WorkflowScript } | null,
  draft: { script: WorkflowScript } | null
): string {
  const config = active
    ? triggerNodeConfig(active.script, target.entrypointNodeId)
    : draft
      ? triggerNodeConfig(draft.script, target.entrypointNodeId)
      : {};
  const settings = parseVoiceTriggerSettings(config);
  if (settings.greetingText) return settings.greetingText;
  const fallback = String(input.greetingText ?? '').trim();
  return fallback || 'Welcome. How can we help you today?';
}

function captureProviderEvent(
  testCapture: WebhookTestCapture | undefined,
  target: ResolvedProviderTarget,
  req: HttpLikeRequest,
  payload: Record<string, unknown>,
  output: Record<string, unknown>
): void {
  testCapture?.capture({
    workflowId: target.workflowId,
    nodeId: target.entrypointNodeId,
    pathSuffix: ingressPathSuffix(req),
    method: req.method,
    payload,
    output,
    receivedAt: new Date().toISOString(),
  } satisfies WebhookCaptureEvent);
}

function isVoiceGatherRequest(ctx: ProviderInboundContext, req: HttpLikeRequest): boolean {
  if (isVoiceGatherCallback(ctx)) return true;
  const path = req.path.startsWith('/') ? req.path : `/${req.path}`;
  return path.includes('/voice/gather');
}

function extractCallSid(ctx: ProviderInboundContext): string {
  const params = readTwilioParams(ctx);
  return String(params.CallSid ?? `call-${Date.now()}`);
}

function gatherUrlFromRequestUrl(url: string, publicApiOrigin?: string): string {
  const origin = publicApiOrigin?.replace(/\/$/, '') ?? new URL(url).origin;
  return `${origin}/api/ingress/webhook/twilio/voice/gather`;
}

function voiceTwimlResponse(rawBody: string): ProviderHandlerResult {
  return { status: 200, contentType: 'text/xml', rawBody };
}

function readAgentErrorMessage(nodeOutputs: Record<string, unknown> | undefined): string | null {
  if (!nodeOutputs) return null;
  for (const entry of Object.values(nodeOutputs)) {
    const record = entry as { status?: string; error?: { message?: string } };
    if (record.status !== 'error' || !record.error?.message) continue;
    const message = String(record.error.message).trim();
    if (!message) continue;
    if (message.includes('Agent prompt is empty')) {
      return 'Sorry, I did not receive your request clearly. Could you please repeat?';
    }
    if (message.includes('Gemini API key')) {
      return 'Sorry, our assistant is not configured yet. Please call back later.';
    }
    if (message.includes('Agent prompt still contains unresolved')) {
      return 'Sorry, I had trouble understanding that. Could you please repeat?';
    }
    return message.slice(0, 300);
  }
  return null;
}

function readAgentIterations(nodeOutputs: Record<string, unknown> | undefined): number | undefined {
  if (!nodeOutputs) return undefined;
  for (const entry of Object.values(nodeOutputs)) {
    const output = (entry as { output?: { iterations?: unknown } })?.output;
    const iterations = Number(output?.iterations);
    if (Number.isFinite(iterations) && iterations > 0) return iterations;
  }
  return undefined;
}

export async function handleProviderWebhook(
  input: HandleProviderWebhookInput
): Promise<ProviderHandlerResult> {
  const slug = resolveProviderSlug(input.providerRoute, input.subpath);
  if (!slug) {
    return { status: 404, body: { error: `Unknown provider "${input.providerRoute}"` } };
  }

  const adapter = getProviderAdapter(slug);
  if (!adapter) {
    return { status: 404, body: { error: `Adapter not registered for "${slug}"` } };
  }

  const ctx = toInboundContext(input.req, input.url, input.signatureUrlCandidates);

  if (slug === 'whatsapp' && input.req.method === 'GET') {
    const challenge = whatsAppVerifyChallenge(ctx.query);
    if (!challenge) {
      return { status: 403, body: { error: 'WhatsApp verification failed' } };
    }
    const verifyToken = String(ctx.query['hub.verify_token'] ?? '');
    if (input.verifyToken && verifyToken !== input.verifyToken) {
      return { status: 403, body: { error: 'Invalid verify token' } };
    }
    return { status: 200, contentType: 'text/plain', rawBody: challenge };
  }

  const resourceId = adapter.extractResourceId(ctx);
  if (!resourceId) {
    if (slug === 'twilio-voice') {
      return voiceTwimlResponse(
        buildVoiceHangupTwiml('Invalid call request. Goodbye.')
      );
    }
    return { status: 400, body: { error: 'Could not resolve provider resource identifier' } };
  }

  const bindingProvider = bindingProviderForSlug(slug, adapter.providerName);
  let target: ResolvedProviderTarget | null = null;

  if (input.simulateTarget) {
    target = {
      tenantId: input.simulateTarget.tenantId,
      workflowId: input.simulateTarget.workflowId,
      entrypointNodeId: input.simulateTarget.entrypointNodeId,
      binding: {
        id: 'simulate',
        tenantId: input.simulateTarget.tenantId,
        provider: bindingProvider,
        resourceId,
        ingressChannelId: 'simulate',
        credentialRef: input.simulateTarget.credentialRef ?? 'default',
        createdAt: new Date().toISOString(),
      },
    };
  } else {
    target = await input.bindingRegistry.resolveByResource(bindingProvider, resourceId);
  }

  if (!target) {
    if (slug === 'twilio-voice') {
      return voiceTwimlResponse(
        buildVoiceHangupTwiml('This phone line is not configured yet. Goodbye.')
      );
    }
    return { status: 404, body: { error: `No binding for ${bindingProvider}:${resourceId}` } };
  }

  const credentialRef = target.binding.credentialRef ?? 'default';
  const authToken =
    (await input.credentialReader.getAuthToken(
      target.tenantId,
      pluginIdForProvider(slug),
      credentialRef
    )) ??
    process.env.TWILIO_AUTH_TOKEN ??
    process.env.WHATSAPP_APP_SECRET ??
    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY ??
    '';

  if (!input.skipVerify && authToken) {
    let verified = await adapter.verify({ ctx, authToken });
    const envToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    if (!verified && envToken && envToken !== authToken) {
      verified = await adapter.verify({ ctx, authToken: envToken });
    }
    if (!verified) {
      console.warn(
        '[ingress] Twilio signature verification failed',
        JSON.stringify({
          path: input.req.path,
          url: input.url,
          candidateCount: input.signatureUrlCandidates?.length ?? 0,
          hasSignatureHeader: Boolean(twilioSignatureFromHeaders(ctx.headers)),
        })
      );
      if (slug === 'twilio-voice' && isVoiceGatherRequest(ctx, input.req)) {
        return voiceTwimlResponse(
          buildVoiceRepromptTwiml(
            gatherUrlFromRequestUrl(input.url, input.publicApiOrigin),
            5
          )
        );
      }
      if (slug === 'twilio-voice') {
        return voiceTwimlResponse(
          buildVoiceHangupTwiml('We could not verify this call. Goodbye.')
        );
      }
      return { status: 403, body: { error: 'Signature verification failed' } };
    }
  } else if (!input.skipVerify && !authToken) {
    if (slug === 'twilio-voice' && isVoiceGatherRequest(ctx, input.req)) {
      return voiceTwimlResponse(
        buildConversationalTwiml({
          speakText: 'This line is not fully configured yet. Please try again later.',
          gatherUrl: gatherUrlFromRequestUrl(input.url, input.publicApiOrigin),
          endCall: true,
        })
      );
    }
    if (slug === 'twilio-voice') {
      return voiceTwimlResponse(
        buildVoiceHangupTwiml('This line is not fully configured yet. Goodbye.')
      );
    }
    return { status: 401, body: { error: 'Provider credentials not configured' } };
  }

  const draft =
    typeof input.workflowStore.getDraft === 'function'
      ? await input.workflowStore.getDraft(target.tenantId, target.workflowId)
      : null;
  const active = await input.workflowStore.getActiveVersion(target.tenantId, target.workflowId);
  const script = input.simulateTarget
    ? (draft?.script ?? active?.script)
    : (active?.script ?? draft?.script);
  const triggerConfig = triggerNodeConfig(script, target.entrypointNodeId);
  const voiceSettings = parseVoiceTriggerSettings(triggerConfig);
  const gatherUrl = gatherUrlFromRequestUrl(input.url, input.publicApiOrigin);
  const callSid = extractCallSid(ctx);

  const inboundPayload =
    ctx.body && typeof ctx.body === 'object' && !Array.isArray(ctx.body)
      ? (ctx.body as Record<string, unknown>)
      : {};

  if (slug === 'twilio-voice' && !isVoiceGatherRequest(ctx, input.req)) {
    const greeting = resolveGreetingText(input, target, active, draft);
    const output = buildProviderTriggerOutput({
      ...twilioVoiceAdapter.normalize(ctx),
      body: 'Incoming call',
    });
    captureProviderEvent(input.testCapture, target, input.req, inboundPayload, output);

    if (voiceSettings.conversationMode === 'receptionist' && input.voiceSessionStore) {
      await input.voiceSessionStore.create({
        callSid,
        tenantId: target.tenantId,
        workflowId: target.workflowId,
        entrypointNodeId: target.entrypointNodeId,
        turnCount: 0,
        maxTurns: voiceSettings.maxTurns,
        gatherTimeoutSec: voiceSettings.gatherTimeoutSec,
        voiceRespondNodeId: voiceSettings.voiceRespondNodeId,
        conversationMode: 'receptionist',
        createdAt: new Date().toISOString(),
      });
    }

    return voiceTwimlResponse(
      buildVoiceGreetingTwiml(greeting, gatherUrl, voiceSettings.gatherTimeoutSec)
    );
  }

  if (slug === 'twilio-voice' && voiceSettings.conversationMode === 'receptionist') {
    const session = input.voiceSessionStore
      ? await input.voiceSessionStore.get(callSid)
      : null;

    if (!session) {
      return voiceTwimlResponse(
        buildVoiceRepromptTwiml(gatherUrl, voiceSettings.gatherTimeoutSec)
      );
    }

    if (!isVoiceGatherCallback(ctx)) {
      return voiceTwimlResponse(
        buildVoiceRepromptTwiml(gatherUrl, session.gatherTimeoutSec)
      );
    }

    const updated = await input.voiceSessionStore!.incrementTurn(callSid);
    if (!updated) {
      return voiceTwimlResponse(buildVoiceHangupTwiml('Goodbye.'));
    }

    if (updated.turnCount > updated.maxTurns) {
      await input.voiceSessionStore!.delete(callSid);
      return voiceTwimlResponse(
        buildVoiceHangupTwiml('Thank you for calling. We have reached the maximum number of turns. Goodbye.')
      );
    }

    const payload = buildProviderTriggerOutput(adapter.normalize(ctx));
    captureProviderEvent(input.testCapture, target, input.req, inboundPayload, payload);

    if (!active) {
      return voiceTwimlResponse(
        buildConversationalTwiml({
          speakText: 'This workflow is not published yet. Please try again later.',
          gatherUrl,
          endCall: true,
          gatherTimeoutSec: updated.gatherTimeoutSec,
        })
      );
    }

    const startedAt = performance.now();
    const result = await executeViaEngine(
      input.executor,
      {
        tenantId: target.tenantId,
        workflowId: target.workflowId,
        entrypointNodeId: target.entrypointNodeId,
        payload,
        idempotencyKey: adapter.idempotencyKey(ctx),
        metadata: {
          provider: adapter.providerName,
          providerChannel: adapter.channel,
          resourceId,
          callSid,
          voiceTurn: updated.turnCount,
        },
      },
      input.runtimeReader
    ).catch((err: unknown) => {
      console.error('[ingress] voice gather engine error:', err);
      return { runId: '', status: 'failed' as const, nodeOutputs: undefined };
    });

    console.info('[ingress] voice gather timing', {
      callSid,
      turn: updated.turnCount,
      engineMs: Math.round(performance.now() - startedAt),
      status: result.status,
      agentIterations: readAgentIterations(result.nodeOutputs),
    });

    const voiceReply = resolveVoiceChannelReply(result.nodeOutputs, active.script, {
      respondNodeId: updated.voiceRespondNodeId,
      manifestLookup: input.manifestLookup,
    });
    const agentError = readAgentErrorMessage(result.nodeOutputs);

    if (!voiceReply?.speakText) {
      if (result.status === 'failed' && result.runId) {
        console.error('[ingress] voice gather run failed', {
          runId: result.runId,
          nodeIds: result.nodeOutputs ? Object.keys(result.nodeOutputs) : [],
          agentError,
        });
      }
      return voiceTwimlResponse(
        buildConversationalTwiml({
          speakText:
            agentError ??
            'Sorry, I did not catch that. Could you please repeat?',
          gatherUrl,
          endCall: false,
          gatherTimeoutSec: updated.gatherTimeoutSec,
        })
      );
    }

    if (voiceReply.endCall) {
      await input.voiceSessionStore!.delete(callSid);
    }

    return voiceTwimlResponse(
      buildConversationalTwiml({
        speakText: voiceReply.speakText,
        gatherUrl,
        endCall: voiceReply.endCall,
        gatherTimeoutSec: updated.gatherTimeoutSec,
      })
    );
  }

  const payload = buildProviderTriggerOutput(adapter.normalize(ctx));
  captureProviderEvent(input.testCapture, target, input.req, inboundPayload, payload);

  if (!active) {
    if (slug === 'twilio-voice') {
      return voiceTwimlResponse(buildVoiceGatherAckTwiml());
    }
    return {
      status: 200,
      body: { received: true, nodeId: target.entrypointNodeId, published: false },
    };
  }

  const result = await executeViaEngine(
    input.executor,
    {
      tenantId: target.tenantId,
      workflowId: target.workflowId,
      entrypointNodeId: target.entrypointNodeId,
      payload,
      idempotencyKey: adapter.idempotencyKey(ctx),
      metadata: {
        provider: adapter.providerName,
        providerChannel: adapter.channel,
        resourceId,
      },
    },
    input.runtimeReader
  );

  if (slug === 'twilio-voice') {
    return voiceTwimlResponse(buildVoiceGatherAckTwiml());
  }

  if (slug === 'whatsapp' && result.nodeOutputs) {
    const reply = resolveWhatsAppChannelReply(result.nodeOutputs, active.script, {
      manifestLookup: input.manifestLookup,
    });
    if (reply?.messageText) {
      const normalized = adapter.normalize(ctx);
      const triggerConfig = triggerNodeConfig(active.script, target.entrypointNodeId);
      const phoneNumberId = String(triggerConfig.phoneNumberId ?? resourceId);
      const credentialRef = target.binding.credentialRef ?? 'default';
      const accessToken =
        (typeof input.credentialReader.getAccessToken === 'function'
          ? await input.credentialReader.getAccessToken(
              target.tenantId,
              'trigger.whatsapp',
              credentialRef
            )
          : null) ??
        process.env.WHATSAPP_ACCESS_TOKEN ??
        null;

      if (accessToken) {
        try {
          await sendWhatsAppCloudText({
            phoneNumberId,
            accessToken,
            to: normalized.from,
            text: reply.messageText,
          });
        } catch (err) {
          console.error('[ingress] whatsapp reply send failed:', err);
        }
      } else {
        console.warn(
          '[ingress] whatsapp reply ready but no access token — store accessToken on trigger.whatsapp credential or set WHATSAPP_ACCESS_TOKEN'
        );
      }
    }
  }

  return {
    status: 200,
    body: { received: true, runId: result.runId, status: result.status },
  };
}

export function buildProviderWebhookUrl(
  apiOrigin: string,
  provider: string,
  subpath?: string
): string {
  const origin = apiOrigin.replace(/\/$/, '');
  if (subpath) return `${origin}/api/ingress/webhook/${provider}/${subpath}`;
  return `${origin}/api/ingress/webhook/${provider}`;
}

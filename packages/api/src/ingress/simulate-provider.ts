import {
  buildProviderWebhookUrl,
  handleProviderWebhook,
  normalizePhone,
  parseVoiceTriggerSettings,
  type CredentialReader,
  type EngineExecutor,
  type ProviderBindingRegistry,
  type RuntimeContextReader,
  type VoiceSessionStore,
  type WebhookTestCapture,
  type ManifestLookup,
} from '@flowforge/ingress';
import type { WorkflowScript } from '@flowforge/contracts';

type WorkflowStoreLike = {
  getActiveVersion: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ versionId: string; script: WorkflowScript } | null>;
  getDraft: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ script: WorkflowScript; layout: Record<string, unknown> } | null>;
};

export interface SimulateProviderTriggerInput {
  tenantId: string;
  workflowId: string;
  nodeId: string;
  message: string;
  callSid?: string;
}

export interface SimulateProviderTriggerDeps {
  workflowStore: WorkflowStoreLike;
  bindingRegistry: ProviderBindingRegistry;
  credentialReader: CredentialReader;
  executor: EngineExecutor;
  apiOrigin: string;
  testCapture?: WebhookTestCapture;
  runtimeReader?: RuntimeContextReader;
  voiceSessionStore?: VoiceSessionStore;
  manifestLookup?: ManifestLookup;
}

function findTriggerNode(
  script: WorkflowScript,
  nodeId: string
): { type: string; config: Record<string, unknown> } | null {
  const node = script.nodes.find((entry) => entry.id === nodeId);
  if (!node || !node.type.startsWith('trigger.')) return null;
  return { type: node.type, config: (node.config ?? {}) as Record<string, unknown> };
}

export async function simulateProviderTrigger(
  deps: SimulateProviderTriggerDeps,
  input: SimulateProviderTriggerInput
) {
  const draft = await deps.workflowStore.getDraft(input.tenantId, input.workflowId);
  const active = await deps.workflowStore.getActiveVersion(input.tenantId, input.workflowId);
  const script = draft?.script ?? active?.script;
  if (!script) {
    return { ok: false as const, status: 404, error: 'Workflow not found' };
  }

  const trigger = findTriggerNode(script, input.nodeId);
  if (!trigger) {
    return { ok: false as const, status: 404, error: 'Provider trigger node not found' };
  }

  const message = input.message.trim();
  if (!message) {
    return { ok: false as const, status: 400, error: 'Message is required' };
  }

  if (trigger.type === 'trigger.voice.twilio' || trigger.type === 'trigger.sms.twilio') {
    const phone = normalizePhone(String(trigger.config.phoneNumber ?? ''));
    if (!phone) {
      return {
        ok: false as const,
        status: 400,
        error: 'Configure the Twilio phone number on this trigger node, then publish the workflow.',
      };
    }

    const isVoice = trigger.type === 'trigger.voice.twilio';
    const ingressPath = isVoice
      ? '/api/ingress/webhook/twilio/voice/gather'
      : '/api/ingress/webhook/twilio';
    const webhookUrl = isVoice
      ? `${buildProviderWebhookUrl(deps.apiOrigin, 'twilio', 'voice')}/gather`
      : buildProviderWebhookUrl(deps.apiOrigin, 'twilio');

    const callSid = input.callSid ?? `CA-studio-sim-${Date.now()}`;

    if (isVoice && deps.voiceSessionStore) {
      const voiceSettings = parseVoiceTriggerSettings(trigger.config);
      const existing = await deps.voiceSessionStore.get(callSid);
      if (!existing && voiceSettings.conversationMode === 'receptionist') {
        await deps.voiceSessionStore.create({
          callSid,
          tenantId: input.tenantId,
          workflowId: input.workflowId,
          entrypointNodeId: input.nodeId,
          turnCount: 0,
          maxTurns: voiceSettings.maxTurns,
          gatherTimeoutSec: voiceSettings.gatherTimeoutSec,
          voiceRespondNodeId: voiceSettings.voiceRespondNodeId,
          conversationMode: 'receptionist',
          createdAt: new Date().toISOString(),
        });
      }
    }

    const body = isVoice
      ? {
          From: '+15017122661',
          To: phone,
          SpeechResult: message,
          CallSid: callSid,
          CallStatus: 'in-progress',
        }
      : {
          From: '+15017122661',
          To: phone,
          Body: message,
          MessageSid: `SM-studio-sim-${Date.now()}`,
        };

    const result = await handleProviderWebhook({
      providerRoute: 'twilio',
      subpath: isVoice ? 'voice' : undefined,
      req: {
        method: 'POST',
        headers: {},
        query: {},
        body,
        path: ingressPath,
      },
      url: webhookUrl,
      bindingRegistry: deps.bindingRegistry,
      credentialReader: deps.credentialReader,
      executor: deps.executor,
      workflowStore: deps.workflowStore,
      runtimeReader: deps.runtimeReader,
      voiceSessionStore: deps.voiceSessionStore,
      skipVerify: true,
      testCapture: deps.testCapture,
      manifestLookup: deps.manifestLookup,
      simulateTarget: {
        tenantId: input.tenantId,
        workflowId: input.workflowId,
        entrypointNodeId: input.nodeId,
        credentialRef: String(trigger.config.credentialRef ?? 'default'),
      },
    });

    if (result.status >= 400) {
      const error =
        typeof result.body?.error === 'string'
          ? result.body.error
          : `Simulate inbound failed (${result.status})`;
      return { ok: false as const, status: result.status, error };
    }

    return {
      ok: true as const,
      status: result.status,
      contentType: result.contentType,
      body: result.body,
      rawBody: result.rawBody,
      callSid: isVoice ? callSid : undefined,
    };
  }

  return {
    ok: false as const,
    status: 400,
    error: `Simulate inbound is not supported for ${trigger.type}`,
  };
}

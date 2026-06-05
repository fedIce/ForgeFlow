import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { WorkflowScript } from '@flowforge/contracts';
import { InMemoryChannelRegistry } from './registry/InMemoryChannelRegistry.js';
import { InMemoryProviderBindingRegistry } from './registry/InMemoryProviderBindingRegistry.js';
import { InMemoryVoiceSessionStore } from './voice/VoiceSessionStore.js';
import type { RuntimeContextReader, EngineExecutor } from './types.js';
import { handleProviderWebhook, type HandleProviderWebhookInput } from './provider-handler.js';

const tenantId = '660e8400-e29b-41d4-a716-446655440000';

function receptionistScript(): WorkflowScript {
  const workflowId = randomUUID();
  return {
    schemaVersion: '1.0.0',
    id: workflowId,
    name: 'Receptionist',
    entrypoints: ['node_trigger_1'],
    nodes: [
      {
        id: 'node_trigger_1',
        type: 'trigger.voice.twilio',
        config: {
          phoneNumber: '+15558675310',
          conversationMode: 'receptionist',
          maxTurns: 3,
          gatherTimeoutSec: 5,
          voiceRespondNodeId: 'node_respond_1',
          systemGreeting: 'Hello from receptionist.',
        },
      },
      {
        id: 'node_respond_1',
        type: 'action.voice.respond',
        inputBindings: {
          text: 'You said {{node_trigger_1.output.body_text}}',
          endCall: '{{node_respond_1.config.endCall}}',
        },
        config: { endCall: false },
      },
    ],
    edges: [
      {
        id: 'edge_1',
        sourceNode: 'node_trigger_1',
        sourceHandle: 'onSuccess',
        targetNode: 'node_respond_1',
      },
    ],
  };
}

async function setupReceptionistHandler(script: WorkflowScript) {
  const channelRegistry = new InMemoryChannelRegistry();
  const bindingRegistry = new InMemoryProviderBindingRegistry(channelRegistry);
  const voiceSessionStore = new InMemoryVoiceSessionStore();

  const channel = await channelRegistry.upsertChannel({
    id: randomUUID(),
    tenantId,
    channel: 'webhook',
    workflowId: script.id,
    entrypointNodeId: 'node_trigger_1',
    path: 'ingress/twilio/voice/+15558675310',
    publicToken: null,
    methods: ['POST'],
    allowedOrigins: [],
    status: 'active',
  });

  await bindingRegistry.upsertBinding({
    id: randomUUID(),
    tenantId,
    provider: 'twilio-voice',
    resourceId: '+15558675310',
    ingressChannelId: channel.id,
    credentialRef: 'default',
  });

  const executor = vi.fn(async () => ({
    runId: 'run-1',
    status: 'completed' as const,
  })) as unknown as EngineExecutor;

  const runtimeReader: RuntimeContextReader = {
    getContext: vi.fn(async () => ({
      nodeOutputs: {
        node_respond_1: {
          status: 'success',
          output: { speakText: 'You said table for two', endCall: false },
        },
      },
    })),
  };

  const workflowStore = {
    getActiveVersion: async () => ({ versionId: 'v1', script }),
    getDraft: async () => null,
  };

  const credentialReader = {
    getAuthToken: async () => 'test-token',
    getSecret: async () => null,
  };

  const base = {
    bindingRegistry,
    credentialReader,
    executor,
    workflowStore,
    runtimeReader,
    voiceSessionStore,
    skipVerify: true,
    url: 'http://127.0.0.1/api/ingress/webhook/twilio/voice/gather',
  } satisfies Omit<HandleProviderWebhookInput, 'providerRoute' | 'req'>;

  return { base, voiceSessionStore, executor, runtimeReader };
}

describe('handleProviderWebhook receptionist mode', () => {
  it('returns greeting TwiML on initial call and creates a voice session', async () => {
    const script = receptionistScript();
    const { base, voiceSessionStore } = await setupReceptionistHandler(script);

    const res = await handleProviderWebhook({
      ...base,
      providerRoute: 'twilio',
      subpath: 'voice',
      req: {
        method: 'POST',
        headers: {},
        query: {},
        path: '/api/ingress/webhook/twilio/voice',
        body: {
          From: '+15017122661',
          To: '+15558675310',
          CallSid: 'CA-test-ring',
          CallStatus: 'ringing',
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.rawBody).toContain('Hello from receptionist.');
    expect(res.rawBody).toContain('<Gather');
    const session = await voiceSessionStore.get('CA-test-ring');
    expect(session?.turnCount).toBe(0);
    expect(session?.conversationMode).toBe('receptionist');
  });

  it('returns Say and Gather when endCall is false', async () => {
    const script = receptionistScript();
    const { base, voiceSessionStore } = await setupReceptionistHandler(script);

    await voiceSessionStore.create({
      callSid: 'CA-test-gather',
      tenantId,
      workflowId: script.id,
      entrypointNodeId: 'node_trigger_1',
      turnCount: 0,
      maxTurns: 3,
      gatherTimeoutSec: 5,
      voiceRespondNodeId: 'node_respond_1',
      conversationMode: 'receptionist',
      createdAt: new Date().toISOString(),
    });

    const res = await handleProviderWebhook({
      ...base,
      providerRoute: 'twilio',
      subpath: 'voice',
      req: {
        method: 'POST',
        headers: {},
        query: {},
        path: '/api/ingress/webhook/twilio/voice/gather',
        body: {
          From: '+15017122661',
          To: '+15558675310',
          SpeechResult: 'table for two',
          CallSid: 'CA-test-gather',
          CallStatus: 'in-progress',
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.rawBody).toContain('You said table for two');
    expect(res.rawBody).toContain('<Gather');
    expect(res.rawBody).not.toContain('<Hangup');
    expect(await voiceSessionStore.get('CA-test-gather')).not.toBeNull();
  });

  it('returns hangup TwiML when endCall is true', async () => {
    const script = receptionistScript();
    const { base, voiceSessionStore, runtimeReader } = await setupReceptionistHandler(script);

    runtimeReader.getContext = vi.fn(async () => ({
      nodeOutputs: {
        node_respond_1: {
          status: 'success',
          output: { speakText: 'Your table is booked. Goodbye.', endCall: true },
        },
      },
    }));

    await voiceSessionStore.create({
      callSid: 'CA-test-hangup',
      tenantId,
      workflowId: script.id,
      entrypointNodeId: 'node_trigger_1',
      turnCount: 0,
      maxTurns: 3,
      gatherTimeoutSec: 5,
      voiceRespondNodeId: 'node_respond_1',
      conversationMode: 'receptionist',
      createdAt: new Date().toISOString(),
    });

    const res = await handleProviderWebhook({
      ...base,
      providerRoute: 'twilio',
      subpath: 'voice',
      req: {
        method: 'POST',
        headers: {},
        query: {},
        path: '/api/ingress/webhook/twilio/voice/gather',
        body: {
          From: '+15017122661',
          To: '+15558675310',
          SpeechResult: 'confirm please',
          CallSid: 'CA-test-hangup',
          CallStatus: 'in-progress',
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.rawBody).toContain('Your table is booked');
    expect(res.rawBody).toContain('<Hangup');
    expect(await voiceSessionStore.get('CA-test-hangup')).toBeNull();
  });

  it('hangs up when max turns exceeded', async () => {
    const script = receptionistScript();
    const { base, voiceSessionStore } = await setupReceptionistHandler(script);

    await voiceSessionStore.create({
      callSid: 'CA-test-max',
      tenantId,
      workflowId: script.id,
      entrypointNodeId: 'node_trigger_1',
      turnCount: 3,
      maxTurns: 3,
      gatherTimeoutSec: 5,
      voiceRespondNodeId: 'node_respond_1',
      conversationMode: 'receptionist',
      createdAt: new Date().toISOString(),
    });

    const res = await handleProviderWebhook({
      ...base,
      providerRoute: 'twilio',
      subpath: 'voice',
      req: {
        method: 'POST',
        headers: {},
        query: {},
        path: '/api/ingress/webhook/twilio/voice/gather',
        body: {
          From: '+15017122661',
          To: '+15558675310',
          SpeechResult: 'one more thing',
          CallSid: 'CA-test-max',
          CallStatus: 'in-progress',
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.rawBody).toContain('<Hangup');
    expect(res.rawBody).toContain('maximum number of turns');
  });

  it('speaks agent fallback text even when run status is failed', async () => {
    const script = receptionistScript();
    const { base, voiceSessionStore, runtimeReader } = await setupReceptionistHandler(script);

    runtimeReader.getContext = vi.fn(async () => ({
      node_trigger_1: { status: 'success', output: { body_text: 'table for two' } },
      node_ai_1: {
        status: 'success',
        output: { text: 'Stub agent response.', sessionId: 'sess', toolCalls: [], iterations: 1 },
      },
    }));

    await voiceSessionStore.create({
      callSid: 'CA-test-agent-fallback',
      tenantId,
      workflowId: script.id,
      entrypointNodeId: 'node_trigger_1',
      turnCount: 0,
      maxTurns: 3,
      gatherTimeoutSec: 5,
      voiceRespondNodeId: 'node_respond_1',
      conversationMode: 'receptionist',
      createdAt: new Date().toISOString(),
    });

    base.executor = vi.fn(async () => ({
      runId: 'run-failed',
      status: 'failed' as const,
    })) as unknown as EngineExecutor;

    const res = await handleProviderWebhook({
      ...base,
      providerRoute: 'twilio',
      subpath: 'voice',
      req: {
        method: 'POST',
        headers: {},
        query: {},
        path: '/api/ingress/webhook/twilio/voice/gather',
        body: {
          From: '+15017122661',
          To: '+15558675310',
          SpeechResult: 'table for two',
          CallSid: 'CA-test-agent-fallback',
          CallStatus: 'in-progress',
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.rawBody).toContain('Stub agent response.');
    expect(res.rawBody).not.toContain('did not catch that');
  });

  it('speaks configured agent error instead of generic reprompt', async () => {
    const script = receptionistScript();
    const { base, voiceSessionStore, runtimeReader } = await setupReceptionistHandler(script);

    runtimeReader.getContext = vi.fn(async () => ({
      node_trigger_1: { status: 'success', output: { body_text: 'table for two' } },
      node_ai_1: {
        status: 'error',
        error: { message: 'Gemini API key not configured. Add it in Credentials or set GEMINI_API_KEY.' },
      },
    }));

    await voiceSessionStore.create({
      callSid: 'CA-test-agent-error',
      tenantId,
      workflowId: script.id,
      entrypointNodeId: 'node_trigger_1',
      turnCount: 0,
      maxTurns: 3,
      gatherTimeoutSec: 5,
      voiceRespondNodeId: 'node_respond_1',
      conversationMode: 'receptionist',
      createdAt: new Date().toISOString(),
    });

    base.executor = vi.fn(async () => ({
      runId: 'run-agent-error',
      status: 'failed' as const,
    })) as unknown as EngineExecutor;

    const res = await handleProviderWebhook({
      ...base,
      providerRoute: 'twilio',
      subpath: 'voice',
      req: {
        method: 'POST',
        headers: {},
        query: {},
        path: '/api/ingress/webhook/twilio/voice/gather',
        body: {
          From: '+15017122661',
          To: '+15558675310',
          SpeechResult: 'table for two',
          CallSid: 'CA-test-agent-error',
          CallStatus: 'in-progress',
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.rawBody).toContain('assistant is not configured');
    expect(res.rawBody).not.toContain('did not catch that');
  });

  it('speaks voice from agent toolCalls when using action.voice.speak', async () => {
    const script = receptionistScript();
    const { base, voiceSessionStore, runtimeReader } = await setupReceptionistHandler(script);

    runtimeReader.getContext = vi.fn(async () => ({
      node_trigger_1: { status: 'success', output: { body_text: 'table for two' } },
      node_ai_1: {
        status: 'success',
        output: {
          text: 'Done.',
          toolCalls: [
            {
              toolNodeId: 'node_voice_speak_1',
              output: { speakText: 'Perfect, table for two.', endCall: false, channel: 'voice' },
            },
          ],
        },
      },
    }));

    await voiceSessionStore.create({
      callSid: 'CA-test-speak-tool',
      tenantId,
      workflowId: script.id,
      entrypointNodeId: 'node_trigger_1',
      turnCount: 0,
      maxTurns: 3,
      gatherTimeoutSec: 5,
      voiceRespondNodeId: 'node_respond_1',
      conversationMode: 'receptionist',
      createdAt: new Date().toISOString(),
    });

    base.executor = vi.fn(async () => ({
      runId: 'run-speak-tool',
      status: 'completed' as const,
    })) as unknown as EngineExecutor;

    const res = await handleProviderWebhook({
      ...base,
      manifestLookup: {
        getChannelDelivery(nodeType: string) {
          if (nodeType === 'action.voice.speak') return 'voice';
          return undefined;
        },
      },
      providerRoute: 'twilio',
      subpath: 'voice',
      req: {
        method: 'POST',
        headers: {},
        query: {},
        path: '/api/ingress/webhook/twilio/voice/gather',
        body: {
          From: '+15017122661',
          To: '+15558675310',
          SpeechResult: 'table for two',
          CallSid: 'CA-test-speak-tool',
          CallStatus: 'in-progress',
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.rawBody).toContain('Perfect, table for two.');
    expect(res.rawBody).toContain('<Gather');
  });
});

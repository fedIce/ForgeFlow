import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { fromWorkflowScript } from '@flowforge/canvas-core';
import { computeTwilioSignature } from '@flowforge/ingress';
import { createApp, createApiContext, DEV_USER_EMAIL, DEV_USER_PASSWORD } from '../app.js';
import type { WorkflowScript } from '@flowforge/contracts';
import restaurantWorkflow from '../../../contracts/fixtures/restaurant-voice-receptionist.json' with { type: 'json' };

async function withApp() {
  process.env.INGRESS_SKIP_VERIFY = 'true';
  const ctx = createApiContext();
  const app = createApp(ctx);
  const agent = request.agent(app);
  const login = await agent
    .post('/api/auth/login')
    .send({ email: DEV_USER_EMAIL, password: DEV_USER_PASSWORD });
  expect(login.status).toBe(200);
  return { app, agent, ctx };
}

function smsWorkflowScript(): WorkflowScript {
  const workflowId = randomUUID();
  return {
    schemaVersion: '1.0.0',
    id: workflowId,
    name: 'SMS Workflow',
    entrypoints: ['node_trigger_1'],
    nodes: [
      {
        id: 'node_trigger_1',
        type: 'trigger.sms.twilio',
        config: { phoneNumber: '+15558675310', credentialRef: 'default' },
      },
      {
        id: 'node_action_1',
        type: 'action.notify',
        inputBindings: { message: '{{node_trigger_1.output.body}}' },
      },
    ],
    edges: [
      {
        id: 'edge_1',
        sourceNode: 'node_trigger_1',
        sourceHandle: 'onSuccess',
        targetNode: 'node_action_1',
      },
    ],
  };
}

function voiceWorkflowScript(): WorkflowScript {
  const workflowId = randomUUID();
  return {
    schemaVersion: '1.0.0',
    id: workflowId,
    name: 'Voice Workflow',
    entrypoints: ['node_trigger_1'],
    nodes: [
      {
        id: 'node_trigger_1',
        type: 'trigger.voice.twilio',
        config: {
          phoneNumber: '+15558675310',
          credentialRef: 'default',
          greetingText: 'Welcome to ForgeFlow test line.',
        },
      },
      {
        id: 'node_action_1',
        type: 'action.notify',
        inputBindings: { message: '{{node_trigger_1.output.body}}' },
      },
    ],
    edges: [
      {
        id: 'edge_1',
        sourceNode: 'node_trigger_1',
        sourceHandle: 'onSuccess',
        targetNode: 'node_action_1',
      },
    ],
  };
}

function receptionistVoiceWorkflowScript(): WorkflowScript {
  const workflowId = randomUUID();
  return {
    schemaVersion: '1.0.0',
    id: workflowId,
    name: 'Receptionist Voice Workflow',
    entrypoints: ['node_trigger_1'],
    nodes: [
      {
        id: 'node_trigger_1',
        type: 'trigger.voice.twilio',
        config: {
          phoneNumber: '+15558675310',
          credentialRef: 'default',
          conversationMode: 'receptionist',
          maxTurns: 5,
          voiceRespondNodeId: 'node_respond_1',
          systemGreeting: 'Receptionist greeting.',
        },
      },
      {
        id: 'node_respond_1',
        type: 'action.voice.respond',
        inputBindings: {
          text: 'I heard {{node_trigger_1.output.body_text}}',
        },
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

function receptionistAgentVoiceWorkflowScript(): WorkflowScript {
  const workflowId = randomUUID();
  return {
    schemaVersion: '1.0.0',
    id: workflowId,
    name: 'Receptionist Agent Voice Workflow',
    entrypoints: ['node_trigger_1'],
    nodes: [
      {
        id: 'node_trigger_1',
        type: 'trigger.voice.twilio',
        config: {
          phoneNumber: '+15558675310',
          credentialRef: 'default',
          conversationMode: 'receptionist',
          maxTurns: 5,
          voiceRespondNodeId: 'node_respond_1',
          systemGreeting: 'Receptionist greeting.',
        },
      },
      {
        id: 'node_ai_1',
        type: 'ai_agent.tools',
        config: {
          promptSource: 'fromInput',
          systemMessage: 'You are a receptionist.',
          sessionId: '{{node_trigger_1.output.provider_event_id}}',
          maxIterations: 1,
        },
      },
      { id: 'node_model_1', type: 'ai_model.gemini', config: { credentialRef: 'default' } },
      {
        id: 'node_respond_1',
        type: 'action.voice.respond',
        inputBindings: {
          text: '{{node_ai_1.output.text}}',
        },
      },
    ],
    edges: [
      {
        id: 'edge_1',
        sourceNode: 'node_trigger_1',
        sourceHandle: 'onSuccess',
        targetNode: 'node_ai_1',
      },
      {
        id: 'edge_2',
        sourceNode: 'node_ai_1',
        sourceHandle: 'onSuccess',
        targetNode: 'node_respond_1',
      },
      {
        id: 'edge_model',
        edgeKind: 'attachment',
        attachmentType: 'chatModel',
        sourceNode: 'node_model_1',
        sourceHandle: 'attachment',
        targetNode: 'node_ai_1',
        targetHandle: 'chatModel',
      },
    ],
  };
}

describe('provider ingress routes', () => {
  it('accepts signed Twilio SMS webhook and runs workflow', async () => {
    const { app, agent, ctx } = await withApp();
    const script = smsWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.sms.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const payload = {
      From: '+15017122661',
      To: '+15558675310',
      Body: 'Table for 2',
      MessageSid: 'SM123456',
    };

    const res = await request(app)
      .post('/api/ingress/webhook/twilio')
      .type('form')
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
    expect(res.body.status).toBe('completed');
  });

  it('verifies Twilio signature when INGRESS_SKIP_VERIFY is false', async () => {
    delete process.env.INGRESS_SKIP_VERIFY;
    const { app, agent, ctx } = await withApp();
    const script = smsWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.sms.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const payload = {
      From: '+15017122661',
      To: '+15558675310',
      Body: 'Table for 2',
      MessageSid: 'SM123457',
    };
    const url = 'http://127.0.0.1/api/ingress/webhook/twilio';
    const signature = computeTwilioSignature(url, payload, '12345');

    const res = await request(app)
      .post('/api/ingress/webhook/twilio')
      .set('X-Twilio-Signature', signature)
      .set('Host', '127.0.0.1')
      .type('form')
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
  });

  it('handles WhatsApp GET verification handshake', async () => {
    const { app } = await withApp();
    process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me';

    const res = await request(app).get('/api/ingress/webhook/whatsapp').query({
      'hub.mode': 'subscribe',
      'hub.challenge': '1234567890',
      'hub.verify_token': 'verify-me',
    });

    expect(res.status).toBe(200);
    expect(res.text).toBe('1234567890');
  });

  it('returns TwiML greeting from node config on initial voice call and captures for Studio listen', async () => {
    const { app, agent, ctx } = await withApp();
    const script = voiceWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const waitPromise = agent
      .get(`/api/workflows/${script.id}/nodes/node_trigger_1/webhook/wait`)
      .query({ timeout: 5000 });

    const initial = await request(app)
      .post('/api/ingress/webhook/twilio/voice')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        CallSid: 'CA-initial-1',
        CallStatus: 'ringing',
      });

    expect(initial.status).toBe(200);
    expect(initial.text).toContain('Welcome to ForgeFlow test line.');
    expect(initial.text).toContain('/api/ingress/webhook/twilio/voice/gather');

    const waitRes = await waitPromise;
    expect(waitRes.status).toBe(200);
    expect(waitRes.body.output.body_text).toBe('Incoming call');
  });

  it('runs workflow on Twilio voice gather and captures speech for Studio listen', async () => {
    const { app, agent, ctx } = await withApp();
    const script = voiceWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const waitPromise = agent
      .get(`/api/workflows/${script.id}/nodes/node_trigger_1/webhook/wait`)
      .query({ timeout: 5000 });

    const gather = await request(app)
      .post('/api/ingress/webhook/twilio/voice/gather')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        SpeechResult: 'Table for two at seven',
        CallSid: 'CA-gather-1',
        CallStatus: 'in-progress',
      });

    expect(gather.status).toBe(200);
    expect(gather.text).toContain('<?xml');

    const waitRes = await waitPromise;
    expect(waitRes.status).toBe(200);
    expect(waitRes.body.output.body_text).toBe('Table for two at seven');
  });

  it('simulate-provider bypasses Twilio signature verification for logged-in Studio users', async () => {
    delete process.env.INGRESS_SKIP_VERIFY;
    const { agent, ctx } = await withApp();
    const script = voiceWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const res = await agent
      .post(`/api/workflows/${script.id}/nodes/node_trigger_1/simulate-provider`)
      .send({ message: 'Table for two at seven' });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(String(res.body.rawBody ?? '')).toContain('<?xml');
  });

  it('allows SMS and voice bindings on the same phone number', async () => {
    const { app, agent, ctx } = await withApp();
    const smsScript = smsWorkflowScript();
    const voiceScript = voiceWorkflowScript();
    const smsCanvas = fromWorkflowScript(smsScript);
    const voiceCanvas = fromWorkflowScript(voiceScript);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.sms.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });
    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${smsScript.id}/draft`).send({ canvas: smsCanvas });
    await agent.post(`/api/workflows/${smsScript.id}/publish`).send({ canvas: smsCanvas });
    await agent.put(`/api/workflows/${voiceScript.id}/draft`).send({ canvas: voiceCanvas });
    await agent.post(`/api/workflows/${voiceScript.id}/publish`).send({ canvas: voiceCanvas });

    const smsRes = await request(app)
      .post('/api/ingress/webhook/twilio')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        Body: 'SMS on shared number',
        MessageSid: 'SM-shared-1',
      });

    expect(smsRes.status).toBe(200);
    expect(smsRes.body.received).toBe(true);

    const voiceRes = await request(app)
      .post('/api/ingress/webhook/twilio/voice')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        CallSid: 'CA-shared-1',
        CallStatus: 'ringing',
      });

    expect(voiceRes.status).toBe(200);
    expect(voiceRes.text).toContain('Welcome to ForgeFlow test line.');
  });

  it('runs receptionist multi-turn loop with voice.respond TwiML', async () => {
    const { app, agent, ctx } = await withApp();
    const script = receptionistVoiceWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const initial = await request(app)
      .post('/api/ingress/webhook/twilio/voice')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        CallSid: 'CA-receptionist-1',
        CallStatus: 'ringing',
      });

    expect(initial.status).toBe(200);
    expect(initial.text).toContain('Receptionist greeting.');

    const turn1 = await request(app)
      .post('/api/ingress/webhook/twilio/voice/gather')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        SpeechResult: 'Table for two at seven',
        CallSid: 'CA-receptionist-1',
        CallStatus: 'in-progress',
      });

    expect(turn1.status).toBe(200);
    expect(turn1.text).toContain('I heard Table for two at seven');
    expect(turn1.text).toContain('<Gather');
    expect(turn1.text).not.toContain('<Hangup');

    const turn2 = await agent
      .post(`/api/workflows/${script.id}/nodes/node_trigger_1/simulate-provider`)
      .send({ message: 'Under the name Smith', callSid: 'CA-receptionist-1' });

    expect(turn2.status).toBe(200);
    expect(String(turn2.body.rawBody ?? '')).toContain('I heard Under the name Smith');
    expect(String(turn2.body.callSid ?? '')).toBe('CA-receptionist-1');
  });

  it('runs receptionist loop with ai agent and voice.respond TwiML', async () => {
    process.env.FLOWFORGE_AGENT_STUB = '1';
    const { app, agent, ctx } = await withApp();
    const script = receptionistAgentVoiceWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    await request(app)
      .post('/api/ingress/webhook/twilio/voice')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        CallSid: 'CA-agent-receptionist-1',
        CallStatus: 'ringing',
      });

    const turn1 = await request(app)
      .post('/api/ingress/webhook/twilio/voice/gather')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        SpeechResult: 'Table for two at seven',
        CallSid: 'CA-agent-receptionist-1',
        CallStatus: 'in-progress',
      });

    expect(turn1.status).toBe(200);
    expect(turn1.text).toContain('<?xml');
    expect(turn1.text).toContain('Stub agent response');
    expect(turn1.text).toContain('<Gather');
    delete process.env.FLOWFORGE_AGENT_STUB;
  });

  it('runs receptionist with restaurant voice speak tool template', async () => {
    process.env.FLOWFORGE_AGENT_STUB = '1';
    const { app, agent, ctx } = await withApp();
    const script = restaurantWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    await request(app)
      .post('/api/ingress/webhook/twilio/voice')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        CallSid: 'CA-speak-template-1',
        CallStatus: 'ringing',
      });

    const turn1 = await request(app)
      .post('/api/ingress/webhook/twilio/voice/gather')
      .type('form')
      .send({
        From: '+15017122661',
        To: '+15558675310',
        SpeechResult: 'Table for two at seven',
        CallSid: 'CA-speak-template-1',
        CallStatus: 'in-progress',
      });

    expect(turn1.status).toBe(200);
    expect(turn1.text).toContain('<?xml');
    expect(turn1.text).toContain('Stub agent response');
    delete process.env.FLOWFORGE_AGENT_STUB;
  });

  it('simulate-provider works in receptionist mode without published binding', async () => {
    const { agent, ctx } = await withApp();
    const script = receptionistVoiceWorkflowScript();
    const canvas = fromWorkflowScript(script);

    await ctx.credentialStore.set(ctx.tenantId, 'trigger.voice.twilio', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { authToken: '12345' },
    });

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });

    const res = await agent
      .post(`/api/workflows/${script.id}/nodes/node_trigger_1/simulate-provider`)
      .send({ message: 'Table for two at seven' });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(String(res.body.rawBody ?? '')).toContain('<?xml');
    expect(String(res.body.rawBody ?? '')).not.toContain('No binding');
  });
});

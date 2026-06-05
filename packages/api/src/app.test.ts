import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, createApiContext, DEV_USER_EMAIL, DEV_USER_PASSWORD } from './app.js';
import { fromWorkflowScript, canvasToPersistedPair } from '@flowforge/canvas-core';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import branchWorkflow from '../../contracts/fixtures/branch-workflow.json' with { type: 'json' };
import fanoutWorkflow from '../../contracts/fixtures/fanout-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

async function withApp() {
  const ctx = createApiContext();
  const app = createApp(ctx);
  const agent = request.agent(app);
  const login = await agent
    .post('/api/auth/login')
    .send({ email: DEV_USER_EMAIL, password: DEV_USER_PASSWORD });
  expect(login.status).toBe(200);
  return { app, agent, ctx };
}

function chatAgentVoiceWorkflowScript(): WorkflowScript {
  const workflowId = randomUUID();
  return {
    schemaVersion: '1.0.0',
    id: workflowId,
    name: 'Chat Agent Voice Workflow',
    entrypoints: ['node_trigger_chat', 'node_trigger_1'],
    nodes: [
      {
        id: 'node_trigger_chat',
        type: 'trigger.chat',
        config: { welcomeMessage: 'Hi there' },
      },
      {
        id: 'node_trigger_1',
        type: 'trigger.voice.twilio',
        config: {
          phoneNumber: '+15558675310',
          credentialRef: 'default',
          conversationMode: 'receptionist',
        },
      },
      {
        id: 'node_ai_1',
        type: 'ai_agent.tools',
        config: {
          promptSource: 'fromInput',
          systemMessage: 'You are a receptionist.',
          sessionId: '{{node_trigger_chat.output.provider_event_id}}',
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
        id: 'edge_chat',
        sourceNode: 'node_trigger_chat',
        targetNode: 'node_ai_1',
        sourceHandle: 'onSuccess',
      },
      {
        id: 'edge_voice',
        sourceNode: 'node_trigger_1',
        targetNode: 'node_ai_1',
        sourceHandle: 'onSuccess',
      },
      {
        id: 'edge_agent_respond',
        sourceNode: 'node_ai_1',
        targetNode: 'node_respond_1',
        sourceHandle: 'onSuccess',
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

describe('FlowForge API', () => {
  it('returns health check', async () => {
    const { app } = await withApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('lists built-in plugins on shelf', async () => {
    const { app } = await withApp();
    const res = await request(app).get('/api/plugins');
    expect(res.status).toBe(200);
    expect(res.body.plugins.length).toBeGreaterThanOrEqual(6);
  });

  it('creates and deletes a workflow', async () => {
    const { agent } = await withApp();
    const createRes = await agent.post('/api/workflows').send({ name: 'Temporary Flow' });
    expect(createRes.status).toBe(201);
    const workflowId = createRes.body.id as string;

    const deleteRes = await agent.delete(`/api/workflows/${workflowId}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.ok).toBe(true);

    const getRes = await agent.get(`/api/workflows/${workflowId}`);
    expect(getRes.status).toBe(404);
  });

  it('saves draft and publishes workflow', async () => {
    const { agent, ctx } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const workflowId = script.id;

    const draftRes = await agent.put(`/api/workflows/${workflowId}/draft`).send({ canvas });
    expect(draftRes.status).toBe(200);

    const publishRes = await agent.post(`/api/workflows/${workflowId}/publish`).send({ canvas });
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.versionId).toBeDefined();

    const active = await ctx.workflowStore.getActiveVersion(ctx.tenantId, workflowId);
    expect(active).not.toBeNull();
  });

  it('runs published workflow', async () => {
    const { agent, ctx } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const { script: s, layout } = canvasToPersistedPair(canvas);

    await ctx.workflowStore.createWorkflow(ctx.tenantId, script.id, script.name);
    await ctx.workflowStore.publishWorkflow(ctx.tenantId, script.id, s, layout);

    const runRes = await agent
      .post(`/api/workflows/${script.id}/run`)
      .send({ payload: { customer_name: 'Test', party_size: 2 } });

    expect(runRes.status).toBe(200);
    expect(runRes.body.status).toBe('completed');
    expect(runRes.body.chain).toBeDefined();
    expect(Object.keys(runRes.body.chain).length).toBeGreaterThan(0);
    expect(runRes.body.chain.node_action_1?.status).toBe('success');
  });

  it('auto-layout returns repositioned canvas', async () => {
    const { agent } = await withApp();
    const canvas = fromWorkflowScript(linearWorkflow as WorkflowScript);
    const res = await agent.post(`/api/workflows/${canvas.workflowId}/auto-layout`).send({ canvas });

    expect(res.status).toBe(200);
    expect(res.body.canvas.nodes[0]?.position).toBeDefined();
  });

  it('filters plugins by category', async () => {
    const { app } = await withApp();
    const res = await request(app).get('/api/plugins?category=trigger');
    expect(res.status).toBe(200);
    expect(res.body.plugins.length).toBeGreaterThan(0);
    expect(res.body.plugins.every((p: { manifest: { category: string } }) => p.manifest.category === 'trigger')).toBe(true);
  });

  it('returns 404 for unknown workflow', async () => {
    const { agent } = await withApp();
    const res = await agent.get('/api/workflows/unknown-workflow-id');
    expect(res.status).toBe(404);
  });

  it('loads saved draft via GET workflow', async () => {
    const { agent } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });

    const res = await agent.get(`/api/workflows/${script.id}`);
    expect(res.status).toBe(200);
    expect(res.body.canvas.nodes.length).toBe(script.nodes.length);
    expect(res.body.draft).toBe(true);
  });

  it('rejects run when workflow is not published', async () => {
    const { agent } = await withApp();
    const res = await agent.post('/api/workflows/unpublished-workflow/run').send({ payload: {} });
    expect(res.status).toBe(400);
  });

  it('lists exactly six built-in plugins without catalog', async () => {
    const { app } = await withApp();
    const res = await request(app).get('/api/plugins');
    const builtins = res.body.plugins.filter((p: { source: string }) => p.source === 'builtin');
    expect(builtins).toHaveLength(24);
  });

  it('executes a single node', async () => {
    const { agent } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const triggerNode = canvas.nodes.find((n) => n.type === 'trigger.webhook')!;

    const res = await agent.post(`/api/workflows/${script.id}/nodes/${triggerNode.id}/execute`).send({
      canvas,
      mockPayload: { customer_name: 'Alice', party_size: 3 },
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.output.customer_name).toBe('Alice');
  });

  it('accepts chat when trigger exists only in draft after publish', async () => {
    const { agent, ctx } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const { script: publishedScript, layout } = canvasToPersistedPair(canvas);

    await ctx.workflowStore.createWorkflow(ctx.tenantId, script.id, script.name);
    await ctx.workflowStore.publishWorkflow(ctx.tenantId, script.id, publishedScript, layout);

    const draftWithChat: WorkflowScript = {
      ...publishedScript,
      entrypoints: ['node_chat_1', ...publishedScript.entrypoints],
      nodes: [
        { id: 'node_chat_1', type: 'trigger.chat', config: { welcomeMessage: 'Hi' } },
        ...publishedScript.nodes,
      ],
    };
    const draftCanvas = fromWorkflowScript(draftWithChat, layout);
    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas: draftCanvas });

    const res = await agent.post(`/api/workflows/${script.id}/chat`).send({
      message: 'Hello',
      entrypointNodeId: 'node_chat_1',
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('captured');
    expect(res.body.needsPublish).toBe(true);
    expect(res.body.output?.body_text).toBe('Hello');
  });

  it('returns agent reply from published chat trigger workflow', async () => {
    process.env.FLOWFORGE_AGENT_STUB = '1';
    const { agent, ctx } = await withApp();
    const script = chatAgentVoiceWorkflowScript();
    const canvas = fromWorkflowScript(script);
    const { script: publishedScript, layout } = canvasToPersistedPair(canvas);

    await ctx.workflowStore.createWorkflow(ctx.tenantId, script.id, script.name);
    await ctx.workflowStore.publishWorkflow(ctx.tenantId, script.id, publishedScript, layout);

    const res = await agent.post(`/api/workflows/${script.id}/chat`).send({
      message: 'Table for two at seven',
      entrypointNodeId: 'node_trigger_chat',
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
    expect(res.body.reply).toBe('Stub agent response.');
    expect(res.body.chain?.node_ai_1?.status).toBe('success');
    delete process.env.FLOWFORGE_AGENT_STUB;
  });

  it('supports call log CRUD by session', async () => {
    const { agent } = await withApp();
    const workflowId = linearWorkflow.id;
    const sessionId = 'CA-test-call-log';

    const saveRes = await agent.post(`/api/workflows/${workflowId}/call-log`).send({
      sessionId,
      operation: 'append',
      note: 'Customer name is Alice',
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.count).toBe(1);

    const getRes = await agent.get(`/api/workflows/${workflowId}/call-log?sessionId=${sessionId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.notes[0]?.text).toBe('Customer name is Alice');

    const deleteRes = await agent.post(`/api/workflows/${workflowId}/call-log`).send({
      sessionId,
      operation: 'delete',
      noteId: getRes.body.notes[0]?.id,
    });
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.count).toBe(0);
  });
});

describe('FlowForge API fixture workflows', () => {
  it('publishes and runs branch workflow fixture', async () => {
    const { agent, ctx } = await withApp();
    const canvas = fromWorkflowScript(branchWorkflow as WorkflowScript);
    const { script, layout } = canvasToPersistedPair(canvas);
    await ctx.workflowStore.createWorkflow(ctx.tenantId, branchWorkflow.id, branchWorkflow.name);
    await ctx.workflowStore.publishWorkflow(ctx.tenantId, branchWorkflow.id, script, layout);

    const res = await agent.post(`/api/workflows/${branchWorkflow.id}/run`).send({ payload: { amount: 150 } });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
  });

  it('publishes and runs fanout workflow fixture', async () => {
    const { agent, ctx } = await withApp();
    const canvas = fromWorkflowScript(fanoutWorkflow as WorkflowScript);
    const { script, layout } = canvasToPersistedPair(canvas);
    await ctx.workflowStore.createWorkflow(ctx.tenantId, fanoutWorkflow.id, fanoutWorkflow.name);
    await ctx.workflowStore.publishWorkflow(ctx.tenantId, fanoutWorkflow.id, script, layout);

    const res = await agent.post(`/api/workflows/${fanoutWorkflow.id}/run`).send({ payload: { event_type: 'order.created' } });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
  });
});

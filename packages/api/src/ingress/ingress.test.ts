import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, createApiContext, DEV_USER_EMAIL, DEV_USER_PASSWORD } from '../app.js';
import { fromWorkflowScript } from '@flowforge/canvas-core';
import linearWorkflow from '../../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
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

async function publishLinearWorkflow(agent: ReturnType<typeof request.agent>) {
  const script = linearWorkflow as WorkflowScript;
  const canvas = fromWorkflowScript(script);
  const triggerNode = canvas.nodes.find((n) => n.type === 'trigger.webhook')!;
  await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
  await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });
  return { script, canvas, triggerNode };
}

describe('ingress routes', () => {
  it('widget POST runs published workflow via ingress API', async () => {
    const { app, agent } = await withApp();
    const { script, triggerNode } = await publishLinearWorkflow(agent);

    const widgetRes = await agent.post(`/api/workflows/${script.id}/widget`).send({
      entrypointNodeId: triggerNode.id,
    });
    expect(widgetRes.status).toBe(201);
    expect(widgetRes.body.token).toBeTruthy();

    const configRes = await request(app)
      .get('/api/widgets/config')
      .query({ token: widgetRes.body.token });
    expect(configRes.status).toBe(200);
    expect(configRes.body.fields.length).toBeGreaterThan(0);

    const ingressRes = await request(app)
      .post('/api/ingress/widget')
      .send({
        token: widgetRes.body.token,
        fields: { customer_name: 'Widget User', party_size: 5 },
      });
    expect(ingressRes.status).toBe(200);
    expect(ingressRes.body.received).toBe(true);
    expect(ingressRes.body.status).toBe('completed');
  });

  it('returns 501 for unknown provider webhook routes', async () => {
    const { app } = await withApp();
    const res = await request(app).post('/api/ingress/webhook/unknown-provider').send({});
    expect(res.status).toBe(404);
  });

  it('captures widget submission for webhook listen in Studio', async () => {
    const { app, agent, ctx } = await withApp();
    const { script, triggerNode } = await publishLinearWorkflow(agent);

    const widgetRes = await agent.post(`/api/workflows/${script.id}/widget`).send({
      entrypointNodeId: triggerNode.id,
    });
    expect(widgetRes.status).toBe(201);

    const waitPromise = ctx.webhookTestCapture.waitForEvent(script.id, triggerNode.id, 5_000);

    const ingressRes = await request(app)
      .post('/api/ingress/widget')
      .send({
        token: widgetRes.body.token,
        fields: { customer_name: 'Widget Listener', party_size: 3 },
      });
    expect(ingressRes.status).toBe(200);

    const captured = await waitPromise;
    expect(captured?.output.customer_name).toBe('Widget Listener');
    expect(captured?.output.party_size).toBe(3);
  });

  it('allows widget CORS preflight from opaque null origin', async () => {
    const { app, agent } = await withApp();
    const { script, triggerNode } = await publishLinearWorkflow(agent);

    const widgetRes = await agent.post(`/api/workflows/${script.id}/widget`).send({
      entrypointNodeId: triggerNode.id,
    });
    expect(widgetRes.status).toBe(201);

    const preflight = await request(app)
      .options('/api/ingress/widget')
      .set('Origin', 'null')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-flowforge-widget-token');

    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('null');
  });
});

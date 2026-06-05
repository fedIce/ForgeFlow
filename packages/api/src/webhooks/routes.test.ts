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

describe('webhook routes', () => {
  it('captures test webhook requests and exposes them via wait endpoint', async () => {
    const { app, agent } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const triggerNode = canvas.nodes.find((n) => n.type === 'trigger.webhook')!;

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });

    const waitPromise = agent
      .get(`/api/workflows/${script.id}/nodes/${triggerNode.id}/webhook/wait`)
      .query({ timeout: 5000 });

    await new Promise((resolve) => setTimeout(resolve, 100));

    const hookRes = await request(app)
      .post(`/api/hooks/test/${script.id}/bookings`)
      .send({ customer_name: 'Alice', party_size: 2 });

    expect(hookRes.status).toBe(200);
    expect(hookRes.body.received).toBe(true);

    const waitRes = await waitPromise;
    expect(waitRes.status).toBe(200);
    expect(waitRes.body.output.customer_name).toBe('Alice');
    expect(waitRes.body.output.party_size).toBe(2);
  });

  it('returns 404 when webhook path does not match any trigger', async () => {
    const { app, agent } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });

    const res = await request(app).post(`/api/hooks/test/${script.id}/unknown-path`).send({});
    expect(res.status).toBe(404);
    expect(res.body.error).toContain('No webhook trigger registered');
  });

  it('runs published workflow on production webhook URL', async () => {
    const { app, agent } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const res = await request(app)
      .post(`/api/hooks/${script.id}/bookings`)
      .send({ customer_name: 'Bob', party_size: 3 });

    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
    expect(res.body.status).toBe('completed');
  });

  it('runs published workflow on test webhook URL while still capturing for Studio', async () => {
    const { app, agent } = await withApp();
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);

    await agent.put(`/api/workflows/${script.id}/draft`).send({ canvas });
    await agent.post(`/api/workflows/${script.id}/publish`).send({ canvas });

    const res = await request(app)
      .post(`/api/hooks/test/${script.id}/bookings`)
      .send({ customer_name: 'Carol', party_size: 4 });

    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
    expect(res.body.status).toBe('completed');
    expect(res.body.runId).toBeTruthy();
  });
});

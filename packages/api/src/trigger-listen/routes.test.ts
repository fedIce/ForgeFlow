import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, createApiContext, DEV_USER_EMAIL, DEV_USER_PASSWORD } from '../app.js';

async function withApp() {
  const ctx = createApiContext();
  const app = createApp(ctx);
  const agent = request.agent(app);
  const login = await agent
    .post('/api/auth/login')
    .send({ email: DEV_USER_EMAIL, password: DEV_USER_PASSWORD });
  expect(login.status).toBe(200);
  return { agent, workflowId: '11111111-1111-1111-1111-111111111111' };
}

describe('trigger listen routes', () => {
  it('starts, reads, and stops a trigger listen session', async () => {
    const { agent, workflowId } = await withApp();

    const start = await agent
      .put(`/api/workflows/${workflowId}/nodes/node_trigger_1/trigger-listen`)
      .send({ published: true });
    expect(start.status).toBe(200);
    expect(start.body).toMatchObject({
      listening: true,
      nodeId: 'node_trigger_1',
      published: true,
    });
    expect(start.body.sessions).toHaveLength(1);

    const status = await agent.get(`/api/workflows/${workflowId}/trigger-listen`);
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({
      listening: true,
      nodeId: 'node_trigger_1',
      published: true,
    });
    expect(status.body.sessions).toHaveLength(1);

    const stop = await agent.delete(`/api/workflows/${workflowId}/trigger-listen`);
    expect(stop.status).toBe(200);
    expect(stop.body).toEqual({ listening: false, sessions: [] });

    const after = await agent.get(`/api/workflows/${workflowId}/trigger-listen`);
    expect(after.body).toEqual({ listening: false, sessions: [] });
  });

  it('adds a second listen session without replacing the first', async () => {
    const { agent, workflowId } = await withApp();

    await agent
      .put(`/api/workflows/${workflowId}/nodes/node_trigger_1/trigger-listen`)
      .send({ published: false });

    const second = await agent
      .put(`/api/workflows/${workflowId}/nodes/node_trigger_2/trigger-listen`)
      .send({ published: true });

    expect(second.body.listening).toBe(true);
    expect(second.body.sessions).toHaveLength(2);
    expect(second.body.sessions.map((s: { nodeId: string }) => s.nodeId).sort()).toEqual([
      'node_trigger_1',
      'node_trigger_2',
    ]);

    const status = await agent.get(`/api/workflows/${workflowId}/trigger-listen`);
    expect(status.body.sessions).toHaveLength(2);
  });

  it('stops one trigger listen session while keeping others', async () => {
    const { agent, workflowId } = await withApp();

    await agent
      .put(`/api/workflows/${workflowId}/nodes/node_trigger_1/trigger-listen`)
      .send({ published: false });
    await agent
      .put(`/api/workflows/${workflowId}/nodes/node_trigger_2/trigger-listen`)
      .send({ published: true });

    const stopOne = await agent.delete(
      `/api/workflows/${workflowId}/nodes/node_trigger_1/trigger-listen`
    );
    expect(stopOne.status).toBe(200);
    expect(stopOne.body.listening).toBe(true);
    expect(stopOne.body.sessions).toHaveLength(1);
    expect(stopOne.body.sessions[0]?.nodeId).toBe('node_trigger_2');
  });
});

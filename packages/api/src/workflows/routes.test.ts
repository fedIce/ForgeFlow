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
  return { app, agent, ctx };
}

describe('workflow management routes', () => {
  it('deletes a workflow via the mounted management router', async () => {
    const { agent } = await withApp();
    const createRes = await agent.post('/api/workflows').send({ name: 'Router Delete Test' });
    expect(createRes.status).toBe(201);
    const workflowId = createRes.body.id as string;

    const deleteRes = await agent.delete(`/api/workflows/${workflowId}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.ok).toBe(true);

    const getRes = await agent.get(`/api/workflows/${workflowId}`);
    expect(getRes.status).toBe(404);
  });
});

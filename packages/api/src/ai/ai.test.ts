import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, createApiContext, DEV_USER_EMAIL, DEV_USER_PASSWORD } from '../app.js';

async function authedAgent() {
  const ctx = createApiContext();
  const app = createApp(ctx);
  const agent = request.agent(app);
  const login = await agent
    .post('/api/auth/login')
    .send({ email: DEV_USER_EMAIL, password: DEV_USER_PASSWORD });
  expect(login.status).toBe(200);
  return { agent, ctx };
}

describe('AI compile API', () => {
  it('compiles booking prompt for authenticated user', async () => {
    const { agent } = await authedAgent();
    const res = await agent.post('/api/ai/compile').send({
      prompt: 'When someone books, notify me',
      workflowId: '11111111-1111-1111-1111-111111111111',
    });

    expect(res.status).toBe(200);
    expect(res.body.script.nodes.length).toBeGreaterThan(0);
    expect(res.body.explanation).toBeTruthy();
    expect(res.body.matchedPlugins).toContain('trigger.webhook');
  });

  it('rejects empty prompt', async () => {
    const { agent } = await authedAgent();
    const res = await agent.post('/api/ai/compile').send({
      prompt: '',
      workflowId: 'wf-1',
    });
    expect(res.status).toBe(400);
  });

  it('rejects unauthenticated compile', async () => {
    const app = createApp(createApiContext());
    const res = await request(app).post('/api/ai/compile').send({
      prompt: 'booking notify',
      workflowId: 'wf-1',
    });
    expect(res.status).toBe(401);
  });
});

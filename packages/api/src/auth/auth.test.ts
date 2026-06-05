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

describe('Auth API', () => {
  it('logs in dev user and returns profile', async () => {
    const { agent } = await authedAgent();
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(DEV_USER_EMAIL);
  });

  it('registers a new user', async () => {
    const ctx = createApiContext({ seedDevUser: false });
    const app = createApp(ctx);
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'new@example.com', password: 'secret12', displayName: 'New User' });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('new@example.com');
  });

  it('rejects protected workflow routes without auth', async () => {
    const app = createApp(createApiContext());
    const res = await request(app).get('/api/workflows');
    expect(res.status).toBe(401);
  });
});

describe('Workflow catalog API', () => {
  it('lists and creates workflows for authenticated user', async () => {
    const { agent } = await authedAgent();
    const created = await agent.post('/api/workflows').send({ name: 'Test Flow' });
    expect(created.status).toBe(201);
    expect(created.body.id).toBeDefined();

    const list = await agent.get('/api/workflows');
    expect(list.status).toBe(200);
    expect(list.body.workflows.some((w: { id: string }) => w.id === created.body.id)).toBe(true);
  });
});

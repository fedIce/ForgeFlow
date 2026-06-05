import { describe, expect, it, vi, afterEach } from 'vitest';
import { InMemoryCredentialStore } from '@flowforge/plugin-sdk';
import { createCredentialsRouter } from './routes.js';
import express from 'express';
import request from 'supertest';

function createApp(store: InMemoryCredentialStore) {
  const app = express();
  app.use(express.json());
  const tenantId = '660e8400-e29b-41d4-a716-446655440000';
  const requireAuth = (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.auth = { sub: 'user-1', tenantId, email: 'dev@flowforge.local' };
    next();
  };
  app.use(
    '/api/credentials',
    createCredentialsRouter({
      credentialStore: store,
      requireAuth,
      apiOrigin: 'http://localhost:3001',
    })
  );
  return app;
}

describe('credentials routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists, merges, and deletes credentials', async () => {
    const store = new InMemoryCredentialStore();
    const app = createApp(store);
    const tenantId = '660e8400-e29b-41d4-a716-446655440000';

    await request(app)
      .post('/api/credentials')
      .send({
        pluginId: 'integration.google',
        credentialRef: 'work-google',
        credentialType: 'oauth2',
        name: 'Work Google',
        data: { clientId: 'id', clientSecret: 'secret' },
      })
      .expect(201);

    const listRes = await request(app).get('/api/credentials').expect(200);
    expect(listRes.body.credentials).toHaveLength(1);
    expect(listRes.body.credentials[0].name).toBe('Work Google');

    await request(app)
      .post('/api/credentials')
      .send({
        pluginId: 'integration.google',
        credentialRef: 'work-google',
        credentialType: 'oauth2',
        data: { accessToken: 'a', refreshToken: 'r', expiresAt: new Date(Date.now() + 3600_000).toISOString() },
      })
      .expect(200);

    const saved = await store.get(tenantId, 'integration.google', 'work-google');
    expect(saved?.data.clientId).toBe('id');
    expect(saved?.data.accessToken).toBe('a');

    await request(app).delete('/api/credentials/integration.google/work-google').expect(200);
    const afterDelete = await request(app).get('/api/credentials').expect(200);
    expect(afterDelete.body.credentials).toHaveLength(0);
  });

  it('tests gemini connection via credentials route', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () => '',
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
      }))
    );

    const store = new InMemoryCredentialStore();
    const app = createApp(store);

    const res = await request(app)
      .post('/api/credentials/gemini/test')
      .send({ apiKey: 'test-key' })
      .expect(200);

    expect(res.body.ok).toBe(true);
  });
});

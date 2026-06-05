import { describe, expect, it, vi, afterEach } from 'vitest';
import { InMemoryCredentialStore } from '@flowforge/plugin-sdk';
import { createGeminiRouter } from './routes.js';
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
  app.use('/api/gemini', createGeminiRouter({ credentialStore: store, requireAuth }));
  return { app, tenantId };
}

describe('gemini routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tests connection with inline api key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () => '',
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
      }))
    );

    const store = new InMemoryCredentialStore();
    const { app } = createApp(store);

    const res = await request(app)
      .post('/api/gemini/test')
      .send({ apiKey: 'test-key' })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.model).toBe('gemini-2.5-flash');
  });

  it('tests connection using stored credential', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () => '',
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
      }))
    );

    const store = new InMemoryCredentialStore();
    const { app, tenantId } = createApp(store);

    await store.set(tenantId, 'ai_model.gemini', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { name: 'Default', apiKey: 'stored-key', host: 'https://generativelanguage.googleapis.com' },
    });

    const res = await request(app)
      .post('/api/gemini/test')
      .send({ credentialRef: 'default' })
      .expect(200);

    expect(res.body.ok).toBe(true);
  });
});

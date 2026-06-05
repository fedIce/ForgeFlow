import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { InMemoryCredentialStore, createPluginContext } from '@flowforge/plugin-sdk';
import { GOOGLE_INTEGRATION_PLUGIN_ID } from '@flowforge/google';
import { actionGmailSendHandler } from './google-handlers.js';

describe('google action handlers', () => {
  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = 'client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'client-secret';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends gmail when google credential is connected', async () => {
    const store = new InMemoryCredentialStore();
    const tenantId = '660e8400-e29b-41d4-a716-446655440000';
    await store.set(tenantId, GOOGLE_INTEGRATION_PLUGIN_ID, 'default', {
      ref: 'default',
      type: 'oauth2',
      data: {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        clientId: 'client-id',
        clientSecret: 'client-secret',
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ id: 'msg-1' }),
      }))
    );

    const ctx = createPluginContext({
      tenantId,
      pluginId: 'action.gmail.send',
      runId: 'run-1',
      nodeId: 'node-1',
      credentialStore: store,
    });

    const result = await actionGmailSendHandler(
      {
        runId: 'run-1',
        nodeId: 'node-1',
        nodeType: 'action.gmail.send',
        tenantId,
        attempt: 1,
        config: { credentialRef: 'default' },
        inputContext: {
          to: 'guest@example.com',
          subject: 'Hello',
          body: 'Test',
        },
        upstreamOutputs: {},
      },
      ctx
    );

    expect(result.status).toBe('success');
    expect(result.output?.messageId).toBe('msg-1');
  });
});

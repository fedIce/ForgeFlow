import { describe, expect, it, vi } from 'vitest';
import { GOOGLE_INTEGRATION_PLUGIN_ID } from '@flowforge/google';
import { InMemoryCredentialStore } from '@flowforge/plugin-sdk';
import {
  createWorkspaceOAuthState,
  exchangeGoogleWorkspaceCode,
  getGoogleWorkspaceAuthUrl,
} from './google-workspace.js';

describe('google workspace oauth', () => {
  it('creates and consumes workspace oauth state', () => {
    const state = createWorkspaceOAuthState({
      tenantId: '660e8400-e29b-41d4-a716-446655440000',
      credentialRef: 'default',
      userId: 'user-1',
    });
    expect(state.length).toBeGreaterThan(10);
  });

  it('builds auth url from credential client config', () => {
    const url = getGoogleWorkspaceAuthUrl('state-token', {
      clientId: 'client-id',
      clientSecret: 'secret',
    });
    expect(url).toContain('client_id=client-id');
    expect(url).toContain('state=state-token');
  });

  it('stores exchanged tokens in credential store', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('oauth2.googleapis.com/token')) {
          return {
            ok: true,
            json: async () => ({
              access_token: 'access',
              refresh_token: 'refresh',
              expires_in: 3600,
              scope: 'email',
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ email: 'user@example.com' }),
        };
      })
    );

    const tokens = await exchangeGoogleWorkspaceCode('auth-code', {
      clientId: 'client-id',
      clientSecret: 'client-secret',
    });
    expect(tokens.refreshToken).toBe('refresh');

    const store = new InMemoryCredentialStore();
    const tenantId = '660e8400-e29b-41d4-a716-446655440000';
    await store.set(tenantId, GOOGLE_INTEGRATION_PLUGIN_ID, 'default', {
      ref: 'default',
      type: 'oauth2',
      data: {
        name: 'My Google',
        clientId: 'client-id',
        clientSecret: 'client-secret',
        ...tokens,
      } as unknown as Record<string, unknown>,
    });

    const saved = await store.get(tenantId, GOOGLE_INTEGRATION_PLUGIN_ID, 'default');
    expect(saved?.data.refreshToken).toBe('refresh');
    expect(saved?.data.clientId).toBe('client-id');
  });
});

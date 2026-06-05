import { describe, expect, it, vi } from 'vitest';
import {
  isAccessTokenExpired,
  readGoogleCredentialData,
  refreshGoogleAccessToken,
  resolveGoogleAccessToken,
} from './token.js';

describe('google oauth token', () => {
  it('detects expired access tokens', () => {
    expect(isAccessTokenExpired(new Date(Date.now() - 1000).toISOString())).toBe(true);
    expect(isAccessTokenExpired(new Date(Date.now() + 120_000).toISOString())).toBe(false);
  });

  it('reads credential data shape', () => {
    const parsed = readGoogleCredentialData({
      accessToken: 'a',
      refreshToken: 'r',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(parsed?.accessToken).toBe('a');
  });

  it('refreshes expired tokens and persists updates', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ access_token: 'new-token', expires_in: 3600 }),
    })) as unknown as typeof fetch;

    vi.stubGlobal('fetch', fetchImpl);

    const persisted: Array<Record<string, unknown>> = [];
    const token = await resolveGoogleAccessToken({
      credentialData: {
        accessToken: 'old',
        refreshToken: 'refresh',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
      clientConfig: { clientId: 'id', clientSecret: 'secret' },
      persist: async (updated) => {
        persisted.push(updated as unknown as Record<string, unknown>);
      },
    });

    expect(token).toBe('new-token');
    expect(persisted).toHaveLength(1);
    expect(refreshGoogleAccessToken).toBeDefined();
  });
});

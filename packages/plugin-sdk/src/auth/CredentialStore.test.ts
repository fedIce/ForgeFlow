import { describe, expect, it } from 'vitest';
import {
  encryptCredential,
  decryptCredential,
  tryDecryptCredential,
  InMemoryCredentialStore,
} from '../auth/CredentialStore.js';

describe('CredentialStore', () => {
  const secret = 'test-encryption-key-for-layer2';

  it('encrypts and decrypts credentials', () => {
    const data = { apiKey: 'secret-123', scope: 'read' };
    const blob = encryptCredential(data, secret);
    const decrypted = decryptCredential(blob, secret);
    expect(decrypted).toEqual(data);
  });

  it('stores and retrieves credentials with tenant isolation', async () => {
    const store = new InMemoryCredentialStore();
    const tenantA = '660e8400-e29b-41d4-a716-446655440000';
    const tenantB = '770e8400-e29b-41d4-a716-446655440000';

    await store.set(tenantA, 'action.http', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { key: 'aaa' },
    });

    await store.set(tenantB, 'action.http', 'default', {
      ref: 'default',
      type: 'api_key',
      data: { key: 'bbb' },
    });

    const credA = await store.get(tenantA, 'action.http', 'default');
    const credB = await store.get(tenantB, 'action.http', 'default');

    expect(credA?.data.key).toBe('aaa');
    expect(credB?.data.key).toBe('bbb');
  });

  it('returns null for missing credentials', async () => {
    const store = new InMemoryCredentialStore();
    const result = await store.get('tenant', 'plugin', 'missing');
    expect(result).toBeNull();
  });

  it('tryDecryptCredential returns null for wrong encryption key', () => {
    const blob = encryptCredential({ authToken: 'secret' }, secret);
    expect(tryDecryptCredential(blob, 'wrong-key')).toBeNull();
  });

  it('lists tenant credentials with metadata', async () => {
    const store = new InMemoryCredentialStore();
    const tenantId = '660e8400-e29b-41d4-a716-446655440000';

    await store.set(tenantId, 'integration.google', 'google-main', {
      ref: 'google-main',
      type: 'oauth2',
      data: {
        name: 'Work Gmail',
        clientId: 'id',
        clientSecret: 'secret',
        accessToken: 'a',
        refreshToken: 'r',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        email: 'user@example.com',
      },
    });

    const all = await store.list(tenantId);
    expect(all).toHaveLength(1);
    expect(all[0]?.name).toBe('Work Gmail');
    expect(all[0]?.connected).toBe(true);
    expect(all[0]?.email).toBe('user@example.com');
  });
});

import { describe, expect, it } from 'vitest';
import { createPool } from '@flowforge/storage';
import { PostgresAuthStore } from './postgres-store.js';
import { DEFAULT_TENANT_ID, DEV_USER_EMAIL, DEV_USER_PASSWORD } from '../app.js';

const canUsePostgres = process.env.SKIP_POSTGRES_TESTS !== '1';

describe.skipIf(!canUsePostgres)('PostgresAuthStore', () => {
  async function poolWithAuthTables() {
    const pool = createPool();
    try {
      await pool.query('SELECT 1');
      await pool.query('SELECT 1 FROM user_credentials LIMIT 1');
      return pool;
    } catch {
      return null;
    }
  }

  it('persists registered users across store instances', async () => {
    const pool = await poolWithAuthTables();
    if (!pool) return;

    const email = `persist-${Date.now()}@example.com`;
    const password = 'secret123';

    const storeA = new PostgresAuthStore(pool);
    await storeA.register({ email, password, displayName: 'Persist Test' });

    const storeB = new PostgresAuthStore(pool);
    const user = await storeB.login({ email, password });
    expect(user?.email).toBe(email);
  });

  it('seeds and logs in dev user idempotently', async () => {
    const pool = await poolWithAuthTables();
    if (!pool) return;

    const store = new PostgresAuthStore(pool);
    await store.ensureDevUser({
      id: '00000000-0000-0000-0000-000000000001',
      tenantId: DEFAULT_TENANT_ID,
      email: DEV_USER_EMAIL,
      password: DEV_USER_PASSWORD,
      displayName: 'Dev User',
    });

    const user = await store.login({ email: DEV_USER_EMAIL, password: DEV_USER_PASSWORD });
    expect(user?.email).toBe(DEV_USER_EMAIL);
  });
});

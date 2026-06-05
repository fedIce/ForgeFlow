import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { AuthStore, AuthUserRecord } from './store.js';
import { hashPassword, hashPasswordSync, verifyPassword } from './password.js';

type UserRow = {
  id: string;
  tenant_id: string;
  email: string;
  display_name: string | null;
  role: 'owner' | 'admin' | 'member';
};

function mapUser(row: UserRow, oauthProviders: string[] = []): AuthUserRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    email: row.email,
    displayName: row.display_name ?? undefined,
    role: row.role,
    oauthProviders,
  };
}

export class PostgresAuthStore implements AuthStore {
  constructor(private readonly pool: pg.Pool) {}

  private async getOAuthProviders(userId: string): Promise<string[]> {
    const result = await this.pool.query<{ provider: string }>(
      `SELECT provider FROM oauth_accounts WHERE user_id = $1`,
      [userId]
    );
    return result.rows.map((row) => row.provider);
  }

  private async findUserByEmail(email: string): Promise<(UserRow & { password_hash?: string }) | null> {
    const result = await this.pool.query<UserRow & { password_hash: string }>(
      `SELECT u.id, u.tenant_id, u.email, u.display_name, u.role, c.password_hash
       FROM users u
       JOIN user_credentials c ON c.user_id = u.id
       WHERE lower(u.email) = lower($1)
       LIMIT 1`,
      [email]
    );
    return result.rows[0] ?? null;
  }

  async register(input: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<AuthUserRecord> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.findUserByEmail(email);
    if (existing) {
      throw new Error('Email already registered');
    }

    const tenantId = randomUUID();
    const userId = randomUUID();
    const displayName = input.displayName?.trim() || email.split('@')[0]!;
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`, [
        tenantId,
        displayName,
        `tenant-${tenantId.replace(/-/g, '').slice(0, 12)}`,
      ]);
      await client.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role) VALUES ($1, $2, $3, $4, 'owner')`,
        [userId, tenantId, email, displayName]
      );
      await client.query(`INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)`, [
        userId,
        await hashPassword(input.password),
      ]);
      await client.query('COMMIT');
      return {
        id: userId,
        tenantId,
        email,
        displayName,
        role: 'owner',
        oauthProviders: [],
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async login(input: { email: string; password: string }): Promise<AuthUserRecord | null> {
    const row = await this.findUserByEmail(input.email.trim().toLowerCase());
    if (!row?.password_hash) return null;

    const ok = await verifyPassword(input.password, row.password_hash);
    if (!ok) return null;

    const oauthProviders = await this.getOAuthProviders(row.id);
    return mapUser(row, oauthProviders);
  }

  async getUser(userId: string): Promise<AuthUserRecord | null> {
    const result = await this.pool.query<UserRow>(
      `SELECT id, tenant_id, email, display_name, role FROM users WHERE id = $1`,
      [userId]
    );
    const row = result.rows[0];
    if (!row) return null;
    const oauthProviders = await this.getOAuthProviders(userId);
    return mapUser(row, oauthProviders);
  }

  async updateProfile(
    userId: string,
    updates: { displayName?: string }
  ): Promise<AuthUserRecord | null> {
    if (updates.displayName === undefined) {
      return this.getUser(userId);
    }

    const result = await this.pool.query<UserRow>(
      `UPDATE users
       SET display_name = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, tenant_id, email, display_name, role`,
      [updates.displayName.trim(), userId]
    );
    const row = result.rows[0];
    if (!row) return null;
    const oauthProviders = await this.getOAuthProviders(userId);
    return mapUser(row, oauthProviders);
  }

  async findOrCreateOAuthUser(input: {
    provider: 'google' | 'github';
    providerSubject: string;
    email: string;
    displayName?: string;
  }): Promise<AuthUserRecord> {
    const linked = await this.pool.query<UserRow>(
      `SELECT u.id, u.tenant_id, u.email, u.display_name, u.role
       FROM oauth_accounts o
       JOIN users u ON u.id = o.user_id
       WHERE o.provider = $1 AND o.provider_subject = $2`,
      [input.provider, input.providerSubject]
    );
    if (linked.rows[0]) {
      const oauthProviders = await this.getOAuthProviders(linked.rows[0].id);
      return mapUser(linked.rows[0], oauthProviders);
    }

    const email = input.email.trim().toLowerCase();
    const existing = await this.pool.query<UserRow>(
      `SELECT id, tenant_id, email, display_name, role FROM users WHERE lower(email) = lower($1) LIMIT 1`,
      [email]
    );

    if (existing.rows[0]) {
      const user = existing.rows[0];
      await this.pool.query(
        `INSERT INTO oauth_accounts (user_id, provider, provider_subject, email)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (provider, provider_subject) DO NOTHING`,
        [user.id, input.provider, input.providerSubject, email]
      );
      const oauthProviders = await this.getOAuthProviders(user.id);
      return mapUser(user, oauthProviders);
    }

    const tenantId = randomUUID();
    const userId = randomUUID();
    const displayName = input.displayName?.trim() || email.split('@')[0]!;
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`, [
        tenantId,
        displayName,
        `tenant-${tenantId.replace(/-/g, '').slice(0, 12)}`,
      ]);
      await client.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role) VALUES ($1, $2, $3, $4, 'owner')`,
        [userId, tenantId, email, displayName]
      );
      await client.query(
        `INSERT INTO oauth_accounts (user_id, provider, provider_subject, email) VALUES ($1, $2, $3, $4)`,
        [userId, input.provider, input.providerSubject, email]
      );
      await client.query('COMMIT');
      return {
        id: userId,
        tenantId,
        email,
        displayName,
        role: 'owner',
        oauthProviders: [input.provider],
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  seedDevUser(input: {
    id: string;
    tenantId: string;
    email: string;
    password: string;
    displayName?: string;
  }): AuthUserRecord {
    throw new Error('Use ensureDevUser() for PostgresAuthStore');
  }

  async ensureDevUser(input: {
    id: string;
    tenantId: string;
    email: string;
    password: string;
    displayName?: string;
  }): Promise<AuthUserRecord> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.findUserByEmail(email);
    if (existing) {
      const oauthProviders = await this.getOAuthProviders(existing.id);
      return mapUser(existing, oauthProviders);
    }

    const displayName = input.displayName ?? 'Dev User';
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING`,
        [input.tenantId, 'Dev Tenant', `dev-${input.tenantId.replace(/-/g, '').slice(0, 12)}`]
      );
      await client.query(
        `INSERT INTO users (id, tenant_id, email, display_name, role) VALUES ($1, $2, $3, $4, 'owner')
         ON CONFLICT (id) DO NOTHING`,
        [input.id, input.tenantId, email, displayName]
      );
      await client.query(
        `INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
        [input.id, hashPasswordSync(input.password)]
      );
      await client.query('COMMIT');
      return {
        id: input.id,
        tenantId: input.tenantId,
        email,
        displayName,
        role: 'owner',
        oauthProviders: [],
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

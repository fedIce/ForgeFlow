import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { WebhookRegistration, WebhookRegistry } from '../types.js';

export class InMemoryWebhookRegistry implements WebhookRegistry {
  private readonly webhooks = new Map<string, WebhookRegistration>();

  async register(
    tenantId: string,
    pluginId: string,
    path: string,
    methods: string[]
  ): Promise<WebhookRegistration> {
    const registration: WebhookRegistration = {
      id: randomUUID(),
      tenantId,
      pluginId,
      path,
      token: randomUUID(),
      methods,
      createdAt: new Date().toISOString(),
    };
    this.webhooks.set(registration.id, registration);
    return registration;
  }

  async lookupByPath(path: string, token?: string): Promise<WebhookRegistration | null> {
    for (const webhook of this.webhooks.values()) {
      if (webhook.path === path && (!token || webhook.token === token)) {
        return webhook;
      }
    }
    return null;
  }

  async list(tenantId: string, pluginId?: string): Promise<WebhookRegistration[]> {
    return [...this.webhooks.values()].filter(
      (w) => w.tenantId === tenantId && (!pluginId || w.pluginId === pluginId)
    );
  }

  async remove(id: string): Promise<void> {
    this.webhooks.delete(id);
  }
}

export class PostgresWebhookRegistry implements WebhookRegistry {
  constructor(private readonly pool: pg.Pool) {}

  async register(
    tenantId: string,
    pluginId: string,
    path: string,
    methods: string[]
  ): Promise<WebhookRegistration> {
    const id = randomUUID();
    const token = randomUUID();
    const createdAt = new Date().toISOString();

    await this.pool.query(
      `INSERT INTO plugin_webhooks (id, tenant_id, plugin_id, path, token, methods)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, tenantId, pluginId, path, token, JSON.stringify(methods)]
    );

    return { id, tenantId, pluginId, path, token, methods, createdAt };
  }

  async lookupByPath(path: string, token?: string): Promise<WebhookRegistration | null> {
    const result = await this.pool.query<{
      id: string;
      tenant_id: string;
      plugin_id: string;
      path: string;
      token: string;
      methods: string[];
      created_at: Date;
    }>(
      token
        ? `SELECT * FROM plugin_webhooks WHERE path = $1 AND token = $2`
        : `SELECT * FROM plugin_webhooks WHERE path = $1`,
      token ? [path, token] : [path]
    );

    const row = result.rows[0];
    if (!row) return null;

    return {
      id: row.id,
      tenantId: row.tenant_id,
      pluginId: row.plugin_id,
      path: row.path,
      token: row.token,
      methods: row.methods,
      createdAt: row.created_at.toISOString(),
    };
  }

  async list(tenantId: string, pluginId?: string): Promise<WebhookRegistration[]> {
    const result = await this.pool.query<{
      id: string;
      tenant_id: string;
      plugin_id: string;
      path: string;
      token: string;
      methods: string[];
      created_at: Date;
    }>(
      pluginId
        ? `SELECT * FROM plugin_webhooks WHERE tenant_id = $1 AND plugin_id = $2`
        : `SELECT * FROM plugin_webhooks WHERE tenant_id = $1`,
      pluginId ? [tenantId, pluginId] : [tenantId]
    );

    return result.rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      pluginId: row.plugin_id,
      path: row.path,
      token: row.token,
      methods: row.methods,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async remove(id: string): Promise<void> {
    await this.pool.query(`DELETE FROM plugin_webhooks WHERE id = $1`, [id]);
  }
}

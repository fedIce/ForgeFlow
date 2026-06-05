import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type {
  ChannelKind,
  IngressChannelRecord,
  ResolvedTarget,
  WidgetConfigRecord,
  WidgetFieldDefinition,
} from '../types.js';
import type { ChannelRegistry, CreateWidgetChannelInput } from './ChannelRegistry.js';
import { DEFAULT_BOOKING_FIELDS } from './InMemoryChannelRegistry.js';

function parseJsonArray<T>(value: unknown, fallback: T[]): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as T[];
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function mapChannel(row: {
  id: string;
  tenant_id: string;
  channel: string;
  workflow_id: string;
  entrypoint_node_id: string;
  path: string | null;
  public_token: string | null;
  methods: unknown;
  allowed_origins: unknown;
  status: string;
  created_at: Date;
}): IngressChannelRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    channel: row.channel as ChannelKind,
    workflowId: row.workflow_id,
    entrypointNodeId: row.entrypoint_node_id,
    path: row.path,
    publicToken: row.public_token,
    methods: parseJsonArray<string>(row.methods, ['POST']),
    allowedOrigins: parseJsonArray<string>(row.allowed_origins, []),
    status: row.status as 'active' | 'disabled',
    createdAt: row.created_at.toISOString(),
  };
}

export class PostgresChannelRegistry implements ChannelRegistry {
  constructor(private readonly pool: pg.Pool) {}

  async upsertChannel(
    record: Omit<IngressChannelRecord, 'createdAt'> & { createdAt?: string }
  ): Promise<IngressChannelRecord> {
    const createdAt = record.createdAt ?? new Date().toISOString();
    await this.pool.query(
      `INSERT INTO ingress_channels
        (id, tenant_id, channel, workflow_id, entrypoint_node_id, path, public_token, methods, allowed_origins, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET
         path = EXCLUDED.path,
         public_token = EXCLUDED.public_token,
         methods = EXCLUDED.methods,
         allowed_origins = EXCLUDED.allowed_origins,
         status = EXCLUDED.status,
         entrypoint_node_id = EXCLUDED.entrypoint_node_id`,
      [
        record.id,
        record.tenantId,
        record.channel,
        record.workflowId,
        record.entrypointNodeId,
        record.path ?? null,
        record.publicToken ?? null,
        JSON.stringify(record.methods),
        JSON.stringify(record.allowedOrigins),
        record.status,
        createdAt,
      ]
    );

    return { ...record, createdAt };
  }

  async upsertWidgetConfig(config: WidgetConfigRecord): Promise<WidgetConfigRecord> {
    await this.pool.query(
      `INSERT INTO widget_configs (channel_id, title, submit_label, fields, theme)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (channel_id) DO UPDATE SET
         title = EXCLUDED.title,
         submit_label = EXCLUDED.submit_label,
         fields = EXCLUDED.fields,
         theme = EXCLUDED.theme`,
      [
        config.channelId,
        config.title,
        config.submitLabel,
        JSON.stringify(config.fields),
        JSON.stringify(config.theme),
      ]
    );
    return config;
  }

  private async loadWidgetConfig(channelId: string): Promise<WidgetConfigRecord | null> {
    const result = await this.pool.query<{
      channel_id: string;
      title: string;
      submit_label: string;
      fields: WidgetFieldDefinition[];
      theme: Record<string, unknown>;
    }>(`SELECT channel_id, title, submit_label, fields, theme FROM widget_configs WHERE channel_id = $1`, [
      channelId,
    ]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      channelId: row.channel_id,
      title: row.title,
      submitLabel: row.submit_label,
      fields: parseJsonArray(row.fields, DEFAULT_BOOKING_FIELDS),
      theme: (row.theme as Record<string, unknown>) ?? {},
    };
  }

  private async resolveRecord(record: IngressChannelRecord): Promise<ResolvedTarget> {
    const widgetConfig =
      record.channel === 'widget' ? await this.loadWidgetConfig(record.id) : null;
    return {
      tenantId: record.tenantId,
      workflowId: record.workflowId,
      entrypointNodeId: record.entrypointNodeId,
      channel: record,
      widgetConfig,
    };
  }

  async resolveByPath(
    tenantId: string,
    channel: ChannelKind,
    path: string
  ): Promise<ResolvedTarget | null> {
    const result = await this.pool.query(
      `SELECT * FROM ingress_channels
       WHERE tenant_id = $1 AND channel = $2 AND path = $3 AND status = 'active'
       LIMIT 1`,
      [tenantId, channel, path]
    );
    const row = result.rows[0];
    if (!row) return null;
    return this.resolveRecord(mapChannel(row));
  }

  async resolveByToken(publicToken: string): Promise<ResolvedTarget | null> {
    const result = await this.pool.query(
      `SELECT * FROM ingress_channels WHERE public_token = $1 AND status = 'active' LIMIT 1`,
      [publicToken]
    );
    const row = result.rows[0];
    if (!row) return null;
    return this.resolveRecord(mapChannel(row));
  }

  async getById(channelId: string): Promise<IngressChannelRecord | null> {
    const result = await this.pool.query(`SELECT * FROM ingress_channels WHERE id = $1 LIMIT 1`, [channelId]);
    const row = result.rows[0];
    return row ? mapChannel(row) : null;
  }

  async listByWorkflow(tenantId: string, workflowId: string): Promise<IngressChannelRecord[]> {
    const result = await this.pool.query(
      `SELECT * FROM ingress_channels WHERE tenant_id = $1 AND workflow_id = $2`,
      [tenantId, workflowId]
    );
    return result.rows.map(mapChannel);
  }

  async removeByWorkflow(tenantId: string, workflowId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM widget_configs WHERE channel_id IN (
         SELECT id FROM ingress_channels WHERE tenant_id = $1 AND workflow_id = $2
       )`,
      [tenantId, workflowId]
    );
    await this.pool.query(`DELETE FROM ingress_channels WHERE tenant_id = $1 AND workflow_id = $2`, [
      tenantId,
      workflowId,
    ]);
  }

  async removeWidgetChannels(tenantId: string, workflowId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM widget_configs WHERE channel_id IN (
         SELECT id FROM ingress_channels WHERE tenant_id = $1 AND workflow_id = $2 AND channel = 'widget'
       )`,
      [tenantId, workflowId]
    );
    await this.pool.query(
      `DELETE FROM ingress_channels WHERE tenant_id = $1 AND workflow_id = $2 AND channel = 'widget'`,
      [tenantId, workflowId]
    );
  }

  async syncWebhookChannels(input: {
    tenantId: string;
    workflowId: string;
    triggers: Array<{ nodeId: string; path: string; methods?: string[] }>;
  }): Promise<IngressChannelRecord[]> {
    await this.pool.query(
      `DELETE FROM ingress_channels
       WHERE tenant_id = $1 AND workflow_id = $2 AND channel = 'webhook'`,
      [input.tenantId, input.workflowId]
    );

    const synced: IngressChannelRecord[] = [];
    for (const trigger of input.triggers) {
      const record = await this.upsertChannel({
        id: randomUUID(),
        tenantId: input.tenantId,
        channel: 'webhook',
        workflowId: input.workflowId,
        entrypointNodeId: trigger.nodeId,
        path: trigger.path,
        publicToken: null,
        methods: trigger.methods ?? ['POST'],
        allowedOrigins: [],
        status: 'active',
      });
      synced.push(record);
    }
    return synced;
  }

  async createWidgetChannel(input: CreateWidgetChannelInput): Promise<{
    channel: IngressChannelRecord;
    config: WidgetConfigRecord;
    publicToken: string;
  }> {
    const publicToken = randomUUID().replace(/-/g, '');
    const channelId = randomUUID();

    const channel = await this.upsertChannel({
      id: channelId,
      tenantId: input.tenantId,
      channel: 'widget',
      workflowId: input.workflowId,
      entrypointNodeId: input.entrypointNodeId,
      path: null,
      publicToken,
      methods: ['POST'],
      allowedOrigins: input.allowedOrigins ?? ['*'],
      status: 'active',
    });

    const config = await this.upsertWidgetConfig({
      channelId,
      title: input.title ?? 'Book a table',
      submitLabel: input.submitLabel ?? 'Submit booking',
      fields: input.fields ?? DEFAULT_BOOKING_FIELDS,
      theme: input.theme ?? {},
    });

    return { channel, config, publicToken };
  }
}

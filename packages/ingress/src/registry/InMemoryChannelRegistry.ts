import { randomUUID } from 'node:crypto';
import type {
  ChannelKind,
  IngressChannelRecord,
  ResolvedTarget,
  WidgetConfigRecord,
} from '../types.js';
import type { ChannelRegistry, CreateWidgetChannelInput } from './ChannelRegistry.js';

const DEFAULT_BOOKING_FIELDS: WidgetConfigRecord['fields'] = [
  { name: 'customer_name', label: 'Name', type: 'string', required: true },
  { name: 'party_size', label: 'Party size', type: 'number', required: true },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'phone', label: 'Phone', type: 'tel' },
];

export class InMemoryChannelRegistry implements ChannelRegistry {
  private readonly channels = new Map<string, IngressChannelRecord>();
  private readonly tokenIndex = new Map<string, string>();
  private readonly pathIndex = new Map<string, string>();
  private readonly widgetConfigs = new Map<string, WidgetConfigRecord>();

  private pathKey(tenantId: string, channel: ChannelKind, path: string): string {
    return `${tenantId}:${channel}:${path}`;
  }

  async upsertChannel(
    record: Omit<IngressChannelRecord, 'createdAt'> & { createdAt?: string }
  ): Promise<IngressChannelRecord> {
    const full: IngressChannelRecord = {
      ...record,
      createdAt: record.createdAt ?? new Date().toISOString(),
    };
    this.channels.set(full.id, full);

    if (full.publicToken) {
      this.tokenIndex.set(full.publicToken, full.id);
    }
    if (full.path) {
      this.pathIndex.set(this.pathKey(full.tenantId, full.channel, full.path), full.id);
    }

    return full;
  }

  async upsertWidgetConfig(config: WidgetConfigRecord): Promise<WidgetConfigRecord> {
    this.widgetConfigs.set(config.channelId, config);
    return config;
  }

  private resolveRecord(record: IngressChannelRecord): ResolvedTarget {
    return {
      tenantId: record.tenantId,
      workflowId: record.workflowId,
      entrypointNodeId: record.entrypointNodeId,
      channel: record,
      widgetConfig: this.widgetConfigs.get(record.id) ?? null,
    };
  }

  async resolveByPath(
    tenantId: string,
    channel: ChannelKind,
    path: string
  ): Promise<ResolvedTarget | null> {
    const id = this.pathIndex.get(this.pathKey(tenantId, channel, path));
    if (!id) return null;
    const record = this.channels.get(id);
    if (!record || record.status !== 'active') return null;
    return this.resolveRecord(record);
  }

  async resolveByToken(publicToken: string): Promise<ResolvedTarget | null> {
    const id = this.tokenIndex.get(publicToken);
    if (!id) return null;
    const record = this.channels.get(id);
    if (!record || record.status !== 'active') return null;
    return this.resolveRecord(record);
  }

  async getById(channelId: string): Promise<IngressChannelRecord | null> {
    return this.channels.get(channelId) ?? null;
  }

  async listByWorkflow(tenantId: string, workflowId: string): Promise<IngressChannelRecord[]> {
    return [...this.channels.values()].filter(
      (c) => c.tenantId === tenantId && c.workflowId === workflowId
    );
  }

  async removeByWorkflow(tenantId: string, workflowId: string): Promise<void> {
    for (const [id, record] of this.channels.entries()) {
      if (record.tenantId !== tenantId || record.workflowId !== workflowId) continue;
      if (record.publicToken) this.tokenIndex.delete(record.publicToken);
      if (record.path) {
        this.pathIndex.delete(this.pathKey(record.tenantId, record.channel, record.path));
      }
      this.widgetConfigs.delete(id);
      this.channels.delete(id);
    }
  }

  async removeWidgetChannels(tenantId: string, workflowId: string): Promise<void> {
    for (const [id, record] of this.channels.entries()) {
      if (record.tenantId !== tenantId || record.workflowId !== workflowId) continue;
      if (record.channel !== 'widget') continue;
      if (record.publicToken) this.tokenIndex.delete(record.publicToken);
      this.widgetConfigs.delete(id);
      this.channels.delete(id);
    }
  }

  async syncWebhookChannels(input: {
    tenantId: string;
    workflowId: string;
    triggers: Array<{ nodeId: string; path: string; methods?: string[] }>;
  }): Promise<IngressChannelRecord[]> {
    const existing = await this.listByWorkflow(input.tenantId, input.workflowId);
    for (const record of existing) {
      if (record.channel !== 'webhook') continue;
      if (record.path) {
        this.pathIndex.delete(this.pathKey(record.tenantId, record.channel, record.path));
      }
      this.channels.delete(record.id);
    }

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

export { DEFAULT_BOOKING_FIELDS };

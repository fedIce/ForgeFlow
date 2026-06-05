import type {
  ChannelKind,
  IngressChannelRecord,
  ResolvedTarget,
  WidgetConfigRecord,
} from '../types.js';

export interface ChannelRegistry {
  upsertChannel(record: Omit<IngressChannelRecord, 'createdAt'> & { createdAt?: string }): Promise<IngressChannelRecord>;
  upsertWidgetConfig(config: WidgetConfigRecord): Promise<WidgetConfigRecord>;
  resolveByPath(tenantId: string, channel: ChannelKind, path: string): Promise<ResolvedTarget | null>;
  resolveByToken(publicToken: string): Promise<ResolvedTarget | null>;
  getById(channelId: string): Promise<IngressChannelRecord | null>;
  listByWorkflow(tenantId: string, workflowId: string): Promise<IngressChannelRecord[]>;
  removeByWorkflow(tenantId: string, workflowId: string): Promise<void>;
  removeWidgetChannels(tenantId: string, workflowId: string): Promise<void>;
  syncWebhookChannels(input: {
    tenantId: string;
    workflowId: string;
    triggers: Array<{ nodeId: string; path: string; methods?: string[] }>;
  }): Promise<IngressChannelRecord[]>;
  createWidgetChannel(input: CreateWidgetChannelInput): Promise<{
    channel: IngressChannelRecord;
    config: WidgetConfigRecord;
    publicToken: string;
  }>;
}

export interface CreateWidgetChannelInput {
  tenantId: string;
  workflowId: string;
  entrypointNodeId: string;
  allowedOrigins?: string[];
  title?: string;
  submitLabel?: string;
  fields?: WidgetConfigRecord['fields'];
  theme?: Record<string, unknown>;
}

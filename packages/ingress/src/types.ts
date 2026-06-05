import type { IngressChannel, NormalizedEventEnvelope } from '@flowforge/contracts';

export type ChannelKind = 'webhook' | 'widget' | 'api';

export interface IngressChannelRecord {
  id: string;
  tenantId: string;
  channel: ChannelKind;
  workflowId: string;
  entrypointNodeId: string;
  path?: string | null;
  publicToken?: string | null;
  methods: string[];
  allowedOrigins: string[];
  status: 'active' | 'disabled';
  createdAt: string;
}

export interface WidgetConfigRecord {
  channelId: string;
  title: string;
  submitLabel: string;
  fields: WidgetFieldDefinition[];
  theme: Record<string, unknown>;
}

export interface WidgetFieldDefinition {
  name: string;
  label: string;
  type: 'string' | 'number' | 'email' | 'tel' | 'textarea';
  required?: boolean;
  placeholder?: string;
}

export interface ResolvedTarget {
  tenantId: string;
  workflowId: string;
  entrypointNodeId: string;
  channel: IngressChannelRecord;
  widgetConfig?: WidgetConfigRecord | null;
}

export interface WebhookTriggerMatch {
  nodeId: string;
  config: Record<string, unknown>;
}

export interface ExecuteViaEngineInput {
  tenantId: string;
  workflowId: string;
  entrypointNodeId: string;
  channel: IngressChannel;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

export interface ExecuteViaEngineResult {
  runId: string;
  status: 'completed' | 'failed';
  nodeOutputs?: Record<string, unknown>;
}

export interface RuntimeContextReader {
  getContext(runId: string): Promise<Record<string, unknown>>;
}

export type EngineExecutor = (
  envelope: NormalizedEventEnvelope
) => Promise<{ runId: string; status: 'completed' | 'failed' }>;

export interface HttpLikeRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, unknown>;
  body: unknown;
  path: string;
}

export interface WebhookCaptureEvent {
  workflowId: string;
  nodeId: string;
  pathSuffix: string;
  method: string;
  payload: Record<string, unknown>;
  output: Record<string, unknown>;
  receivedAt: string;
}

export interface WebhookTestCapture {
  capture(event: WebhookCaptureEvent): void;
}

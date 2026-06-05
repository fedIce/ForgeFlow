import type {
  NodeExecutionInput,
  NodeExecutionOutput,
} from '@flowforge/contracts';

export const PLUGIN_MANIFEST_SCHEMA_VERSION = '1.0.0' as const;

export type PluginCategory =
  | 'trigger'
  | 'action'
  | 'ai_agent'
  | 'utility'
  | 'data_store';

export type RuntimeIsolation = 'worker' | 'subprocess' | 'inline';

export interface PluginAiHints {
  natural_language_keywords: string[];
  purpose_description: string;
}

export interface PluginIoSchema {
  properties: Record<string, unknown>;
  required?: string[];
}

export interface PluginAuthSchema {
  type: 'oauth2' | 'api_key' | 'basic' | 'custom';
  scopes?: string[];
  refreshable?: boolean;
}

export interface PluginWebhookSchema {
  pathTemplate?: string;
  methods?: Array<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>;
}

export interface PluginRuntimeConfig {
  isolation?: RuntimeIsolation;
  timeoutMs?: number;
  maxOutputBytes?: number;
}

export type AgentRole = 'orchestrator' | 'chatModel' | 'memory' | 'tool';

export type AgentAttachmentPort = 'chatModel' | 'memory' | 'tool';

export type ChannelDelivery = 'voice' | 'sms' | 'whatsapp';

export interface AgentCapabilities {
  role?: AgentRole;
  attachmentPort?: AgentAttachmentPort;
  acceptsAttachments?: AgentAttachmentPort[];
  toolCapable?: boolean;
  /** Marks tools whose output is consumed by ingress for live channel replies */
  channelDelivery?: ChannelDelivery;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  category: PluginCategory;
  compatibleWorkflowSchema: string[];
  entry: string;
  icon?: string;
  ai_hints: PluginAiHints;
  inputs: PluginIoSchema;
  outputs: PluginIoSchema;
  configSchema?: Record<string, unknown>;
  auth?: PluginAuthSchema;
  webhooks?: PluginWebhookSchema;
  runtime?: PluginRuntimeConfig;
  agentCapabilities?: AgentCapabilities;
}

export interface PluginCredential {
  ref: string;
  type: string;
  data: Record<string, unknown>;
}

export interface CredentialSummary {
  pluginId: string;
  credentialRef: string;
  credentialType: string;
  name: string;
  connected: boolean;
  email?: string;
  updatedAt?: string;
  hasDriveScope?: boolean;
  needsDriveReauth?: boolean;
}

export interface CredentialStore {
  get(tenantId: string, pluginId: string, ref: string): Promise<PluginCredential | null>;
  set(
    tenantId: string,
    pluginId: string,
    ref: string,
    credential: PluginCredential
  ): Promise<void>;
  delete(tenantId: string, pluginId: string, ref: string): Promise<void>;
  list(tenantId: string, pluginId?: string): Promise<CredentialSummary[]>;
}

export interface WebhookRegistration {
  id: string;
  tenantId: string;
  pluginId: string;
  path: string;
  token: string;
  methods: string[];
  createdAt: string;
}

export interface WebhookRegistry {
  register(
    tenantId: string,
    pluginId: string,
    path: string,
    methods: string[]
  ): Promise<WebhookRegistration>;
  lookupByPath(path: string, token?: string): Promise<WebhookRegistration | null>;
  list(tenantId: string, pluginId?: string): Promise<WebhookRegistration[]>;
  remove(id: string): Promise<void>;
}

export interface PluginLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface PluginContext {
  tenantId: string;
  pluginId: string;
  runId: string;
  nodeId: string;
  credentials: {
    get(ref: string): Promise<PluginCredential | null>;
    getForPlugin(pluginId: string, ref: string): Promise<PluginCredential | null>;
    setForPlugin(pluginId: string, ref: string, credential: PluginCredential): Promise<void>;
  };
  webhooks: {
    register(path: string, methods?: string[]): Promise<WebhookRegistration>;
  };
  log: PluginLogger;
}

export type PluginHandler = (
  input: NodeExecutionInput,
  ctx: PluginContext
) => Promise<NodeExecutionOutput>;

export interface RegisteredPlugin {
  manifest: PluginManifest;
  handler: PluginHandler;
  packageRoot?: string;
}

export interface PluginCatalogEntry {
  pluginId: string;
  version: string;
  manifest: PluginManifest;
  publisher?: string;
  publishedAt: string;
}

export interface PluginCatalogStore {
  publish(entry: PluginCatalogEntry): Promise<void>;
  get(pluginId: string, version?: string): Promise<PluginCatalogEntry | null>;
  listByCategory(tenantId: string, category?: PluginCategory): Promise<PluginCatalogEntry[]>;
  listInstalled(tenantId: string): Promise<PluginCatalogEntry[]>;
}

export interface IsolatedRuntimeOptions {
  defaultTimeoutMs?: number;
  defaultMaxOutputBytes?: number;
}

export const DEFAULT_RUNTIME: Required<PluginRuntimeConfig> = {
  isolation: 'worker',
  timeoutMs: 30000,
  maxOutputBytes: 262144,
};

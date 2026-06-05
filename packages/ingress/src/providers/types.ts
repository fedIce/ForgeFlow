import type { HttpLikeRequest } from '../types.js';

export type ProviderSlug = 'twilio' | 'twilio-voice' | 'whatsapp' | 'sendgrid';

export type ProviderChannelKind = 'sms' | 'voice' | 'whatsapp' | 'email';

export interface ProviderTriggerPayload {
  from: string;
  /** Original provider JID when available (WhatsApp Web). */
  fromJid?: string;
  to: string;
  body: string;
  subject?: string;
  channel: ProviderChannelKind;
  provider: string;
  provider_event_id: string;
  raw: Record<string, unknown>;
}

export interface ProviderBindingRecord {
  id: string;
  tenantId: string;
  provider: string;
  resourceId: string;
  ingressChannelId: string;
  credentialRef?: string | null;
  webhookSecretRef?: string | null;
  createdAt: string;
}

export interface ResolvedProviderTarget {
  binding: ProviderBindingRecord;
  tenantId: string;
  workflowId: string;
  entrypointNodeId: string;
}

export interface ProviderInboundContext {
  req: HttpLikeRequest;
  url: string;
  /** Alternate webhook URLs Twilio may have signed (proxy/tunnel host mismatches). */
  urlCandidates?: string[];
  body: Record<string, unknown>;
  query: Record<string, unknown>;
  headers: Record<string, string | string[] | undefined>;
}

export interface ProviderVerifyInput {
  ctx: ProviderInboundContext;
  authToken: string;
}

export interface ProviderAdapter {
  slug: ProviderSlug;
  providerName: string;
  channel: ProviderChannelKind;
  verify(input: ProviderVerifyInput): boolean | Promise<boolean>;
  extractResourceId(ctx: ProviderInboundContext): string | null;
  normalize(ctx: ProviderInboundContext): ProviderTriggerPayload;
  idempotencyKey(ctx: ProviderInboundContext): string;
}

export interface ProviderHandlerResult {
  status: number;
  body?: Record<string, unknown>;
  contentType?: string;
  rawBody?: string;
}

export interface CredentialReader {
  getAuthToken(tenantId: string, pluginId: string, credentialRef: string): Promise<string | null>;
  getSecret(tenantId: string, pluginId: string, secretRef: string): Promise<string | null>;
  getAccessToken?(tenantId: string, pluginId: string, credentialRef: string): Promise<string | null>;
}

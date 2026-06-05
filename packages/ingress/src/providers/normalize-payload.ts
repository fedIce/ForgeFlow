import { buildWebhookTriggerOutput } from '@flowforge/plugins';
import type { ProviderTriggerPayload } from './types.js';

export function buildProviderTriggerOutput(payload: ProviderTriggerPayload): Record<string, unknown> {
  const inbound = {
    headers: {},
    query: {},
    body: {
      from: payload.from,
      ...(payload.fromJid ? { fromJid: payload.fromJid } : {}),
      to: payload.to,
      body: payload.body,
      ...(payload.subject ? { subject: payload.subject } : {}),
      channel: payload.channel,
      provider: payload.provider,
      provider_event_id: payload.provider_event_id,
    },
    from: payload.from,
    ...(payload.fromJid ? { fromJid: payload.fromJid } : {}),
    to: payload.to,
    body_text: payload.body,
    ...(payload.subject ? { subject: payload.subject } : {}),
    provider_event_id: payload.provider_event_id,
  };

  return buildWebhookTriggerOutput(inbound, {
    _ingress: {
      channel: payload.channel,
      provider: payload.provider,
      provider_event_id: payload.provider_event_id,
    },
    _trigger: true,
  });
}

export function normalizePhone(value: string): string {
  return value.replace(/[^\d+]/g, '');
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

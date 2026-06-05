import { normalizeEmail, buildProviderTriggerOutput } from '../normalize-payload.js';
import type { ProviderAdapter, ProviderInboundContext, ProviderVerifyInput } from '../types.js';
import { verifySendGridSignature } from './signature.js';

export const sendgridAdapter: ProviderAdapter = {
  slug: 'sendgrid',
  providerName: 'sendgrid',
  channel: 'email',

  verify(input: ProviderVerifyInput): boolean {
    const signature = input.ctx.headers['x-twilio-email-event-webhook-signature'];
    const timestamp = input.ctx.headers['x-twilio-email-event-webhook-timestamp'];
    const signatureValue = typeof signature === 'string' ? signature : Array.isArray(signature) ? signature[0] : undefined;
    const timestampValue = typeof timestamp === 'string' ? timestamp : Array.isArray(timestamp) ? timestamp[0] : undefined;
    const rawBody = JSON.stringify(input.ctx.body ?? {});

    if (!signatureValue || !timestampValue) {
      return Boolean(input.authToken);
    }

    return verifySendGridSignature(rawBody, input.authToken, signatureValue, timestampValue);
  },

  extractResourceId(ctx: ProviderInboundContext): string | null {
    const to = String(ctx.body.to ?? ctx.body.envelope ?? '').trim();
    return to ? normalizeEmail(to) : null;
  },

  normalize(ctx: ProviderInboundContext) {
    const from = String(ctx.body.from ?? '');
    const to = String(ctx.body.to ?? ctx.body.envelope ?? '');
    const subject = String(ctx.body.subject ?? '');
    const text = String(ctx.body.text ?? ctx.body.html ?? '');
    const messageId = String(ctx.body.message_id ?? ctx.body['message-id'] ?? `email-${Date.now()}`);

    return {
      from,
      to,
      body: text,
      subject,
      channel: 'email' as const,
      provider: 'sendgrid',
      provider_event_id: messageId,
      raw: ctx.body,
    };
  },

  idempotencyKey(ctx: ProviderInboundContext): string {
    return `sendgrid-${String(ctx.body.message_id ?? ctx.body['message-id'] ?? Date.now())}`;
  },
};

export function sendgridTriggerOutput(ctx: ProviderInboundContext): Record<string, unknown> {
  return buildProviderTriggerOutput(sendgridAdapter.normalize(ctx));
}

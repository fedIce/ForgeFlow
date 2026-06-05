import { normalizePhone, buildProviderTriggerOutput } from '../normalize-payload.js';
import type { ProviderAdapter, ProviderInboundContext, ProviderVerifyInput } from '../types.js';
import { readTwilioParams, twilioSignatureFromHeaders, verifyTwilioSignatureWithCandidates } from './signature.js';

export const twilioSmsAdapter: ProviderAdapter = {
  slug: 'twilio',
  providerName: 'twilio',
  channel: 'sms',

  verify(input: ProviderVerifyInput): boolean {
    const params = readTwilioParams(input.ctx);
    const urls = input.ctx.urlCandidates?.length
      ? input.ctx.urlCandidates
      : [input.ctx.url];
    return verifyTwilioSignatureWithCandidates(
      urls,
      params,
      input.authToken,
      twilioSignatureFromHeaders(input.ctx.headers)
    );
  },

  extractResourceId(ctx: ProviderInboundContext): string | null {
    const params = readTwilioParams(ctx);
    const to = String(params.To ?? params.to ?? '').trim();
    return to ? normalizePhone(to) : null;
  },

  normalize(ctx: ProviderInboundContext) {
    const params = readTwilioParams(ctx);
    const from = String(params.From ?? params.from ?? '');
    const to = String(params.To ?? params.to ?? '');
    const body = String(params.Body ?? params.body ?? '');
    const messageSid = String(params.MessageSid ?? params.SmsSid ?? `sms-${Date.now()}`);

    return {
      from,
      to,
      body,
      channel: 'sms' as const,
      provider: 'twilio',
      provider_event_id: messageSid,
      raw: params,
    };
  },

  idempotencyKey(ctx: ProviderInboundContext): string {
    const params = readTwilioParams(ctx);
    return `twilio-sms-${String(params.MessageSid ?? params.SmsSid ?? Date.now())}`;
  },
};

export function twilioSmsTriggerOutput(ctx: ProviderInboundContext): Record<string, unknown> {
  return buildProviderTriggerOutput(twilioSmsAdapter.normalize(ctx));
}

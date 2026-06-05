import { normalizePhone, buildProviderTriggerOutput } from '../normalize-payload.js';
import type { ProviderAdapter, ProviderInboundContext, ProviderVerifyInput } from '../types.js';
import {
  readTwilioParams,
  twilioSignatureFromHeaders,
  verifyTwilioSignatureWithCandidates,
} from './signature.js';

export const twilioVoiceAdapter: ProviderAdapter = {
  slug: 'twilio-voice',
  providerName: 'twilio',
  channel: 'voice',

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
    const speech = String(params.SpeechResult ?? params.Digits ?? '');
    const callSid = String(params.CallSid ?? `call-${Date.now()}`);
    const status = String(params.CallStatus ?? 'unknown');

    return {
      from,
      to,
      body: speech || `Inbound call status: ${status}`,
      channel: 'voice' as const,
      provider: 'twilio',
      provider_event_id: callSid,
      raw: params,
    };
  },

  idempotencyKey(ctx: ProviderInboundContext): string {
    const params = readTwilioParams(ctx);
    const callSid = String(params.CallSid ?? 'unknown');
    const speech = String(params.SpeechResult ?? params.Digits ?? 'initial');
    return `twilio-voice-${callSid}-${speech.slice(0, 32)}`;
  },
};

export function twilioVoiceTriggerOutput(ctx: ProviderInboundContext): Record<string, unknown> {
  return buildProviderTriggerOutput(twilioVoiceAdapter.normalize(ctx));
}

export function isVoiceGatherCallback(ctx: ProviderInboundContext): boolean {
  const params = readTwilioParams(ctx);
  return Boolean(params.SpeechResult || params.Digits);
}

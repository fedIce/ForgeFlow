import { buildProviderTriggerOutput } from '../normalize-payload.js';
import type { ProviderAdapter, ProviderInboundContext, ProviderVerifyInput } from '../types.js';
import { verifyWhatsAppSignature, whatsAppSignatureFromHeaders } from './signature.js';

function firstMessage(ctx: ProviderInboundContext): Record<string, unknown> | null {
  const entry = (ctx.body.entry as Array<Record<string, unknown>> | undefined)?.[0];
  const changes = entry?.changes as Array<Record<string, unknown>> | undefined;
  const value = changes?.[0]?.value as Record<string, unknown> | undefined;
  const messages = value?.messages as Array<Record<string, unknown>> | undefined;
  return messages?.[0] ?? null;
}

export const whatsappAdapter: ProviderAdapter = {
  slug: 'whatsapp',
  providerName: 'whatsapp',
  channel: 'whatsapp',

  verify(input: ProviderVerifyInput): boolean {
    const rawBody = JSON.stringify(input.ctx.body ?? {});
    return verifyWhatsAppSignature(rawBody, input.authToken, whatsAppSignatureFromHeaders(input.ctx.headers));
  },

  extractResourceId(ctx: ProviderInboundContext): string | null {
    const entry = (ctx.body.entry as Array<Record<string, unknown>> | undefined)?.[0];
    const changes = entry?.changes as Array<Record<string, unknown>> | undefined;
    const value = changes?.[0]?.value as Record<string, unknown> | undefined;
    const metadata = value?.metadata as Record<string, unknown> | undefined;
    const phoneNumberId = String(metadata?.phone_number_id ?? '').trim();
    return phoneNumberId || null;
  },

  normalize(ctx: ProviderInboundContext) {
    const message = firstMessage(ctx);
    const from = String(message?.from ?? '');
    const messageId = String(message?.id ?? `wa-${Date.now()}`);
    const textBody = ((message?.text as Record<string, unknown> | undefined)?.body as string | undefined) ?? '';

    const entry = (ctx.body.entry as Array<Record<string, unknown>> | undefined)?.[0];
    const changes = entry?.changes as Array<Record<string, unknown>> | undefined;
    const value = changes?.[0]?.value as Record<string, unknown> | undefined;
    const metadata = value?.metadata as Record<string, unknown> | undefined;
    const to = String(metadata?.display_phone_number ?? metadata?.phone_number_id ?? '');

    return {
      from,
      to,
      body: textBody,
      channel: 'whatsapp' as const,
      provider: 'whatsapp',
      provider_event_id: messageId,
      raw: ctx.body,
    };
  },

  idempotencyKey(ctx: ProviderInboundContext): string {
    const message = firstMessage(ctx);
    return `whatsapp-${String(message?.id ?? Date.now())}`;
  },
};

export function whatsAppVerifyChallenge(query: Record<string, unknown>): string | null {
  const mode = String(query['hub.mode'] ?? '');
  const challenge = String(query['hub.challenge'] ?? '');
  if (mode === 'subscribe' && challenge) return challenge;
  return null;
}

export function whatsAppTriggerOutput(ctx: ProviderInboundContext): Record<string, unknown> {
  return buildProviderTriggerOutput(whatsappAdapter.normalize(ctx));
}

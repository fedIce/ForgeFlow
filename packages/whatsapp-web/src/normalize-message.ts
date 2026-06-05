import type { WhatsAppWebNormalizedMessage } from './types.js';

export function jidToPhone(jid: string): string {
  const local = jid.split('@')[0] ?? jid;
  return local.split(':')[0] ?? local;
}

export function normalizeWhatsAppWebInbound(input: {
  fromJid: string;
  toJid?: string;
  body: string;
  messageId: string;
  raw: Record<string, unknown>;
}): WhatsAppWebNormalizedMessage {
  const from = jidToPhone(input.fromJid);
  const to = input.toJid ? jidToPhone(input.toJid) : '';
  const messageId = input.messageId.trim() || `wa-web-${Date.now()}`;

  return {
    from,
    fromJid: input.fromJid || undefined,
    to,
    body: input.body,
    channel: 'whatsapp',
    provider: 'whatsapp-web',
    provider_event_id: messageId,
    raw: { ...input.raw, fromJid: input.fromJid },
  };
}

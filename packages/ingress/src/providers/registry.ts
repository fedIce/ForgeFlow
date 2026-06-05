import type { ProviderAdapter, ProviderSlug } from './types.js';
import { twilioSmsAdapter } from './twilio/sms-adapter.js';
import { twilioVoiceAdapter } from './twilio/voice-adapter.js';
import { whatsappAdapter } from './whatsapp/adapter.js';
import { sendgridAdapter } from './sendgrid/adapter.js';

const adapters: ProviderAdapter[] = [
  twilioSmsAdapter,
  twilioVoiceAdapter,
  whatsappAdapter,
  sendgridAdapter,
];

export function getProviderAdapter(slug: string): ProviderAdapter | null {
  return adapters.find((adapter) => adapter.slug === slug) ?? null;
}

export function listProviderAdapters(): ProviderAdapter[] {
  return [...adapters];
}

export function resolveProviderSlug(routeProvider: string, subpath?: string): ProviderSlug | null {
  const provider = routeProvider.toLowerCase();
  if (provider === 'twilio' && subpath?.startsWith('voice')) return 'twilio-voice';
  if (provider === 'twilio') return 'twilio';
  if (provider === 'whatsapp') return 'whatsapp';
  if (provider === 'sendgrid') return 'sendgrid';
  return null;
}

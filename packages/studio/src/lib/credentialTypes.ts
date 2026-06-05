import type { CredentialTypeDefinition } from '../api';

export const GOOGLE_INTEGRATION_PLUGIN_ID = 'integration.google';
export const GEMINI_MODEL_PLUGIN_ID = 'ai_model.gemini';
export const DEFAULT_GEMINI_API_HOST = 'https://generativelanguage.googleapis.com';

export const NODE_CREDENTIAL_PLUGIN: Record<string, string> = {
  'action.gmail.send': GOOGLE_INTEGRATION_PLUGIN_ID,
  'action.google.sheets': GOOGLE_INTEGRATION_PLUGIN_ID,
  'trigger.gmail.inbound': GOOGLE_INTEGRATION_PLUGIN_ID,
  'trigger.google.sheets': GOOGLE_INTEGRATION_PLUGIN_ID,
  'ai_model.gemini': GEMINI_MODEL_PLUGIN_ID,
  'trigger.sms.twilio': 'trigger.sms.twilio',
  'trigger.voice.twilio': 'trigger.voice.twilio',
  'trigger.whatsapp': 'trigger.whatsapp',
  'trigger.email.inbound': 'trigger.email.inbound',
};

export function slugifyCredentialRef(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'credential';
}

/** Used when /api/credentials/types is still loading or unreachable (e.g. tunnel auth hiccup). */
export const FALLBACK_CREDENTIAL_TYPES: CredentialTypeDefinition[] = [
  {
    pluginId: 'trigger.sms.twilio',
    label: 'Twilio SMS',
    description: 'Auth token for inbound SMS webhooks',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.sms.twilio'],
  },
  {
    pluginId: 'trigger.voice.twilio',
    label: 'Twilio Voice',
    description: 'Auth token for inbound voice webhooks',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.voice.twilio'],
  },
  {
    pluginId: 'trigger.whatsapp',
    label: 'WhatsApp',
    description: 'App secret for Meta webhook verification',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.whatsapp'],
  },
  {
    pluginId: 'trigger.email.inbound',
    label: 'SendGrid Inbound',
    description: 'Webhook verification key for inbound email',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.email.inbound'],
  },
];

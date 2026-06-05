import { randomUUID } from 'node:crypto';
import type { WorkflowScript } from '@flowforge/contracts';
import type { ChannelRegistry } from './registry/ChannelRegistry.js';
import type { ProviderBindingRegistry } from './registry/ProviderBindingRegistry.js';
import { webhookPathSuffix } from './normalizers/webhook.js';
import { normalizeEmail, normalizePhone } from './providers/normalize-payload.js';

export function extractWebhookTriggersFromScript(script: WorkflowScript): Array<{
  nodeId: string;
  path: string;
  methods: string[];
}> {
  const triggers: Array<{ nodeId: string; path: string; methods: string[] }> = [];

  for (const node of script.nodes) {
    if (node.type !== 'trigger.webhook') continue;
    const config = (node.config ?? {}) as Record<string, unknown>;
    const method = String(config.method ?? 'POST').toUpperCase();
    triggers.push({
      nodeId: node.id,
      path: webhookPathSuffix(config, node.id),
      methods: [method],
    });
  }

  return triggers;
}

export interface ProviderTriggerDescriptor {
  nodeId: string;
  nodeType: string;
  provider: string;
  resourceId: string;
  path: string;
  credentialRef?: string | null;
  webhookSecretRef?: string | null;
}

export function extractProviderTriggersFromScript(script: WorkflowScript): ProviderTriggerDescriptor[] {
  const triggers: ProviderTriggerDescriptor[] = [];

  for (const node of script.nodes) {
    const config = (node.config ?? {}) as Record<string, unknown>;

    if (node.type === 'trigger.sms.twilio') {
      const phone = normalizePhone(String(config.phoneNumber ?? ''));
      if (!phone) continue;
      triggers.push({
        nodeId: node.id,
        nodeType: node.type,
        provider: 'twilio',
        resourceId: phone,
        path: `ingress/twilio/sms/${phone}`,
        credentialRef: String(config.credentialRef ?? 'default'),
      });
      continue;
    }

    if (node.type === 'trigger.voice.twilio') {
      const phone = normalizePhone(String(config.phoneNumber ?? ''));
      if (!phone) continue;
      triggers.push({
        nodeId: node.id,
        nodeType: node.type,
        provider: 'twilio-voice',
        resourceId: phone,
        path: `ingress/twilio/voice/${phone}`,
        credentialRef: String(config.credentialRef ?? 'default'),
      });
      continue;
    }

    if (node.type === 'trigger.whatsapp') {
      const connectionMode = String(config.connectionMode ?? 'meta');
      if (connectionMode === 'web') {
        continue;
      }
      const phoneNumberId = String(config.phoneNumberId ?? '').trim();
      if (!phoneNumberId) continue;
      triggers.push({
        nodeId: node.id,
        nodeType: node.type,
        provider: 'whatsapp',
        resourceId: phoneNumberId,
        path: `ingress/whatsapp/${phoneNumberId}`,
        credentialRef: String(config.credentialRef ?? 'default'),
        webhookSecretRef: String(config.verifyToken ?? 'default'),
      });
      continue;
    }

    if (node.type === 'trigger.email.inbound') {
      const address = normalizeEmail(String(config.inboundAddress ?? ''));
      if (!address) continue;
      triggers.push({
        nodeId: node.id,
        nodeType: node.type,
        provider: 'sendgrid',
        resourceId: address,
        path: `ingress/sendgrid/${encodeURIComponent(address)}`,
        credentialRef: String(config.credentialRef ?? 'default'),
      });
    }
  }

  return triggers;
}

export async function syncPublishedWorkflowChannels(
  registry: ChannelRegistry,
  tenantId: string,
  script: WorkflowScript
): Promise<void> {
  const webhookTriggers = extractWebhookTriggersFromScript(script);
  const providerTriggers = extractProviderTriggersFromScript(script);

  const allTriggers = [
    ...webhookTriggers,
    ...providerTriggers.map((t) => ({
      nodeId: t.nodeId,
      path: t.path,
      methods: ['POST'],
    })),
  ];

  await registry.syncWebhookChannels({
    tenantId,
    workflowId: script.id,
    triggers: allTriggers,
  });
}

export async function syncPublishedProviderBindings(
  channelRegistry: ChannelRegistry,
  bindingRegistry: ProviderBindingRegistry,
  tenantId: string,
  script: WorkflowScript
): Promise<void> {
  const providerTriggers = extractProviderTriggersFromScript(script);
  const channels = await channelRegistry.listByWorkflow(tenantId, script.id);

  const bindings = providerTriggers
    .map((trigger) => {
      const channel = channels.find(
        (c) => c.entrypointNodeId === trigger.nodeId && c.path === trigger.path
      );
      if (!channel) return null;
      return {
        provider: trigger.provider,
        resourceId: trigger.resourceId,
        ingressChannelId: channel.id,
        entrypointNodeId: trigger.nodeId,
        credentialRef: trigger.credentialRef ?? null,
        webhookSecretRef: trigger.webhookSecretRef ?? null,
      };
    })
    .filter(Boolean) as Array<{
    provider: string;
    resourceId: string;
    ingressChannelId: string;
    entrypointNodeId: string;
    credentialRef?: string | null;
    webhookSecretRef?: string | null;
  }>;

  await bindingRegistry.syncProviderBindings({
    tenantId,
    workflowId: script.id,
    bindings,
  });
}

export async function syncPublishedIngress(
  channelRegistry: ChannelRegistry,
  bindingRegistry: ProviderBindingRegistry,
  tenantId: string,
  script: WorkflowScript
): Promise<void> {
  await syncPublishedWorkflowChannels(channelRegistry, tenantId, script);
  await syncPublishedProviderBindings(channelRegistry, bindingRegistry, tenantId, script);
}

export function buildProviderTriggerPath(nodeType: string, config: Record<string, unknown>): string | null {
  if (nodeType === 'trigger.sms.twilio') {
    const phone = normalizePhone(String(config.phoneNumber ?? ''));
    return phone ? `ingress/twilio/sms/${phone}` : null;
  }
  if (nodeType === 'trigger.voice.twilio') {
    const phone = normalizePhone(String(config.phoneNumber ?? ''));
    return phone ? `ingress/twilio/voice/${phone}` : null;
  }
  if (nodeType === 'trigger.whatsapp') {
    if (String(config.connectionMode ?? 'meta') === 'web') {
      return null;
    }
    const id = String(config.phoneNumberId ?? '').trim();
    return id ? `ingress/whatsapp/${id}` : null;
  }
  if (nodeType === 'trigger.email.inbound') {
    const address = normalizeEmail(String(config.inboundAddress ?? ''));
    return address ? `ingress/sendgrid/${encodeURIComponent(address)}` : null;
  }
  return null;
}

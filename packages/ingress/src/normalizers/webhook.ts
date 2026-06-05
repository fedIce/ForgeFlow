import { buildWebhookTriggerOutput } from '@flowforge/plugins';
import { webhookPathSuffix, normalizeHookPathSuffix } from './paths.js';
import type { WebhookTriggerMatch } from '../types.js';

export function findWebhookTriggerByPath(
  nodes: Array<{ id: string; type: string; config?: Record<string, unknown> }>,
  pathSuffix: string
): WebhookTriggerMatch | null {
  const normalized = normalizeHookPathSuffix(pathSuffix);

  for (const node of nodes) {
    if (node.type !== 'trigger.webhook') continue;
    const nodePath = webhookPathSuffix(node.config, node.id);
    if (nodePath === normalized || node.id === normalized) {
      return { nodeId: node.id, config: node.config ?? {} };
    }
  }

  return null;
}

export function methodAllowed(configured: unknown, actual: string): boolean {
  const expected = String(configured ?? 'POST').toUpperCase();
  return expected === actual.toUpperCase();
}

export function buildWebhookOutput(
  inbound: Record<string, unknown>,
  config: Record<string, unknown>,
  pathSuffix: string,
  method: string
): Record<string, unknown> {
  const configuredHeaders = (config.headers as Record<string, unknown>) ?? {};
  return buildWebhookTriggerOutput(inbound, {
    headers: {
      ...configuredHeaders,
      ...(inbound.headers as Record<string, unknown> | undefined),
    },
    _webhook: {
      method,
      path: pathSuffix,
      customBaseUrl: config.customBaseUrl,
      authentication: config.authentication ?? 'none',
      responseMode: config.responseMode ?? 'immediate',
      configuredHeaders,
    },
    _trigger: true,
  });
}

export { webhookPathSuffix, normalizeHookPathSuffix };

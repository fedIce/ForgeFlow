import { webhookPathSuffix, normalizeHookPathSuffix } from './paths.js';

export interface WebhookTriggerMatch {
  nodeId: string;
  config: Record<string, unknown>;
}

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

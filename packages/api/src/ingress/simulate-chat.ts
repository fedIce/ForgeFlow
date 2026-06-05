import { buildChatTriggerOutput } from '@flowforge/plugins';
import type { WorkflowScript } from '@flowforge/contracts';
import type { WebhookTestCaptureStore } from '../webhooks/test-capture-store.js';

export interface SimulateChatTriggerInput {
  tenantId: string;
  workflowId: string;
  nodeId: string;
  message: string;
  sessionId?: string;
  userId?: string;
}

export interface SimulateChatTriggerDeps {
  testCapture?: WebhookTestCaptureStore;
}

export function resolveChatTriggerNode(
  script: WorkflowScript,
  entrypointNodeId?: string
) {
  if (entrypointNodeId) {
    const explicit = script.nodes.find(
      (node) => node.id === entrypointNodeId && node.type === 'trigger.chat'
    );
    if (explicit) return explicit;
  }
  return script.nodes.find((node) => node.type === 'trigger.chat');
}

function findChatTriggerNode(
  script: WorkflowScript,
  nodeId: string
): { config: Record<string, unknown> } | null {
  const node = script.nodes.find((entry) => entry.id === nodeId);
  if (!node || node.type !== 'trigger.chat') return null;
  return { config: (node.config ?? {}) as Record<string, unknown> };
}

export async function simulateChatTrigger(
  deps: SimulateChatTriggerDeps,
  script: WorkflowScript,
  input: SimulateChatTriggerInput
) {
  const trigger = findChatTriggerNode(script, input.nodeId);
  if (!trigger) {
    return { ok: false as const, status: 404, error: 'Chat trigger node not found' };
  }

  const message = input.message.trim();
  if (!message) {
    return { ok: false as const, status: 400, error: 'Message is required' };
  }

  const sessionId = input.sessionId?.trim() || `chat-${Date.now()}`;
  const userId =
    input.userId?.trim() ||
    String(trigger.config.defaultUserId ?? 'user');

  const output = buildChatTriggerOutput(message, { sessionId, userId });

  deps.testCapture?.capture({
    workflowId: input.workflowId,
    nodeId: input.nodeId,
    pathSuffix: 'chat',
    method: 'POST',
    payload: { message, sessionId, userId },
    output,
    receivedAt: new Date().toISOString(),
  });

  return {
    ok: true as const,
    status: 200,
    sessionId,
    userId,
    output,
  };
}

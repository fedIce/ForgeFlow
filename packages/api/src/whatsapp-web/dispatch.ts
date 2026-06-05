import { buildProviderTriggerOutput, executeViaEngine, resolveWhatsAppChannelReply } from '@flowforge/ingress';
import type { ExecutionEngine } from '@flowforge/engine';
import { createBuiltinRegistry } from '@flowforge/plugins';
import type { InMemoryRuntimeContextStore } from '@flowforge/storage';
import {
  buildWhatsAppWebSessionKey,
  extractWhatsAppWebTargetsFromScript,
  type WhatsAppWebInboundEvent,
  type WhatsAppWebSessionManager,
} from '@flowforge/whatsapp-web';
import type { TriggerListenStore } from '../trigger-listen/trigger-listen-store.js';
import type { WebhookTestCaptureStore } from '../webhooks/test-capture-store.js';

type WorkflowStoreLike = {
  getActiveVersion: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ versionId: string; script: import('@flowforge/contracts').WorkflowScript } | null>;
};

const manifestLookup = {
  getChannelDelivery(nodeType: string) {
    return createBuiltinRegistry().get(nodeType)?.manifest.agentCapabilities?.channelDelivery;
  },
};

function resolveReplyRecipient(normalized: WhatsAppWebInboundEvent['normalized']): string {
  const fromJid =
    normalized.fromJid ??
    (typeof normalized.raw?.fromJid === 'string' ? normalized.raw.fromJid : undefined);
  return fromJid?.trim() || normalized.from;
}

function isDraftListenActive(
  triggerListenStore: TriggerListenStore | undefined,
  workflowId: string,
  nodeId: string
): boolean {
  if (!triggerListenStore) return false;
  return triggerListenStore
    .list(workflowId)
    .some((session) => session.nodeId === nodeId && !session.published);
}

export async function sendWhatsAppWebReply(deps: {
  whatsappWebSessionManager: WhatsAppWebSessionManager;
  tenantId: string;
  workflowId: string;
  nodeId: string;
  to: string;
  message: string;
}): Promise<{ messageId?: string }> {
  const sessionKey = buildWhatsAppWebSessionKey({
    tenantId: deps.tenantId,
    workflowId: deps.workflowId,
    nodeId: deps.nodeId,
  });
  return deps.whatsappWebSessionManager.sendTextMessage(sessionKey, deps.to, deps.message);
}

export async function dispatchWhatsAppWebInbound(deps: {
  event: WhatsAppWebInboundEvent;
  workflowStore: WorkflowStoreLike;
  engine: ExecutionEngine;
  runtimeStore: InMemoryRuntimeContextStore;
  testCapture: WebhookTestCaptureStore;
  whatsappWebSessionManager: WhatsAppWebSessionManager;
  triggerListenStore?: TriggerListenStore;
}): Promise<void> {
  const { target, normalized } = deps.event;
  const output = buildProviderTriggerOutput(normalized);

  deps.testCapture.capture({
    workflowId: target.workflowId,
    nodeId: target.nodeId,
    pathSuffix: `whatsapp-web/${target.workflowId}/${target.nodeId}`,
    method: 'MESSAGE',
    payload: normalized.raw,
    output,
    receivedAt: new Date().toISOString(),
  });

  if (
    isDraftListenActive(deps.triggerListenStore, target.workflowId, target.nodeId)
  ) {
    return;
  }

  const active = await deps.workflowStore.getActiveVersion(target.tenantId, target.workflowId);
  if (!active) {
    console.warn(
      `[whatsapp-web] inbound captured for ${target.workflowId}/${target.nodeId} — publish the workflow to send replies automatically`
    );
    return;
  }

  const node = active.script.nodes.find((entry) => entry.id === target.nodeId);
  if (!node || node.type !== 'trigger.whatsapp') return;

  const connectionMode = String((node.config ?? {}).connectionMode ?? 'meta');
  if (connectionMode !== 'web') {
    console.warn(
      `[whatsapp-web] published trigger ${target.nodeId} is not in Web mode — set connectionMode to "web" and republish`
    );
    return;
  }

  let result;
  try {
    result = await executeViaEngine(
      (envelope) => deps.engine.execute(envelope),
      {
        tenantId: target.tenantId,
        workflowId: target.workflowId,
        entrypointNodeId: target.nodeId,
        payload: output,
        idempotencyKey: `whatsapp-web-${normalized.provider_event_id}`,
        metadata: {
          provider: 'whatsapp-web',
          providerChannel: 'whatsapp',
          resourceId: buildWhatsAppWebSessionKey(target),
        },
      },
      {
        getContext: (runId) => deps.runtimeStore.getContext(runId),
      }
    );
  } catch (err) {
    console.error('[whatsapp-web] workflow execution failed:', err);
    return;
  }

  const reply = resolveWhatsAppChannelReply(result.nodeOutputs, active.script, { manifestLookup });
  if (!reply?.messageText) {
    console.warn(
      `[whatsapp-web] no reply text for run ${result.runId} — attach action.whatsapp.reply to the agent or ensure the agent returns text`
    );
    return;
  }

  const sessionKey = buildWhatsAppWebSessionKey(target);
  const recipient = resolveReplyRecipient(normalized);
  try {
    const sent = await deps.whatsappWebSessionManager.sendTextMessage(
      sessionKey,
      recipient,
      reply.messageText
    );
    console.info(
      `[whatsapp-web] sent reply to ${recipient}${sent.messageId ? ` (id ${sent.messageId})` : ''}`
    );
  } catch (err) {
    console.error('[whatsapp-web] outbound reply failed:', err);
  }
}

export function createWhatsAppWebInboundHandler(deps: {
  workflowStore: WorkflowStoreLike;
  engine: ExecutionEngine;
  runtimeStore: InMemoryRuntimeContextStore;
  testCapture: WebhookTestCaptureStore;
  whatsappWebSessionManager: WhatsAppWebSessionManager;
  triggerListenStore?: TriggerListenStore;
}): (event: WhatsAppWebInboundEvent) => Promise<void> {
  return async (event) => {
    await dispatchWhatsAppWebInbound({ ...deps, event });
  };
}

export async function syncPublishedWhatsAppWebSessions(deps: {
  manager: WhatsAppWebSessionManager;
  tenantId: string;
  script: import('@flowforge/contracts').WorkflowScript;
}): Promise<void> {
  const targets = extractWhatsAppWebTargetsFromScript(deps.tenantId, deps.script, true);
  await deps.manager.syncWorkflowSessions(deps.tenantId, deps.script.id, targets);
}

export async function restoreWhatsAppWebSessions(deps: {
  manager: WhatsAppWebSessionManager;
  tenantId: string;
  workflowStore: {
    listWorkflows: (tenantId: string) => Promise<Array<{ id: string }>>;
    getActiveVersion: (
      tenantId: string,
      workflowId: string
    ) => Promise<{ versionId: string; script: import('@flowforge/contracts').WorkflowScript } | null>;
  };
}): Promise<void> {
  const workflows = await deps.workflowStore.listWorkflows(deps.tenantId);
  for (const workflow of workflows) {
    const active = await deps.workflowStore.getActiveVersion(deps.tenantId, workflow.id);
    if (!active) continue;
    await syncPublishedWhatsAppWebSessions({
      manager: deps.manager,
      tenantId: deps.tenantId,
      script: active.script,
    });
  }
}

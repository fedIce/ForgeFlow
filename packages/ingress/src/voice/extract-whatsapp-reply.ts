import type { WorkflowScript } from '@flowforge/contracts';
import type { ManifestLookup } from './extract-voice-respond.js';

export interface WhatsAppChannelReply {
  messageText: string;
}

function parseWhatsAppReplyFromOutput(
  output: Record<string, unknown> | undefined
): WhatsAppChannelReply | null {
  if (!output) return null;
  const messageText = String(output.messageText ?? output.message ?? output.text ?? '').trim();
  if (!messageText) return null;
  return { messageText: messageText.slice(0, 4096) };
}

function readNodeOutput(
  nodeOutputs: Record<string, unknown>,
  nodeId: string
): WhatsAppChannelReply | null {
  const entry = nodeOutputs[nodeId] as { output?: Record<string, unknown>; status?: string } | undefined;
  if (!entry || entry.status !== 'success' || !entry.output) return null;
  return parseWhatsAppReplyFromOutput(entry.output);
}

function readExecutionChainReplies(
  nodeOutputs: Record<string, unknown>,
  script: WorkflowScript | undefined,
  respondNodeId?: string
): WhatsAppChannelReply | null {
  if (respondNodeId) {
    const explicit = readNodeOutput(nodeOutputs, respondNodeId);
    if (explicit) return explicit;
  }

  if (script) {
    for (const node of script.nodes) {
      if (node.type !== 'action.whatsapp.reply') continue;
      const match = readNodeOutput(nodeOutputs, node.id);
      if (match) return match;
    }
  }

  for (const key of Object.keys(nodeOutputs)) {
    const match = readNodeOutput(nodeOutputs, key);
    if (match) return match;
  }

  return null;
}

function isWhatsAppDeliveryTool(
  nodeType: string | undefined,
  output: Record<string, unknown> | undefined,
  manifestLookup?: ManifestLookup
): boolean {
  if (nodeType && manifestLookup?.getChannelDelivery?.(nodeType) === 'whatsapp') {
    return true;
  }
  return parseWhatsAppReplyFromOutput(output) !== null;
}

function readWhatsAppToolCallsFromAgent(
  nodeOutputs: Record<string, unknown>,
  script: WorkflowScript | undefined,
  manifestLookup?: ManifestLookup
): WhatsAppChannelReply | null {
  let last: WhatsAppChannelReply | null = null;

  for (const entry of Object.values(nodeOutputs)) {
    const record = entry as {
      output?: { toolCalls?: unknown[]; text?: string };
      status?: string;
    };
    if (record.status !== 'success' || !Array.isArray(record.output?.toolCalls)) continue;

    for (const call of record.output.toolCalls as Array<{
      toolNodeId?: string;
      output?: Record<string, unknown>;
      error?: string;
    }>) {
      if (call.error) continue;
      const nodeType = script?.nodes.find((n) => n.id === call.toolNodeId)?.type;
      if (!isWhatsAppDeliveryTool(nodeType, call.output, manifestLookup)) continue;
      const reply = parseWhatsAppReplyFromOutput(call.output);
      if (reply) last = reply;
    }
  }

  return last;
}

function readAgentTextFallback(nodeOutputs: Record<string, unknown>): WhatsAppChannelReply | null {
  for (const entry of Object.values(nodeOutputs)) {
    const output = (entry as { output?: Record<string, unknown>; status?: string })?.output;
    if (!output) continue;
    const text = String(output.text ?? '').trim();
    if (text) {
      return { messageText: text.slice(0, 4096) };
    }
  }
  return null;
}

export function resolveWhatsAppChannelReply(
  nodeOutputs: Record<string, unknown> | undefined,
  script: WorkflowScript | undefined,
  options?: { respondNodeId?: string; manifestLookup?: ManifestLookup }
): WhatsAppChannelReply | null {
  if (!nodeOutputs) return null;

  const executionReply = readExecutionChainReplies(
    nodeOutputs,
    script,
    options?.respondNodeId
  );
  if (executionReply) return executionReply;

  const toolReply = readWhatsAppToolCallsFromAgent(
    nodeOutputs,
    script,
    options?.manifestLookup
  );
  if (toolReply) return toolReply;

  return readAgentTextFallback(nodeOutputs);
}

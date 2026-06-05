import type { WorkflowScript } from '@flowforge/contracts';

export interface VoiceChannelReply {
  speakText: string;
  endCall: boolean;
}

/** @deprecated Use VoiceChannelReply */
export type VoiceRespondOutput = VoiceChannelReply;

export interface ManifestLookup {
  getChannelDelivery?(nodeType: string): string | undefined;
}

function parseVoiceReplyFromOutput(
  output: Record<string, unknown> | undefined
): VoiceChannelReply | null {
  if (!output) return null;
  const speakText = String(output.speakText ?? '').trim();
  if (!speakText) return null;
  return {
    speakText,
    endCall: Boolean(output.endCall),
  };
}

function readNodeOutput(
  nodeOutputs: Record<string, unknown>,
  nodeId: string
): VoiceChannelReply | null {
  const entry = nodeOutputs[nodeId] as { output?: Record<string, unknown>; status?: string } | undefined;
  if (!entry || entry.status !== 'success' || !entry.output) return null;
  return parseVoiceReplyFromOutput(entry.output);
}

function readExecutionChainReplies(
  nodeOutputs: Record<string, unknown>,
  script: WorkflowScript | undefined,
  respondNodeId?: string
): VoiceChannelReply | null {
  if (respondNodeId) {
    const explicit = readNodeOutput(nodeOutputs, respondNodeId);
    if (explicit) return explicit;
  }

  if (script) {
    for (const node of script.nodes) {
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

function isVoiceDeliveryTool(
  nodeType: string | undefined,
  output: Record<string, unknown> | undefined,
  manifestLookup?: ManifestLookup
): boolean {
  if (nodeType && manifestLookup?.getChannelDelivery?.(nodeType) === 'voice') {
    return true;
  }
  return parseVoiceReplyFromOutput(output) !== null;
}

function readVoiceToolCallsFromAgent(
  nodeOutputs: Record<string, unknown>,
  script: WorkflowScript | undefined,
  manifestLookup?: ManifestLookup
): VoiceChannelReply | null {
  let last: VoiceChannelReply | null = null;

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
      if (!isVoiceDeliveryTool(nodeType, call.output, manifestLookup)) continue;
      const reply = parseVoiceReplyFromOutput(call.output);
      if (reply) last = reply;
    }
  }

  return last;
}

function readAgentTextFallback(nodeOutputs: Record<string, unknown>): VoiceChannelReply | null {
  for (const entry of Object.values(nodeOutputs)) {
    const output = (entry as { output?: Record<string, unknown>; status?: string })?.output;
    if (!output) continue;
    const text = String(output.text ?? '').trim();
    if (text) {
      return { speakText: text.slice(0, 1200), endCall: Boolean(output.endCall) };
    }
  }
  return null;
}

export function resolveVoiceChannelReply(
  nodeOutputs: Record<string, unknown> | undefined,
  script: WorkflowScript | undefined,
  options?: { respondNodeId?: string; manifestLookup?: ManifestLookup }
): VoiceChannelReply | null {
  if (!nodeOutputs) return null;

  const executionReply = readExecutionChainReplies(
    nodeOutputs,
    script,
    options?.respondNodeId
  );
  if (executionReply) return executionReply;

  const toolReply = readVoiceToolCallsFromAgent(
    nodeOutputs,
    script,
    options?.manifestLookup
  );
  if (toolReply) return toolReply;

  return readAgentTextFallback(nodeOutputs);
}

/** @deprecated Use resolveVoiceChannelReply */
export function extractVoiceRespondOutput(
  nodeOutputs: Record<string, unknown> | undefined,
  script: WorkflowScript | undefined,
  respondNodeId?: string
): VoiceChannelReply | null {
  return resolveVoiceChannelReply(nodeOutputs, script, { respondNodeId });
}

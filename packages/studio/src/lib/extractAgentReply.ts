import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { CanvasDocument } from '@flowforge/canvas-core';
import type { CanvasStoreApi } from '../store/canvasStore';
import { getFlowExecutionOrderFromEntrypoint } from './nodeGraph';

const AGENT_NODE_TYPES = new Set(['ai_agent.tools']);
const VOICE_REPLY_NODE_TYPES = new Set(['action.voice.respond', 'action.voice.speak']);
const WHATSAPP_REPLY_NODE_TYPES = new Set(['action.whatsapp.reply']);

function readReplyText(output: Record<string, unknown> | undefined): string {
  if (!output) return '';
  return String(output.text ?? output.speakText ?? output.messageText ?? output.message ?? '').trim();
}

function readVoiceToolCalls(
  output: Record<string, unknown> | undefined,
  nodeTypeById: Map<string, string>
): string {
  const toolCalls = output?.toolCalls;
  if (!Array.isArray(toolCalls)) return '';

  let lastVoice = '';
  let lastAny = '';
  for (const call of toolCalls) {
    const record = call as { toolNodeId?: string; output?: Record<string, unknown> } | undefined;
    const text = readReplyText(record?.output);
    if (!text) continue;
    lastAny = text;
    const nodeType = record?.toolNodeId ? nodeTypeById.get(record.toolNodeId) : undefined;
    if (
      nodeType === 'action.voice.speak' ||
      nodeType === 'action.voice.respond' ||
      nodeType === 'action.whatsapp.reply' ||
      String(record?.output?.speakText ?? record?.output?.messageText ?? '').trim()
    ) {
      lastVoice = text;
    }
  }
  return lastVoice || lastAny;
}

function readAgentStepReply(
  result: NodeExecutionOutput | undefined,
  nodeTypeById: Map<string, string>
): string {
  if (result?.status !== 'success') return '';
  const output = result.output as Record<string, unknown> | undefined;
  return readReplyText(output) || readVoiceToolCalls(output, nodeTypeById);
}

function orderedNodesForReply(
  canvasNodes: Array<{ id: string; type: string }>,
  canvas?: CanvasDocument,
  triggerNodeId?: string
): Array<{ id: string; type: string }> {
  if (!triggerNodeId || !canvas) {
    return canvasNodes;
  }
  const order = getFlowExecutionOrderFromEntrypoint(canvas, triggerNodeId);
  const byId = new Map(canvasNodes.map((node) => [node.id, node]));
  return order.map((id) => byId.get(id)).filter((node): node is { id: string; type: string } => !!node);
}

function scanAgentReplies(
  chain: Record<string, NodeExecutionOutput>,
  nodeTypeById: Map<string, string>,
  nodeIds: Iterable<string>
): string | null {
  for (const nodeId of nodeIds) {
    const nodeType = nodeTypeById.get(nodeId);
    if (!nodeType || !AGENT_NODE_TYPES.has(nodeType)) continue;
    const text = readAgentStepReply(chain[nodeId], nodeTypeById);
    if (text) return text;
  }
  return null;
}

export function extractAgentReplyFromChain(
  chain: Record<string, NodeExecutionOutput>,
  canvasNodes: Array<{ id: string; type: string }>,
  options?: { triggerNodeId?: string; canvas?: CanvasDocument }
): string | null {
  const nodeTypeById = new Map(canvasNodes.map((node) => [node.id, node.type]));
  const ordered = orderedNodesForReply(canvasNodes, options?.canvas, options?.triggerNodeId);

  const agentReply =
    scanAgentReplies(
      chain,
      nodeTypeById,
      ordered.filter((node) => AGENT_NODE_TYPES.has(node.type)).map((node) => node.id)
    ) ??
    scanAgentReplies(chain, nodeTypeById, Object.keys(chain));
  if (agentReply) return agentReply;

  for (const node of ordered) {
    if (!VOICE_REPLY_NODE_TYPES.has(node.type) && !WHATSAPP_REPLY_NODE_TYPES.has(node.type)) continue;
    const text = readReplyText(chain[node.id]?.output as Record<string, unknown> | undefined);
    if (text) return text;
  }

  for (const nodeId of Object.keys(chain)) {
    const nodeType = nodeTypeById.get(nodeId);
    if (!nodeType || (!VOICE_REPLY_NODE_TYPES.has(nodeType) && !WHATSAPP_REPLY_NODE_TYPES.has(nodeType))) {
      continue;
    }
    const text = readReplyText(chain[nodeId]?.output as Record<string, unknown> | undefined);
    if (text) return text;
  }

  for (const node of ordered) {
    if (AGENT_NODE_TYPES.has(node.type) || VOICE_REPLY_NODE_TYPES.has(node.type) || WHATSAPP_REPLY_NODE_TYPES.has(node.type)) {
      continue;
    }
    const text = readReplyText(chain[node.id]?.output as Record<string, unknown> | undefined);
    if (text) return text;
  }

  return null;
}

export function chainHasSuccessfulAgent(
  chain: Record<string, NodeExecutionOutput>,
  canvasNodes: Array<{ id: string; type: string }>
): boolean {
  const agentIds = new Set(
    canvasNodes.filter((node) => AGENT_NODE_TYPES.has(node.type)).map((node) => node.id)
  );
  return Object.entries(chain).some(
    ([nodeId, result]) => agentIds.has(nodeId) && result.status === 'success'
  );
}

export function extractAgentReplyFromStore(
  store: CanvasStoreApi,
  options?: { triggerNodeId?: string }
): string | null {
  const { canvas, nodeExecutionCache } = store.getState();
  const chain = Object.fromEntries(
    Object.entries(nodeExecutionCache).map(([nodeId, result]) => [nodeId, result])
  ) as Record<string, NodeExecutionOutput>;
  return extractAgentReplyFromChain(chain, canvas.nodes, {
    triggerNodeId: options?.triggerNodeId,
    canvas,
  });
}

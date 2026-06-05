import type { WorkflowScript } from '@flowforge/contracts';
import {
  resolveVoiceChannelReply,
  resolveWhatsAppChannelReply,
  type ManifestLookup,
} from '@flowforge/ingress';
import { createBuiltinRegistry } from '@flowforge/plugins';

function createManifestLookup(): ManifestLookup {
  const registry = createBuiltinRegistry();
  return {
    getChannelDelivery(nodeType: string) {
      return registry.get(nodeType)?.manifest.agentCapabilities?.channelDelivery;
    },
  };
}

function findChannelReplyNodeId(
  script: WorkflowScript,
  entrypointNodeId: string | undefined,
  nodeTypes: string[]
): string | undefined {
  const orderedIds = entrypointNodeId
    ? walkFromEntrypoint(script, entrypointNodeId)
    : script.nodes.map((node) => node.id);

  for (const nodeId of orderedIds) {
    const node = script.nodes.find((entry) => entry.id === nodeId);
    if (node && nodeTypes.includes(node.type)) {
      return node.id;
    }
  }

  return script.nodes.find((node) => nodeTypes.includes(node.type))?.id;
}

export function extractAgentReplyFromRunSteps(
  script: WorkflowScript,
  chain: Record<string, { status: string; output?: Record<string, unknown> }>,
  entrypointNodeId?: string
): string | null {
  const manifestLookup = createManifestLookup();
  const voiceReply = resolveVoiceChannelReply(chain, script, {
    respondNodeId: findChannelReplyNodeId(script, entrypointNodeId, [
      'action.voice.respond',
      'action.voice.speak',
    ]),
    manifestLookup,
  });
  if (voiceReply?.speakText) return voiceReply.speakText;

  const whatsappReply = resolveWhatsAppChannelReply(chain, script, {
    respondNodeId: findChannelReplyNodeId(script, entrypointNodeId, ['action.whatsapp.reply']),
    manifestLookup,
  });
  return whatsappReply?.messageText ?? null;
}

function walkFromEntrypoint(script: WorkflowScript, entrypointNodeId: string): string[] {
  const order: string[] = [];
  const visited = new Set<string>();
  const queue = [entrypointNodeId];

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    order.push(id);

    for (const edge of script.edges) {
      if ((edge.edgeKind ?? 'execution') !== 'execution') continue;
      if (edge.sourceNode !== id) continue;
      const handle = edge.sourceHandle ?? 'onSuccess';
      if (handle !== 'onSuccess' && handle !== 'default') continue;
      if (!visited.has(edge.targetNode)) queue.push(edge.targetNode);
    }
  }

  return order;
}

import type { NodeExecutionOutput } from '@flowforge/contracts';

export type NodeExecutionCache = Record<string, NodeExecutionOutput>;

/** Successful node outputs for upstream input panels and expression previews. */
export function extractSuccessfulOutputs(
  cache: NodeExecutionCache
): Record<string, Record<string, unknown>> {
  const outputs: Record<string, Record<string, unknown>> = {};
  for (const [nodeId, result] of Object.entries(cache)) {
    if (result.status === 'success' && result.output) {
      outputs[nodeId] = result.output as Record<string, unknown>;
    }
  }
  return outputs;
}

export function removeNodeFromExecutionCache(
  cache: NodeExecutionCache,
  nodeId: string
): NodeExecutionCache {
  const next = { ...cache };
  delete next[nodeId];
  return next;
}

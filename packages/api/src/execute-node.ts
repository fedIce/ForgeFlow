import { randomUUID } from 'node:crypto';
import { canvasToPersistedPair, type CanvasDocument } from '@flowforge/canvas-core';
import {
  buildEffectiveMockPayload,
  buildGraphIndex,
  executeNodeChain,
  type ExecuteNodeChainResponse,
  TokenHydrationResolver,
  buildExecutionContextForNode,
  extractUpstreamOutputs,
  prepareNodeExecutionFields,
} from '@flowforge/engine';
import { CompositeNodeExecutor, type CredentialStore } from '@flowforge/plugin-sdk';
import { createBuiltinRegistry } from '@flowforge/plugins';

export interface ExecuteNodeRequest {
  canvas: CanvasDocument;
  nodeId: string;
  mockPayload?: Record<string, unknown>;
  upstreamOutputs?: Record<string, Record<string, unknown>>;
  tenantId: string;
  credentialStore?: CredentialStore;
  singleNodeOnly?: boolean;
  triggerNodeId?: string;
}

export type ExecuteNodeResponse = ExecuteNodeChainResponse;

export async function executeSingleNode(request: ExecuteNodeRequest): Promise<ExecuteNodeResponse> {
  const registry = createBuiltinRegistry(request.credentialStore);
  const executor = new CompositeNodeExecutor({
    registry,
    credentialStore: request.credentialStore,
  });

  if (request.singleNodeOnly) {
    return executeSingleNodeOnly(request, executor);
  }

  return executeNodeChain({
    ...request,
    executor,
  });
}

async function executeSingleNodeOnly(
  request: ExecuteNodeRequest,
  executor: CompositeNodeExecutor
): Promise<ExecuteNodeResponse> {
  const { script } = canvasToPersistedPair(request.canvas);
  const node = script.nodes.find((n) => n.id === request.nodeId);
  if (!node) {
    throw new Error(`Node not found: ${request.nodeId}`);
  }

  const resolver = new TokenHydrationResolver({ missingKeyMode: 'null' });
  const graph = buildGraphIndex(script);
  const triggerNodeId = request.triggerNodeId ?? script.entrypoints[0]!;
  const triggerPayload = buildEffectiveMockPayload(
    script,
    request.mockPayload,
    request.upstreamOutputs,
    triggerNodeId
  );

  const nodeOutputs: Record<string, { output?: Record<string, unknown>; status: string }> = {};
  for (const [upstreamId, output] of Object.entries(request.upstreamOutputs ?? {})) {
    nodeOutputs[upstreamId] = { output, status: 'success' };
  }

  const context = buildExecutionContextForNode(
    node.id,
    triggerNodeId,
    triggerPayload,
    nodeOutputs,
    graph
  );

  const { config, inputContext } = prepareNodeExecutionFields(
    node,
    context,
    triggerPayload,
    resolver
  );

  const result = await executor.execute({
    runId: randomUUID(),
    nodeId: node.id,
    nodeType: node.type,
    tenantId: request.tenantId,
    attempt: 1,
    config,
    inputContext,
    upstreamOutputs: extractUpstreamOutputs(context),
    workflowScript: script,
  });

  return { ...result, chain: { [node.id]: result } };
}

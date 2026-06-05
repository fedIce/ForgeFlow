import { randomUUID } from 'node:crypto';
import { canvasToPersistedPair, type CanvasDocument } from '@flowforge/canvas-core';
import type { NodeExecutionOutput, NodeExecutor } from '@flowforge/contracts';
import {
  TokenHydrationResolver,
  buildExecutionContextForNode,
  extractUpstreamOutputs,
  getExecutionOrderToTarget,
  prepareNodeExecutionFields,
} from './token-resolver.js';
import { buildGraphIndex } from './scheduler.js';
export interface ExecuteNodeChainRequest {
  canvas: CanvasDocument;
  nodeId: string;
  mockPayload?: Record<string, unknown>;
  upstreamOutputs?: Record<string, Record<string, unknown>>;
  tenantId: string;
  executor: NodeExecutor;
  triggerNodeId?: string;
}

export interface ExecuteNodeChainResponse extends NodeExecutionOutput {
  chain: Record<string, NodeExecutionOutput>;
}

type NodeOutputMap = Record<
  string,
  { output?: Record<string, unknown>; error?: Record<string, unknown>; status: string }
>;

const VOICE_TRIGGER_MOCK_DEFAULTS: Record<string, unknown> = {
  from: '+15017122661',
  to: '+15558675310',
  body_text: 'Table for two at seven pm',
  provider_event_id: 'CA-studio-mock-1',
  body: {
    from: '+15017122661',
    to: '+15558675310',
    body: 'Table for two at seven pm',
    channel: 'voice',
    provider: 'twilio',
    provider_event_id: 'CA-studio-mock-1',
  },
};

const SMS_TRIGGER_MOCK_DEFAULTS: Record<string, unknown> = {
  from: '+15017122661',
  to: '+15558675310',
  body_text: 'Table for two at seven',
  provider_event_id: 'SM-studio-mock-1',
  body: {
    from: '+15017122661',
    to: '+15558675310',
    body: 'Table for two at seven',
    channel: 'sms',
    provider: 'twilio',
    provider_event_id: 'SM-studio-mock-1',
  },
};

const CHAT_TRIGGER_MOCK_DEFAULTS: Record<string, unknown> = {
  from: 'user',
  body_text: 'Hello, I need help with a reservation',
  provider_event_id: 'chat-session-1',
  body: {
    from: 'user',
    body: 'Hello, I need help with a reservation',
    channel: 'chat',
    provider: 'chat',
    provider_event_id: 'chat-session-1',
  },
};

function defaultMockPayloadForTrigger(triggerType?: string): Record<string, unknown> {
  if (triggerType === 'trigger.voice.twilio') return { ...VOICE_TRIGGER_MOCK_DEFAULTS };
  if (triggerType === 'trigger.sms.twilio') return { ...SMS_TRIGGER_MOCK_DEFAULTS };
  if (triggerType === 'trigger.chat') return { ...CHAT_TRIGGER_MOCK_DEFAULTS };
  return {};
}

/** Studio mock payload often lacks voice fields; merge trigger defaults and cached upstream output. */
export function buildEffectiveMockPayload(
  script: import('@flowforge/contracts').WorkflowScript,
  mockPayload?: Record<string, unknown>,
  upstreamOutputs?: Record<string, Record<string, unknown>>,
  triggerNodeId?: string
): Record<string, unknown> {
  const resolvedTriggerNodeId = triggerNodeId ?? script.entrypoints[0];
  const triggerNode = resolvedTriggerNodeId
    ? script.nodes.find((n) => n.id === resolvedTriggerNodeId)
    : undefined;
  const defaults = defaultMockPayloadForTrigger(triggerNode?.type);
  const cachedTrigger = resolvedTriggerNodeId ? upstreamOutputs?.[resolvedTriggerNodeId] : undefined;

  return {
    ...defaults,
    ...(mockPayload ?? {}),
    ...(cachedTrigger ?? {}),
  };
}

export async function executeNodeChain(
  request: ExecuteNodeChainRequest
): Promise<ExecuteNodeChainResponse> {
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

  const nodeOutputs: NodeOutputMap = {};
  for (const [upstreamId, output] of Object.entries(request.upstreamOutputs ?? {})) {
    nodeOutputs[upstreamId] = { output, status: 'success' };
  }

  const executionOrder = getExecutionOrderToTarget(graph, request.nodeId);
  const chain: Record<string, NodeExecutionOutput> = {};
  let lastResult: NodeExecutionOutput = {
    status: 'error',
    error: { code: 'UNKNOWN', message: 'No execution' },
  };

  for (const currentId of executionOrder) {
    const currentNode = graph.nodes.get(currentId);
    if (!currentNode) continue;

    const cachedUpstream = nodeOutputs[currentId];
    if (
      currentId !== request.nodeId &&
      cachedUpstream?.status === 'success' &&
      cachedUpstream.output &&
      request.upstreamOutputs?.[currentId]
    ) {
      chain[currentId] = { status: 'success', output: cachedUpstream.output };
      continue;
    }

    const context = buildExecutionContextForNode(
      currentId,
      triggerNodeId,
      triggerPayload,
      nodeOutputs,
      graph
    );

    const { config, inputContext } = prepareNodeExecutionFields(
      currentNode,
      context,
      triggerPayload,
      resolver
    );

    lastResult = await request.executor.execute({
      runId: randomUUID(),
      nodeId: currentNode.id,
      nodeType: currentNode.type,
      tenantId: request.tenantId,
      attempt: 1,
      config,
      inputContext,
      upstreamOutputs: extractUpstreamOutputs(context),
      workflowScript: script,
    });

    chain[currentId] = lastResult;

    if (lastResult.status === 'success' && lastResult.output) {
      nodeOutputs[currentNode.id] = { output: lastResult.output, status: 'success' };
    } else if (currentId !== request.nodeId) {
      throw new Error(
        `Upstream node ${currentId} failed: ${lastResult.error?.message ?? 'unknown error'}`
      );
    }
  }

  return { ...lastResult, chain };
}

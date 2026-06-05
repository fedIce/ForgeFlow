import { mergeCanvasWithWorkflowScript } from '@flowforge/canvas-core';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { WorkflowScript } from '@flowforge/contracts';
import { runWorkflow } from '../api';
import type { CanvasStoreApi } from '../store/canvasStore';
import { getFlowExecutionOrderFromEntrypoint } from './nodeGraph';
import linearWorkflow from '../../../contracts/fixtures/linear-workflow.json';
import { runWorkflowWithCache, type RunWorkflowOptions } from './runWorkflow';

function mergeExecutionCanvas(store: CanvasStoreApi) {
  const { canvas } = store.getState();
  return canvas.workflowId === (linearWorkflow as WorkflowScript).id
    ? mergeCanvasWithWorkflowScript(canvas, linearWorkflow as WorkflowScript)
    : canvas;
}

function cacheChain(store: CanvasStoreApi, chain: Record<string, NodeExecutionOutput>) {
  for (const [nodeId, nodeResult] of Object.entries(chain)) {
    store.getState().cacheNodeExecution(nodeId, nodeResult);
    store.getState().setNodeExecutionStatus(
      nodeId,
      nodeResult.status === 'success' ? 'success' : 'error'
    );
  }
}

/** Run the full workflow from a real trigger payload (webhook/widget), not a single-node manual test. */
export async function runTriggeredFlowInStudio(
  store: CanvasStoreApi,
  triggerNodeId: string,
  payload: Record<string, unknown>,
  options: { published: boolean; signal?: AbortSignal; isolated?: boolean }
): Promise<{
  status: 'completed' | 'failed';
  completedNodes: string[];
  chain: Record<string, NodeExecutionOutput>;
}> {
  const executionCanvas = mergeExecutionCanvas(store);
  const order = getFlowExecutionOrderFromEntrypoint(executionCanvas, triggerNodeId);

  if (options.published) {
    const result = await runWorkflow(executionCanvas.workflowId, payload, triggerNodeId, {
      signal: options.signal,
    });
    const chain = (result.chain ?? {}) as Record<string, NodeExecutionOutput>;
    cacheChain(store, chain);

    const completedNodes =
      result.completedNodes ?? order.filter((id) => chain[id]?.status === 'success');

    return {
      status: result.status === 'completed' ? 'completed' : 'failed',
      completedNodes,
      chain,
    };
  }

  const runOptions: RunWorkflowOptions = {
    triggerNodeId,
    mockPayload: payload,
    signal: options.signal,
    isolated: options.isolated ?? true,
  };
  const result = await runWorkflowWithCache(store, runOptions);
  return {
    status: result.status === 'completed' ? 'completed' : 'failed',
    completedNodes: result.completedNodes,
    chain: result.chain,
  };
}

import { mergeCanvasWithWorkflowScript } from '@flowforge/canvas-core';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { WorkflowScript } from '@flowforge/contracts';
import { executeNode, publishWorkflow, runWorkflow, saveDraft } from '../api';
import type { CanvasStoreApi } from '../store/canvasStore';
import type { NodeExecutionStatus } from '../store/canvasStore';
import { getFlowExecutionOrder, getFlowExecutionOrderFromEntrypoint } from './nodeGraph';
import linearWorkflow from '../../../contracts/fixtures/linear-workflow.json';

export interface RunWorkflowResult {
  status: 'completed' | 'failed' | 'cancelled';
  completedNodes: string[];
  chain: Record<string, NodeExecutionOutput>;
}

export interface RunWorkflowOptions {
  triggerNodeId?: string;
  mockPayload?: Record<string, unknown>;
  signal?: AbortSignal;
  isolated?: boolean;
}

const STEP_DELAY_MS = 180;

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function mergeExecutionCanvas(store: CanvasStoreApi) {
  const { canvas } = store.getState();
  return canvas.workflowId === (linearWorkflow as WorkflowScript).id
    ? mergeCanvasWithWorkflowScript(canvas, linearWorkflow as WorkflowScript)
    : canvas;
}

function resolveExecutionOrder(
  executionCanvas: ReturnType<typeof mergeExecutionCanvas>,
  triggerNodeId?: string
): string[] {
  if (triggerNodeId) {
    return getFlowExecutionOrderFromEntrypoint(executionCanvas, triggerNodeId);
  }
  return getFlowExecutionOrder(executionCanvas);
}

function statusFromResult(result: NodeExecutionOutput): NodeExecutionStatus {
  return result.status === 'success' ? 'success' : 'error';
}

function applyChainToStore(
  store: CanvasStoreApi,
  chain: Record<string, NodeExecutionOutput>,
  order: string[],
  upToNodeId?: string,
  runId?: string
) {
  const limit = upToNodeId ? order.indexOf(upToNodeId) : order.length - 1;

  for (const [nodeId, result] of Object.entries(chain)) {
    const idx = order.indexOf(nodeId);
    if (idx === -1 || idx > limit) continue;
    if (runId) {
      store.getState().applyFlowRunStep(runId, nodeId, result);
    } else {
      store.getState().cacheNodeExecution(nodeId, result);
      store.getState().setNodeExecutionStatus(nodeId, statusFromResult(result));
    }
  }
}

function resetCancelledNodes(store: CanvasStoreApi, order: string[]) {
  for (const id of order) {
    const status = store.getState().nodeExecutionStatus[id];
    if (status === 'running' || status === 'pending') {
      store.getState().setNodeExecutionStatus(id, 'idle');
    }
  }
}

async function executeFlowSequentially(
  store: CanvasStoreApi,
  options: RunWorkflowOptions = {}
): Promise<RunWorkflowResult> {
  const { workflowMockPayload, setStatus } = store.getState();
  const executionCanvas = mergeExecutionCanvas(store);
  const order = resolveExecutionOrder(executionCanvas, options.triggerNodeId);
  const payload = options.mockPayload ?? workflowMockPayload;

  if (order.length === 0) {
    throw new Error('No nodes to execute');
  }

  await saveDraft(executionCanvas.workflowId, executionCanvas);

  const isolated = options.isolated ?? false;
  let runId: string | undefined;
  let signal: AbortSignal;

  if (isolated) {
    const run = store.getState().beginFlowRun({
      nodeIds: order,
      triggerNodeId: options.triggerNodeId,
      exclusive: false,
    });
    runId = run.runId;
    signal = options.signal ?? run.signal;
  } else {
    const controller = store.getState().beginFlowExecution(order);
    signal = options.signal ?? controller.signal;
  }

  const chain: Record<string, NodeExecutionOutput> = {};
  const completedNodes: string[] = [];
  const upstreamOutputs: Record<string, Record<string, unknown>> = {};
  let failed = false;
  let cancelled = false;

  try {
    for (let i = 0; i < order.length; i++) {
      if (signal.aborted) {
        cancelled = true;
        break;
      }

      const nodeId = order[i]!;
      store.getState().setNodeExecutionStatus(nodeId, 'running');
      const prefix = options.triggerNodeId ? `${options.triggerNodeId}: ` : '';
      setStatus(`${prefix}Executing ${nodeId}… (${i + 1}/${order.length})`);

      const response = await executeNode(
        executionCanvas.workflowId,
        nodeId,
        {
          canvas: executionCanvas,
          mockPayload: payload,
          triggerNodeId: options.triggerNodeId,
          upstreamOutputs,
        },
        { signal }
      );

      const stepChain = response.chain ?? { [nodeId]: response };
      for (const [id, result] of Object.entries(stepChain)) {
        chain[id] = result;
        applyChainToStore(store, { [id]: result }, order, nodeId, runId);
        if (result.status === 'success' && !completedNodes.includes(id)) {
          completedNodes.push(id);
        }
        if (result.status === 'success' && result.output) {
          upstreamOutputs[id] = result.output;
        }
      }

      const nodeResult = chain[nodeId] ?? response;
      if (nodeResult.status !== 'success') {
        failed = true;
        setStatus(`Node ${nodeId} failed: ${nodeResult.error?.message ?? 'unknown error'}`);
        break;
      }

      if (i < order.length - 1) {
        await sleep(STEP_DELAY_MS, signal);
      }
    }
  } catch (err) {
    if (isAbortError(err) || signal.aborted) {
      cancelled = true;
    } else {
      throw err;
    }
  } finally {
    if (cancelled) {
      resetCancelledNodes(store, order);
      setStatus('Flow execution cancelled');
    }
    if (runId) {
      store.getState().endFlowRun(runId);
    } else {
      store.getState().endFlowExecution();
    }
  }

  if (cancelled) {
    return { status: 'cancelled', completedNodes, chain };
  }

  const status = failed ? 'failed' : 'completed';
  if (!failed) {
    setStatus(`Flow completed: ${completedNodes.join(' → ')}`);
  }

  return { status, completedNodes, chain };
}

async function executeFlowViaEngine(
  store: CanvasStoreApi,
  options: RunWorkflowOptions = {}
): Promise<RunWorkflowResult> {
  const { workflowMockPayload, setStatus } = store.getState();
  const executionCanvas = mergeExecutionCanvas(store);
  const order = resolveExecutionOrder(executionCanvas, options.triggerNodeId);
  const payload = options.mockPayload ?? workflowMockPayload;

  await publishWorkflow(executionCanvas.workflowId, executionCanvas);
  const controller = store.getState().beginFlowExecution(order);
  const signal = options.signal ?? controller.signal;

  let cancelled = false;
  let chain: Record<string, NodeExecutionOutput> = {};
  let completedNodes: string[] = [];
  let status: 'completed' | 'failed' = 'completed';

  try {
    const result = await runWorkflow(
      executionCanvas.workflowId,
      payload,
      options.triggerNodeId,
      { signal }
    );
    chain = result.chain ?? {};
    completedNodes = result.completedNodes ?? order.filter((id) => chain[id]?.status === 'success');
    status = result.status === 'completed' ? 'completed' : 'failed';

    for (let i = 0; i < order.length; i++) {
      if (signal.aborted) {
        cancelled = true;
        break;
      }

      const nodeId = order[i]!;
      store.getState().setNodeExecutionStatus(nodeId, 'running');
      setStatus(`Running ${nodeId}… (${i + 1}/${order.length})`);
      await sleep(STEP_DELAY_MS, signal);

      const nodeResult = chain[nodeId];
      if (nodeResult) {
        store.getState().cacheNodeExecution(nodeId, nodeResult);
        store.getState().setNodeExecutionStatus(nodeId, statusFromResult(nodeResult));
      } else {
        store.getState().setNodeExecutionStatus(nodeId, 'idle');
      }
    }
  } catch (err) {
    if (isAbortError(err) || signal.aborted) {
      cancelled = true;
    } else {
      throw err;
    }
  } finally {
    if (cancelled) {
      resetCancelledNodes(store, order);
      setStatus('Flow execution cancelled');
    } else {
      setStatus(`Run ${status}${completedNodes.length ? `: ${completedNodes.join(' → ')}` : ''}`);
    }
    store.getState().endFlowExecution();
  }

  if (cancelled) {
    return { status: 'cancelled', completedNodes, chain };
  }

  return { status, completedNodes, chain };
}

export async function runWorkflowWithCache(
  store: CanvasStoreApi,
  options: RunWorkflowOptions = {}
): Promise<RunWorkflowResult> {
  try {
    return await executeFlowSequentially(store, options);
  } catch (sequentialErr) {
    if (isAbortError(sequentialErr)) {
      return { status: 'cancelled', completedNodes: [], chain: {} };
    }
    if (options.isolated || options.triggerNodeId) {
      throw sequentialErr;
    }
    try {
      return await executeFlowViaEngine(store, options);
    } catch (engineErr) {
      store.getState().endFlowExecution();
      if (isAbortError(engineErr)) {
        store.getState().setStatus('Flow execution cancelled');
        return { status: 'cancelled', completedNodes: [], chain: {} };
      }
      const message =
        engineErr instanceof Error
          ? engineErr.message
          : sequentialErr instanceof Error
            ? sequentialErr.message
            : String(sequentialErr);
      store.getState().setStatus(message);
      throw engineErr instanceof Error ? engineErr : new Error(message);
    }
  }
}

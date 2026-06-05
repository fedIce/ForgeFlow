import { mergeCanvasWithWorkflowScript } from '@flowforge/canvas-core';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { WorkflowScript } from '@flowforge/contracts';
import { executeNode } from '../api';
import { getUpstreamNodes } from './nodeGraph';
import { extractSuccessfulOutputs } from './nodeExecutionCache';
import { buildTriggerPreviewOutput, buildProviderTriggerPreviewOutput } from './triggerPreview';
import { executeTriggerLocally } from './localNodeExecute';
import type { CanvasStoreApi } from '../store/canvasStore';
import linearWorkflow from '../../../contracts/fixtures/linear-workflow.json';

export async function executeNodeFromCanvas(store: CanvasStoreApi, nodeId: string): Promise<void> {
  const state = store.getState();
  const { canvas, workflowMockPayload, nodeExecutionCache, cacheNodeExecution, setStatus } = state;
  const node = canvas.nodes.find((n) => n.id === nodeId);
  if (!node) return;

  const isTrigger = node.type.startsWith('trigger.');
  const mockPayload = workflowMockPayload;

  const upstreamOutputs = extractSuccessfulOutputs(nodeExecutionCache);
  for (const { node: upstreamNode } of getUpstreamNodes(canvas, nodeId)) {
    if (upstreamNode.type.startsWith('trigger.') && !upstreamOutputs[upstreamNode.id]) {
      upstreamOutputs[upstreamNode.id] =
        upstreamNode.type === 'trigger.webhook'
          ? buildTriggerPreviewOutput(mockPayload)
          : buildProviderTriggerPreviewOutput(upstreamNode.type, mockPayload);
    }
  }

  const executionCanvas =
    canvas.workflowId === (linearWorkflow as WorkflowScript).id
      ? mergeCanvasWithWorkflowScript(canvas, linearWorkflow as WorkflowScript)
      : canvas;

  try {
    let result: NodeExecutionOutput;
    let chain: Record<string, NodeExecutionOutput> | undefined;

    try {
      const response = await executeNode(canvas.workflowId, nodeId, {
        canvas: executionCanvas,
        mockPayload,
        upstreamOutputs,
        singleNodeOnly: isTrigger,
      });
      chain = response.chain;
      result = response;
    } catch (apiErr) {
      if (isTrigger) {
        result = executeTriggerLocally(canvas, nodeId, mockPayload);
        chain = { [nodeId]: result };
        setStatus('Ran locally (API unavailable — start `npm run dev:api` for server execution)');
      } else {
        throw apiErr;
      }
    }

    if (chain) {
      for (const [executedNodeId, nodeResult] of Object.entries(chain)) {
        cacheNodeExecution(executedNodeId, nodeResult);
      }
    } else {
      cacheNodeExecution(nodeId, result);
    }

    if (result.status === 'success') {
      setStatus(`Node ${nodeId} executed: ${result.status}`);
    }
  } catch (err) {
    cacheNodeExecution(nodeId, {
      status: 'error',
      error: {
        code: 'EXECUTE_FAILED',
        message: err instanceof Error ? err.message : String(err),
        retryable: false,
      },
    });
    setStatus(err instanceof Error ? err.message : String(err));
  }
}

export { buildTriggerPreviewOutput };

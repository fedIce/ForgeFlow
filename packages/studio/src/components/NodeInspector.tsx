import { useEffect, useMemo, useState } from 'react';
import type { CanvasStoreApi } from '../store/canvasStore';
import { InputDataPanel } from './InputDataPanel';
import { OutputDataPanel } from './OutputDataPanel';
import { NodeParametersPanel } from './NodeParametersPanel';
import { executeNode, startTriggerListen, stopTriggerListenApi } from '../api';
import { getUpstreamNodes, getAllowedUpstreamNodeIds, validateBindingsScope } from '../lib/nodeGraph';
import { mergeCanvasWithWorkflowScript } from '@flowforge/canvas-core';
import { extractSuccessfulOutputs } from '../lib/nodeExecutionCache';
import { buildTriggerPreviewOutput, buildProviderTriggerPreviewOutput } from '../lib/triggerPreview';
import { runTriggeredFlowInStudio } from '../lib/runTriggeredFlow';
import { executeTriggerLocally } from '../lib/localNodeExecute';
import linearWorkflow from '../../../contracts/fixtures/linear-workflow.json';
import type { WorkflowScript } from '@flowforge/contracts';
import type { NodeExecutionOutput } from '@flowforge/contracts';

interface NodeInspectorProps {
  store: CanvasStoreApi;
  workflowPublished?: boolean;
}

const CATEGORY_COLORS: Record<string, string> = {
  trigger: '#e86a17',
  action: '#1f6feb',
  ai_agent: '#8957e5',
  utility: '#d29922',
  data_store: '#db6d28',
};

export function NodeInspector({ store, workflowPublished = false }: NodeInspectorProps) {
  const canvas = store((s) => s.canvas);
  const openedNodeId = store((s) => s.openedNodeId);
  const manifests = store((s) => s.manifests);
  const closeNode = store((s) => s.closeNode);
  const updateSelectedNode = store((s) => s.updateSelectedNode);
  const removeSelectedNode = store((s) => s.removeSelectedNode);
  const setStatus = store((s) => s.setStatus);
  const nodeExecutionCache = store((s) => s.nodeExecutionCache);
  const flowExecuting = store((s) => s.flowExecuting);
  const cacheNodeExecution = store((s) => s.cacheNodeExecution);
  const mockPayload = store((s) => s.workflowMockPayload);
  const setWorkflowMockPayload = store((s) => s.setWorkflowMockPayload);
  const beginTriggerListen = store((s) => s.beginTriggerListen);
  const stopTriggerListen = store((s) => s.stopTriggerListen);
  const isTriggerListening = store((s) => s.isTriggerListening);

  const [executing, setExecuting] = useState(false);

  const node = canvas.nodes.find((n) => n.id === openedNodeId);
  const listening = node ? isTriggerListening(node.id) : false;
  const executionResult = node ? nodeExecutionCache[node.id] ?? null : null;
  const upstreamOutputCache = useMemo(() => {
    const outputs = extractSuccessfulOutputs(nodeExecutionCache);
    if (!node) return outputs;

    for (const { node: upstreamNode } of getUpstreamNodes(canvas, node.id)) {
      if (upstreamNode.type.startsWith('trigger.') && !outputs[upstreamNode.id]) {
        outputs[upstreamNode.id] =
          upstreamNode.type === 'trigger.webhook'
            ? buildTriggerPreviewOutput(mockPayload)
            : buildProviderTriggerPreviewOutput(upstreamNode.type, mockPayload);
      }
    }
    return outputs;
  }, [nodeExecutionCache, mockPayload, canvas, node]);

  useEffect(() => {
    if (!node) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeNode();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [node?.id, closeNode]);

  useEffect(() => {
    if (!listening) {
      setExecuting(false);
    }
  }, [listening]);

  if (!node) return null;

  const manifest = manifests.get(node.type);
  const upstream = getUpstreamNodes(canvas, node.id);
  const isTrigger = node.type.startsWith('trigger.');
  const accent = CATEGORY_COLORS[manifest?.category ?? ''] ?? '#484f58';
  const close = () => closeNode();

  const bindingCheck = validateBindingsScope(node.inputBindings, getAllowedUpstreamNodeIds(canvas, node.id));
  const missingInputBindings =
    !isTrigger &&
    manifest?.inputs?.properties &&
    Object.keys(manifest.inputs.properties).length > 0 &&
    (!node.inputBindings || Object.keys(node.inputBindings).length === 0);

  const runNode = async () => {
    if (missingInputBindings) {
      setStatus('This node is missing input bindings. Reload the page or restart the API to restore the workflow fixture.');
      return;
    }
    if (!bindingCheck.valid) {
      setStatus(
        `Bindings reference nodes not directly connected: ${bindingCheck.invalidRefs.join(', ')}`
      );
      return;
    }

    setExecuting(true);
    try {
      let result: NodeExecutionOutput;
      let chain: Record<string, NodeExecutionOutput> | undefined;
      const executionCanvas =
        canvas.workflowId === (linearWorkflow as WorkflowScript).id
          ? mergeCanvasWithWorkflowScript(canvas, linearWorkflow as WorkflowScript)
          : canvas;

      try {
        const response = await executeNode(canvas.workflowId, node.id, {
          canvas: executionCanvas,
          mockPayload,
          upstreamOutputs: upstreamOutputCache,
          singleNodeOnly: isTrigger,
        });
        chain = response.chain;
        result = response;
      } catch (apiErr) {
        if (isTrigger) {
          result = executeTriggerLocally(canvas, node.id, mockPayload);
          chain = { [node.id]: result };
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
        cacheNodeExecution(node.id, result);
      }
      if (result.status === 'success' && result.output) {
        setStatus(`Node ${node.id} executed: ${result.status}`);
      }
    } catch (err) {
      const errorResult: NodeExecutionOutput = {
        status: 'error',
        error: {
          code: 'EXECUTE_FAILED',
          message: err instanceof Error ? err.message : String(err),
          retryable: false,
        },
      };
      cacheNodeExecution(node.id, errorResult);
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setExecuting(false);
    }
  };

  const stopListening = async () => {
    if (!node) return;
    try {
      await stopTriggerListenApi(canvas.workflowId, node.id);
      stopTriggerListen(node.id);
      setExecuting(false);
      setStatus('Stopped listening for trigger events');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const listenForTriggerEvents = async () => {
    if (!isTrigger) {
      void runNode();
      return;
    }

    if (listening) {
      await stopListening();
      return;
    }

    try {
      await startTriggerListen(canvas.workflowId, node.id, workflowPublished);
      beginTriggerListen(node.id, workflowPublished);
      setExecuting(true);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const sendChatMessage = async (payload: Record<string, unknown>) => {
    if (!isTrigger || node.type !== 'trigger.chat') return;
    const flowResult = await runTriggeredFlowInStudio(store, node.id, payload, {
      published: workflowPublished,
    });
    setStatus(
      flowResult.status === 'completed'
        ? `Chat message ran full flow (${flowResult.completedNodes.join(' → ')})`
        : 'Chat message failed partway through the flow'
    );
  };

  return (
    <div className="node-config-overlay" role="presentation">
      <button type="button" className="node-config-backdrop" aria-label="Close node editor" onClick={close} />
      <div
        className="node-config-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="node-config-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="node-config-header" style={{ borderTopColor: accent }}>
          <div className="node-config-header-text">
            <h2 id="node-config-title">{manifest?.name ?? node.type}</h2>
            <p className="node-config-subtitle">{node.id}</p>
          </div>
          <div className="node-config-header-actions">
            <button
              type="button"
              className="btn-execute"
              disabled={executing && !listening}
              onClick={runNode}
            >
              {executing && !listening ? 'Executing…' : isTrigger ? 'Test this trigger' : 'Execute node'}
            </button>
            <button type="button" className="node-config-close" aria-label="Close" onClick={close}>
              ×
            </button>
          </div>
        </header>

        <div className="node-config-columns">
          <InputDataPanel
            upstream={upstream}
            manifests={manifests}
            upstreamOutputCache={upstreamOutputCache}
            isTrigger={isTrigger}
            triggerType={node.type}
            mockPayload={mockPayload}
            onMockPayloadChange={setWorkflowMockPayload}
            onTestTrigger={isTrigger ? listenForTriggerEvents : runNode}
            executing={executing}
            listening={listening}
          />

          <NodeParametersPanel
            node={node}
            canvas={canvas}
            manifest={manifest}
            workflowId={canvas.workflowId}
            upstream={upstream}
            manifests={manifests}
            upstreamOutputCache={upstreamOutputCache}
            nodeExecutionCache={nodeExecutionCache}
            mockPayload={mockPayload}
            listening={listening}
            flowExecuting={flowExecuting}
            onUpdate={(updates) => updateSelectedNode(updates)}
            onMockPayloadChange={setWorkflowMockPayload}
            onChatSend={node.type === 'trigger.chat' ? sendChatMessage : undefined}
          />

          <OutputDataPanel
            manifest={manifest}
            nodeId={node.id}
            executionResult={executionResult}
            executing={executing}
            onExecute={runNode}
            isTrigger={isTrigger}
          />
        </div>

        <footer className="node-config-footer">
          <span className="node-config-id">{node.type}</span>
          <button type="button" className="btn-danger node-config-delete" onClick={removeSelectedNode}>
            Delete Node
          </button>
        </footer>
      </div>
    </div>
  );
}

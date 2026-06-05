import {
  applyWorkflowPatch,
  autoLayout,
  fromWorkflowScript,
} from '@flowforge/canvas-core';
import type { WorkflowScript } from '@flowforge/contracts';
import type { CanvasStoreApi } from '../store/canvasStore';

export type ApplyCompileMode = 'replace' | 'patch';

export function applyCompiledWorkflow(
  store: CanvasStoreApi,
  script: WorkflowScript,
  mode: ApplyCompileMode
): void {
  const current = store.getState().canvas;
  const workflowId = current.workflowId;
  const name = script.name || current.name;

  if (mode === 'patch') {
    const patchDoc = fromWorkflowScript({ ...script, id: workflowId });
    const patchNodes = patchDoc.nodes.filter((n) => !n.type.startsWith('trigger.'));
    const patchNodeIds = new Set(patchNodes.map((n) => n.id));
    const patchEdges = patchDoc.edges.filter(
      (e) => patchNodeIds.has(e.sourceNode) || patchNodeIds.has(e.targetNode)
    );

    const tailNode =
      [...current.nodes].reverse().find((n) => !n.type.startsWith('trigger.')) ??
      current.nodes.find((n) => n.type.startsWith('trigger.'));
    const patchHead = patchNodes[0];
    const bridgeEdges =
      tailNode && patchHead && !current.edges.some((e) => e.targetNode === patchHead.id)
        ? [
            {
              id: `edge_bridge_${current.edges.length + patchEdges.length + 1}`,
              sourceNode: tailNode.id,
              sourceHandle: 'onSuccess' as const,
              targetNode: patchHead.id,
              targetHandle: 'default' as const,
            },
          ]
        : [];

    const updated = applyWorkflowPatch(current, {
      nodes: [...current.nodes, ...patchNodes],
      edges: [...current.edges, ...patchEdges, ...bridgeEdges],
    });
    store.getState().setCanvas({ ...updated, workflowId, name });
  } else {
    let canvas = fromWorkflowScript({ ...script, id: workflowId });
    canvas = autoLayout({ ...canvas, workflowId, name });
    store.getState().setCanvas(canvas);
  }

  store.getState().setStatus('Workflow updated — review on canvas, then Save');
}

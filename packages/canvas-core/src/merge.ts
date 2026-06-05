import type { WorkflowScript, WorkflowNode } from '@flowforge/contracts';
import type { CanvasDocument, CanvasNode } from './types.js';

function hasEntries(record?: Record<string, unknown>): boolean {
  return !!record && Object.keys(record).length > 0;
}

/** Merge persisted workflow node logic (bindings, config) onto canvas nodes when missing client-side. */
export function mergeCanvasWithWorkflowScript(
  canvas: CanvasDocument,
  script: WorkflowScript
): CanvasDocument {
  const scriptNodes = new Map(script.nodes.map((node) => [node.id, node]));

  return {
    ...canvas,
    nodes: canvas.nodes.map((node) => mergeCanvasNode(node, scriptNodes.get(node.id))),
  };
}

function mergeCanvasNode(node: CanvasNode, scriptNode?: WorkflowNode): CanvasNode {
  if (!scriptNode) return node;

  return {
    ...node,
    config: hasEntries(node.config)
      ? { ...scriptNode.config, ...node.config }
      : scriptNode.config ?? node.config,
    inputBindings: hasEntries(node.inputBindings)
      ? node.inputBindings
      : scriptNode.inputBindings ?? node.inputBindings,
    retryPolicy: node.retryPolicy ?? scriptNode.retryPolicy,
  };
}

/** Fill missing node bindings/config from a defaults script (e.g. fixture). */
export function mergeWorkflowScriptDefaults(
  script: WorkflowScript,
  defaults: WorkflowScript
): WorkflowScript {
  const defaultNodes = new Map(defaults.nodes.map((node) => [node.id, node]));

  return {
    ...script,
    nodes: script.nodes.map((node) => {
      const fallback = defaultNodes.get(node.id);
      if (!fallback) return node;

      return {
        ...node,
        config: hasEntries(node.config) ? node.config : fallback.config ?? node.config,
        inputBindings: hasEntries(node.inputBindings)
          ? node.inputBindings
          : fallback.inputBindings ?? node.inputBindings,
        retryPolicy: node.retryPolicy ?? fallback.retryPolicy,
      };
    }),
  };
}

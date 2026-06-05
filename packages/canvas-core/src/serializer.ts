import type { WorkflowScript } from '@flowforge/contracts';
import type { CanvasDocument, SerializeOptions } from './types.js';
import { CANVAS_SCHEMA_VERSION, inferCategoryFromType } from './types.js';

export function toWorkflowScript(doc: CanvasDocument, options: SerializeOptions = {}): WorkflowScript {
  const entrypoints = doc.nodes
    .filter((n) => n.isEntrypoint || inferCategoryFromType(n.type) === 'trigger')
    .map((n) => n.id);

  const uniqueEntrypoints = [...new Set(entrypoints.length > 0 ? entrypoints : doc.nodes.slice(0, 1).map((n) => n.id))];

  return {
    schemaVersion: '1.0.0',
    id: doc.workflowId,
    name: doc.name,
    description: doc.description,
    entrypoints: uniqueEntrypoints,
    nodes: doc.nodes.map((node) => ({
      id: node.id,
      type: node.type,
      ...(node.config && Object.keys(node.config).length > 0 ? { config: node.config } : {}),
      ...(node.inputBindings && Object.keys(node.inputBindings).length > 0
        ? { inputBindings: node.inputBindings }
        : {}),
      ...(node.retryPolicy ? { retryPolicy: node.retryPolicy } : {}),
    })),
    edges: doc.edges.map((edge) => ({
      id: edge.id,
      ...(edge.edgeKind ? { edgeKind: edge.edgeKind } : {}),
      ...(edge.attachmentType ? { attachmentType: edge.attachmentType } : {}),
      sourceNode: edge.sourceNode,
      sourceHandle: edge.sourceHandle ?? 'onSuccess',
      targetNode: edge.targetNode,
      ...(edge.targetHandle ? { targetHandle: edge.targetHandle } : {}),
    })),
    metadata: {
      ...(options.tenantId ? { tenantId: options.tenantId } : {}),
      ...(options.tags ? { tags: options.tags } : {}),
      updatedAt: new Date().toISOString(),
    },
  };
}

export function validateCanvasDocument(doc: CanvasDocument): void {
  if (doc.schemaVersion !== CANVAS_SCHEMA_VERSION) {
    throw new Error(`Unsupported canvas schema version: ${doc.schemaVersion}`);
  }

  const nodeIds = new Set(doc.nodes.map((n) => n.id));
  if (nodeIds.size !== doc.nodes.length) {
    throw new Error('Duplicate node IDs in canvas document');
  }

  for (const edge of doc.edges) {
    if (!nodeIds.has(edge.sourceNode)) {
      throw new Error(`Edge ${edge.id} references unknown source ${edge.sourceNode}`);
    }
    if (!nodeIds.has(edge.targetNode)) {
      throw new Error(`Edge ${edge.id} references unknown target ${edge.targetNode}`);
    }
  }
}

export function canvasToPersistedPair(doc: CanvasDocument, options?: SerializeOptions): {
  script: WorkflowScript;
  layout: import('./types.js').CanvasLayoutSnapshot;
} {
  validateCanvasDocument(doc);
  const script = toWorkflowScript(doc, options);
  const layout = {
    viewport: doc.viewport,
    nodePositions: Object.fromEntries(doc.nodes.map((n) => [n.id, n.position])),
  };
  return { script, layout };
}

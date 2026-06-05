import type { WorkflowScript } from '@flowforge/contracts';
import type { CanvasDocument, CanvasLayoutSnapshot } from './types.js';
import { CANVAS_SCHEMA_VERSION, mergeLayout } from './types.js';

const DEFAULT_POSITION = { x: 0, y: 0 };
const POSITION_GRID = 220;

export function fromWorkflowScript(
  script: WorkflowScript,
  layout?: CanvasLayoutSnapshot
): CanvasDocument {
  const entrypointSet = new Set(script.entrypoints);

  const doc: CanvasDocument = {
    schemaVersion: CANVAS_SCHEMA_VERSION,
    workflowId: script.id,
    name: script.name,
    description: script.description,
    viewport: layout?.viewport ?? { x: 0, y: 0, zoom: 1 },
    nodes: script.nodes.map((node, index) => ({
      id: node.id,
      type: node.type,
      position: layout?.nodePositions?.[node.id] ?? {
        x: (index % 4) * POSITION_GRID,
        y: Math.floor(index / 4) * POSITION_GRID,
      },
      config: node.config,
      inputBindings: node.inputBindings,
      retryPolicy: node.retryPolicy,
      isEntrypoint: entrypointSet.has(node.id),
    })),
    edges: script.edges.map((edge) => ({
      id: edge.id,
      edgeKind: edge.edgeKind,
      attachmentType: edge.attachmentType,
      sourceNode: edge.sourceNode,
      sourceHandle: edge.sourceHandle,
      targetNode: edge.targetNode,
      targetHandle: edge.targetHandle,
    })),
  };

  return layout ? mergeLayout(doc, layout) : doc;
}

export function createNodeFromPlugin(
  doc: CanvasDocument,
  pluginType: string,
  position: { x: number; y: number },
  defaults?: {
    config?: Record<string, unknown>;
    isEntrypoint?: boolean;
  }
): { doc: CanvasDocument; nodeId: string } {
  const nodeId = generateNodeId(doc, pluginType);
  const isTrigger = pluginType.startsWith('trigger.');

  const node = {
    id: nodeId,
    type: pluginType,
    position,
    config: defaults?.config ?? {},
    isEntrypoint: defaults?.isEntrypoint ?? isTrigger,
  };

  return {
    doc: {
      ...doc,
      nodes: [...doc.nodes, node],
    },
    nodeId,
  };
}

export function generateNodeId(doc: CanvasDocument, pluginType: string): string {
  const prefix = pluginType.startsWith('trigger.')
    ? 'node_trigger'
    : pluginType.startsWith('action.')
      ? 'node_action'
      : pluginType.startsWith('ai_agent.') || pluginType.startsWith('ai.')
        ? 'node_ai'
        : 'node';

  let max = 0;
  for (const node of doc.nodes) {
    const match = node.id.match(new RegExp(`^${prefix}_(\\d+)$`));
    if (match) {
      max = Math.max(max, parseInt(match[1]!, 10));
    }
  }

  return `${prefix}_${max + 1}`;
}

export function addEdge(
  doc: CanvasDocument,
  sourceNode: string,
  targetNode: string,
  sourceHandle: CanvasDocument['edges'][0]['sourceHandle'] = 'onSuccess'
): CanvasDocument {
  const edgeId = `edge_${doc.edges.length + 1}`;
  return {
    ...doc,
    edges: [
      ...doc.edges,
      { id: edgeId, sourceNode, sourceHandle, targetNode, targetHandle: 'default' },
    ],
  };
}

export function removeNode(doc: CanvasDocument, nodeId: string): CanvasDocument {
  return {
    ...doc,
    nodes: doc.nodes.filter((n) => n.id !== nodeId),
    edges: doc.edges.filter((e) => e.sourceNode !== nodeId && e.targetNode !== nodeId),
  };
}

export function updateNode(
  doc: CanvasDocument,
  nodeId: string,
  updates: Partial<CanvasDocument['nodes'][0]>
): CanvasDocument {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => (n.id === nodeId ? { ...n, ...updates, id: nodeId } : n)),
  };
}

export { DEFAULT_POSITION };

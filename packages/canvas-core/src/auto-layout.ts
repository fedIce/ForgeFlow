import dagre from '@dagrejs/dagre';
import type { CanvasDocument } from './types.js';

export interface AutoLayoutOptions {
  rankdir?: 'TB' | 'BT' | 'LR' | 'RL';
  nodesep?: number;
  ranksep?: number;
  nodeWidth?: number;
  nodeHeight?: number;
}

const DEFAULT_OPTIONS: Required<AutoLayoutOptions> = {
  rankdir: 'LR',
  nodesep: 60,
  ranksep: 100,
  nodeWidth: 200,
  nodeHeight: 80,
};

export function autoLayout(
  doc: CanvasDocument,
  options: AutoLayoutOptions = {}
): CanvasDocument {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: opts.rankdir,
    nodesep: opts.nodesep,
    ranksep: opts.ranksep,
  });

  for (const node of doc.nodes) {
    graph.setNode(node.id, { width: opts.nodeWidth, height: opts.nodeHeight });
  }

  for (const edge of doc.edges) {
    graph.setEdge(edge.sourceNode, edge.targetNode);
  }

  dagre.layout(graph);

  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      const layoutNode = graph.node(node.id);
      if (!layoutNode) return node;
      return {
        ...node,
        position: {
          x: layoutNode.x - opts.nodeWidth / 2,
          y: layoutNode.y - opts.nodeHeight / 2,
        },
      };
    }),
  };
}

export function applyWorkflowPatch(
  doc: CanvasDocument,
  patch: Partial<CanvasDocument>
): CanvasDocument {
  const merged: CanvasDocument = {
    ...doc,
    ...patch,
    nodes: patch.nodes ?? doc.nodes,
    edges: patch.edges ?? doc.edges,
  };
  return autoLayout(merged);
}

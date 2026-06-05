import type { CanvasDocument } from './types.js';
import { isExecutionEdge } from './agent-graph.js';

export function wouldCreateCycle(
  doc: CanvasDocument,
  sourceNode: string,
  targetNode: string
): boolean {
  if (sourceNode === targetNode) return true;

  const adjacency = buildAdjacency(doc, sourceNode, targetNode);

  return canReach(adjacency, targetNode, sourceNode);
}

function buildAdjacency(
  doc: CanvasDocument,
  newSource: string,
  newTarget: string
): Map<string, string[]> {
  const adj = new Map<string, string[]>();

  for (const node of doc.nodes) {
    adj.set(node.id, []);
  }

  for (const edge of doc.edges) {
    if (!isExecutionEdge(edge)) continue;
    adj.get(edge.sourceNode)?.push(edge.targetNode);
  }

  adj.get(newSource)?.push(newTarget);

  return adj;
}

function canReach(adjacency: Map<string, string[]>, from: string, to: string): boolean {
  const visited = new Set<string>();
  const stack = [from];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === to) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const neighbor of adjacency.get(current) ?? []) {
      stack.push(neighbor);
    }
  }

  return false;
}

export function hasCycle(doc: CanvasDocument): boolean {
  const adjacency = new Map<string, string[]>();
  for (const node of doc.nodes) {
    adjacency.set(node.id, []);
  }
  for (const edge of doc.edges) {
    if (!isExecutionEdge(edge)) continue;
    adjacency.get(edge.sourceNode)?.push(edge.targetNode);
  }

  const visited = new Set<string>();
  const stack = new Set<string>();

  function dfs(nodeId: string): boolean {
    if (stack.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;

    visited.add(nodeId);
    stack.add(nodeId);

    for (const neighbor of adjacency.get(nodeId) ?? []) {
      if (dfs(neighbor)) return true;
    }

    stack.delete(nodeId);
    return false;
  }

  for (const nodeId of adjacency.keys()) {
    if (dfs(nodeId)) return true;
  }

  return false;
}

export function validateConnection(
  doc: CanvasDocument,
  sourceNode: string,
  targetNode: string
): { valid: boolean; reason?: string } {
  if (!doc.nodes.find((n) => n.id === sourceNode)) {
    return { valid: false, reason: 'Source node not found' };
  }
  if (!doc.nodes.find((n) => n.id === targetNode)) {
    return { valid: false, reason: 'Target node not found' };
  }
  if (wouldCreateCycle(doc, sourceNode, targetNode)) {
    return { valid: false, reason: 'Connection would create a cycle' };
  }
  return { valid: true };
}

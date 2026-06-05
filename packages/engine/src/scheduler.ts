import type { SourceHandle, WorkflowEdge, WorkflowNode, WorkflowScript } from '@flowforge/contracts';

function isExecutionEdge(edge: WorkflowEdge): boolean {
  return (edge.edgeKind ?? 'execution') === 'execution';
}

export interface ScheduledNode {
  nodeId: string;
  priority: number;
}

export interface GraphIndex {
  nodes: Map<string, WorkflowNode>;
  edgesBySource: Map<string, WorkflowEdge[]>;
  edgesByTarget: Map<string, WorkflowEdge[]>;
  entrypoints: Set<string>;
}

export function buildGraphIndex(script: WorkflowScript): GraphIndex {
  const nodes = new Map<string, WorkflowNode>();
  for (const node of script.nodes) {
    nodes.set(node.id, node);
  }

  const edgesBySource = new Map<string, WorkflowEdge[]>();
  const edgesByTarget = new Map<string, WorkflowEdge[]>();

  for (const edge of script.edges) {
    if (!isExecutionEdge(edge)) continue;
    const sourceList = edgesBySource.get(edge.sourceNode) ?? [];
    sourceList.push(edge);
    edgesBySource.set(edge.sourceNode, sourceList);

    const targetList = edgesByTarget.get(edge.targetNode) ?? [];
    targetList.push(edge);
    edgesByTarget.set(edge.targetNode, targetList);
  }

  for (const [, edges] of edgesBySource) {
    edges.sort((a, b) => a.id.localeCompare(b.id));
  }

  return {
    nodes,
    edgesBySource,
    edgesByTarget,
    entrypoints: new Set(script.entrypoints),
  };
}

export function getDownstreamNodes(
  graph: GraphIndex,
  sourceNodeId: string,
  handle: SourceHandle
): string[] {
  const edges = graph.edgesBySource.get(sourceNodeId) ?? [];
  const matching = edges.filter((e) => edgeHandleMatches(e.sourceHandle, handle));

  return matching.map((e) => e.targetNode).sort();
}

function edgeHandleMatches(
  edgeHandle: SourceHandle | 'attachment' | undefined,
  requested: SourceHandle
): boolean {
  if (edgeHandle === 'attachment') return false;
  const normalized = edgeHandle ?? 'default';
  if (requested === 'onSuccess') {
    return normalized === 'onSuccess' || normalized === 'default';
  }
  if (requested === 'default') {
    return normalized === 'default' || normalized === 'onSuccess';
  }
  return normalized === requested;
}

export function getUpstreamDependencies(graph: GraphIndex, nodeId: string): string[] {
  const edges = graph.edgesByTarget.get(nodeId) ?? [];
  return [...new Set(edges.map((e) => e.sourceNode))].sort();
}

export function areDependenciesMet(
  graph: GraphIndex,
  nodeId: string,
  completedNodes: Set<string>,
  entrypointNodeId: string
): boolean {
  if (nodeId === entrypointNodeId) return true;

  const deps = getUpstreamDependencies(graph, nodeId);
  if (deps.length === 0) return true;

  return deps.every((dep) => {
    if (completedNodes.has(dep)) return true;

    // Shared downstream nodes (e.g. one agent fed by voice + chat triggers) must not
    // wait for alternate entrypoint triggers that did not fire on this run.
    if (dep !== entrypointNodeId && graph.entrypoints.has(dep)) {
      const node = graph.nodes.get(dep);
      if (node?.type.startsWith('trigger.')) return true;
    }

    return false;
  });
}

export function getReadyNodes(
  graph: GraphIndex,
  pendingNodes: Set<string>,
  completedNodes: Set<string>,
  entrypointNodeId: string
): ScheduledNode[] {
  const ready: ScheduledNode[] = [];

  for (const nodeId of pendingNodes) {
    if (areDependenciesMet(graph, nodeId, completedNodes, entrypointNodeId)) {
      ready.push({ nodeId, priority: lexPriority(nodeId) });
    }
  }

  ready.sort((a, b) => a.priority - b.priority || a.nodeId.localeCompare(b.nodeId));
  return ready;
}

function lexPriority(nodeId: string): number {
  return nodeId.charCodeAt(0) ?? 0;
}

export class DagScheduler {
  private readonly graph: GraphIndex;
  private readonly completed = new Set<string>();
  private readonly pending = new Set<string>();
  private readonly failed = new Set<string>();

  constructor(
    script: WorkflowScript,
    private readonly entrypointNodeId: string
  ) {
    this.graph = buildGraphIndex(script);

    if (!this.graph.nodes.has(entrypointNodeId)) {
      throw new Error(`Entrypoint node "${entrypointNodeId}" not found in workflow`);
    }

    this.pending.add(entrypointNodeId);
  }

  getGraph(): GraphIndex {
    return this.graph;
  }

  getCompletedNodes(): Set<string> {
    return new Set(this.completed);
  }

  getFailedNodes(): Set<string> {
    return new Set(this.failed);
  }

  markCompleted(nodeId: string, status: 'success' | 'error'): void {
    this.pending.delete(nodeId);
    this.completed.add(nodeId);
    if (status === 'error') {
      this.failed.add(nodeId);
    }
  }

  scheduleNext(handle: SourceHandle, fromNodeId: string): string[] {
    const downstream = getDownstreamNodes(this.graph, fromNodeId, handle);

    for (const nodeId of downstream) {
      this.pending.add(nodeId);
    }

    return downstream;
  }

  popReady(): string | null {
    const ready = getReadyNodes(
      this.graph,
      this.pending,
      this.completed,
      this.entrypointNodeId
    );

    if (ready.length === 0) return null;

    const next = ready[0]!.nodeId;
    this.pending.delete(next);
    return next;
  }

  hasWork(): boolean {
    if (this.pending.size > 0) {
      const ready = getReadyNodes(
        this.graph,
        this.pending,
        this.completed,
        this.entrypointNodeId
      );
      if (ready.length > 0) return true;
    }
    return false;
  }

  isComplete(): boolean {
    return this.pending.size === 0 && !this.hasWork();
  }

  getNode(nodeId: string): WorkflowNode | undefined {
    return this.graph.nodes.get(nodeId);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function computeBackoff(
  attempt: number,
  baseMs: number,
  multiplier: number
): number {
  return Math.floor(baseMs * Math.pow(multiplier, attempt - 1));
}

import type { RetryPolicy, SourceHandle, WorkflowScript, EdgeKind, AttachmentType } from '@flowforge/contracts';

export const CANVAS_SCHEMA_VERSION = '1.0.0' as const;

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  config?: Record<string, unknown>;
  inputBindings?: Record<string, unknown>;
  retryPolicy?: RetryPolicy;
  isEntrypoint?: boolean;
}

export interface CanvasEdge {
  id: string;
  edgeKind?: EdgeKind;
  attachmentType?: AttachmentType;
  sourceNode: string;
  sourceHandle?: SourceHandle | 'attachment';
  targetNode: string;
  targetHandle?: string;
}

export interface CanvasDocument {
  schemaVersion: typeof CANVAS_SCHEMA_VERSION;
  workflowId: string;
  name: string;
  description?: string;
  viewport?: CanvasViewport;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export interface CanvasLayoutSnapshot {
  viewport?: CanvasViewport;
  nodePositions: Record<string, { x: number; y: number }>;
}

export interface SerializeOptions {
  tenantId?: string;
  tags?: string[];
}

export interface NodeIdCounters {
  trigger: number;
  action: number;
  ai_agent: number;
  utility: number;
  data_store: number;
  other: number;
}

export type PluginCategoryHint = 'trigger' | 'action' | 'ai_agent' | 'utility' | 'data_store' | 'other';

export function inferCategoryFromType(nodeType: string): PluginCategoryHint {
  if (nodeType.startsWith('trigger.')) return 'trigger';
  if (nodeType.startsWith('action.')) return 'action';
  if (nodeType.startsWith('ai_agent.') || nodeType.startsWith('ai.')) return 'ai_agent';
  if (nodeType.startsWith('ai_model.')) return 'ai_agent';
  if (nodeType.startsWith('ai_memory.')) return 'utility';
  if (nodeType.startsWith('utility.')) return 'utility';
  if (nodeType.startsWith('data_store.')) return 'data_store';
  return 'other';
}

export function createEmptyCanvas(workflowId: string, name: string): CanvasDocument {
  return {
    schemaVersion: CANVAS_SCHEMA_VERSION,
    workflowId,
    name,
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [],
    edges: [],
  };
}

export function extractLayout(doc: CanvasDocument): CanvasLayoutSnapshot {
  const nodePositions: Record<string, { x: number; y: number }> = {};
  for (const node of doc.nodes) {
    nodePositions[node.id] = { ...node.position };
  }
  return { viewport: doc.viewport, nodePositions };
}

export function mergeLayout(doc: CanvasDocument, layout: CanvasLayoutSnapshot): CanvasDocument {
  return {
    ...doc,
    viewport: layout.viewport ?? doc.viewport,
    nodes: doc.nodes.map((node) => ({
      ...node,
      position: layout.nodePositions?.[node.id] ?? node.position,
    })),
  };
}

export function scriptToLayout(script: WorkflowScript): CanvasLayoutSnapshot | undefined {
  const ui = script.metadata?.ui as CanvasLayoutSnapshot | undefined;
  return ui;
}

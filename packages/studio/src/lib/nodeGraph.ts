import type { CanvasDocument, CanvasNode } from '@flowforge/canvas-core';

function isExecutionEdge(edge: { edgeKind?: string }): boolean {
  return (edge.edgeKind ?? 'execution') === 'execution';
}
import type { SourceHandle } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';

export interface ConnectedNode {
  node: CanvasNode;
  edgeId: string;
  sourceHandle?: SourceHandle | 'attachment';
}

export function getUpstreamNodes(canvas: CanvasDocument, nodeId: string): ConnectedNode[] {
  const result: ConnectedNode[] = [];
  for (const edge of canvas.edges) {
    if (!isExecutionEdge(edge)) continue;
    if (edge.targetNode !== nodeId) continue;
    const node = canvas.nodes.find((n) => n.id === edge.sourceNode);
    if (!node) continue;
    result.push({ node, edgeId: edge.id, sourceHandle: edge.sourceHandle });
  }
  return result;
}

/** Direct upstream node IDs connected via incoming edges. */
export function getAllowedUpstreamNodeIds(canvas: CanvasDocument, nodeId: string): Set<string> {
  return new Set(getUpstreamNodes(canvas, nodeId).map((u) => u.node.id));
}

/** BFS execution order from a single entrypoint along onSuccess edges. */
export function getFlowExecutionOrderFromEntrypoint(
  canvas: CanvasDocument,
  entrypointNodeId: string
): string[] {
  const order: string[] = [];
  const visited = new Set<string>();
  const queue = [entrypointNodeId];

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    order.push(id);

    for (const edge of canvas.edges) {
      if (!isExecutionEdge(edge)) continue;
      if (edge.sourceNode !== id) continue;
      const handle = edge.sourceHandle ?? 'onSuccess';
      if (handle !== 'onSuccess' && handle !== 'default') continue;
      if (!visited.has(edge.targetNode)) queue.push(edge.targetNode);
    }
  }

  return order;
}

/** BFS execution order from entrypoints along onSuccess edges. */
export function getFlowExecutionOrder(canvas: CanvasDocument): string[] {
  const entryIds = canvas.nodes
    .filter((n) => n.isEntrypoint || n.type.startsWith('trigger.'))
    .map((n) => n.id);

  const starters = entryIds.length > 0 ? entryIds : canvas.nodes.slice(0, 1).map((n) => n.id);
  const order: string[] = [];
  const visited = new Set<string>();
  const queue = [...starters];

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    order.push(id);

    for (const edge of canvas.edges) {
      if (!isExecutionEdge(edge)) continue;
      if (edge.sourceNode !== id) continue;
      const handle = edge.sourceHandle ?? 'onSuccess';
      if (handle !== 'onSuccess') continue;
      if (!visited.has(edge.targetNode)) queue.push(edge.targetNode);
    }
  }

  return order;
}

const TOKEN_NODE_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\.output(?:\.[^}]+)?\s*\}\}/g;

/** Extract node IDs referenced in binding/expression tokens. */
export function extractTokenNodeIds(expression: string): string[] {
  const ids = new Set<string>();
  for (const match of expression.matchAll(TOKEN_NODE_PATTERN)) {
    const id = match[1];
    if (id) ids.add(id);
  }
  return [...ids];
}

export function validateBindingsScope(
  bindings: Record<string, unknown> | undefined,
  allowedNodeIds: Set<string>
): { valid: boolean; invalidRefs: string[] } {
  const invalidRefs: string[] = [];
  if (!bindings) return { valid: true, invalidRefs };

  for (const value of Object.values(bindings)) {
    if (typeof value !== 'string') continue;
    for (const nodeId of extractTokenNodeIds(value)) {
      if (!allowedNodeIds.has(nodeId)) {
        invalidRefs.push(nodeId);
      }
    }
  }

  return { valid: invalidRefs.length === 0, invalidRefs: [...new Set(invalidRefs)] };
}

export function buildOutputToken(nodeId: string, field: string): string {
  return `{{${nodeId}.output.${field}}}`;
}

export const FLOWFORGE_TOKEN_MIME = 'application/flowforge-token';

export function readDroppedToken(dataTransfer: DataTransfer): string | null {
  return dataTransfer.getData(FLOWFORGE_TOKEN_MIME) || dataTransfer.getData('text/plain') || null;
}

export function sampleValueForType(type?: string): unknown {
  switch (type) {
    case 'string':
      return 'example';
    case 'number':
    case 'integer':
      return 0;
    case 'boolean':
      return true;
    case 'object':
      return {};
    case 'array':
      return [];
    default:
      return null;
  }
}

export function buildSampleOutput(manifest?: PluginManifest): Record<string, unknown> {
  const props = manifest?.outputs?.properties ?? {};
  const sample = Object.fromEntries(
    Object.entries(props as Record<string, { type?: string }>).map(([key, schema]) => [
      key,
      sampleValueForType(schema.type),
    ])
  );

  if (
    manifest?.id === 'trigger.voice.twilio' ||
    manifest?.id === 'trigger.sms.twilio' ||
    manifest?.id === 'trigger.whatsapp'
  ) {
    sample.from = '+15017122661';
    sample.to = '+15558675310';
    sample.body_text = 'Table for two at seven pm';
    sample.provider_event_id = 'CA-sample-1';
    sample.body = {
      from: '+15017122661',
      to: '+15558675310',
      body: 'Table for two at seven pm',
      provider_event_id: 'CA-sample-1',
      channel: manifest.id.includes('voice') ? 'voice' : 'sms',
      provider: 'twilio',
    };
  }

  return sample;
}

import type { CanvasDocument } from '@flowforge/canvas-core';
import type { NodeExecutionOutput } from '@flowforge/contracts';

export interface CallLogNote {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

const RUN_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isEphemeralRunSessionId(sessionId: string): boolean {
  return RUN_ID_PATTERN.test(sessionId.trim());
}

export function findAgentForToolNode(canvas: CanvasDocument, toolNodeId: string): string | undefined {
  for (const edge of canvas.edges) {
    const isAttachment =
      edge.edgeKind === 'attachment' ||
      edge.sourceHandle === 'attachment' ||
      edge.attachmentType !== undefined ||
      edge.targetHandle === 'tool';
    if (!isAttachment) continue;
    if (edge.sourceNode === toolNodeId && edge.targetHandle === 'tool') {
      return edge.targetNode;
    }
  }
  return undefined;
}

function isExecutionEdge(edge: CanvasDocument['edges'][number]): boolean {
  return (
    edge.edgeKind !== 'attachment' &&
    edge.sourceHandle !== 'attachment' &&
    edge.attachmentType === undefined &&
    edge.targetHandle !== 'tool' &&
    edge.targetHandle !== 'chatModel' &&
    edge.targetHandle !== 'memory'
  );
}

export function findUpstreamTriggerNodeId(canvas: CanvasDocument, startNodeId: string): string | undefined {
  const visited = new Set<string>();
  const queue = [startNodeId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of canvas.edges) {
      if (!isExecutionEdge(edge) || edge.targetNode !== current) continue;
      const sourceNode = canvas.nodes.find((node) => node.id === edge.sourceNode);
      if (sourceNode?.type.startsWith('trigger.')) return sourceNode.id;
      if (!visited.has(edge.sourceNode)) {
        visited.add(edge.sourceNode);
        queue.push(edge.sourceNode);
      }
    }
  }

  return undefined;
}

function resolveTokenTemplate(
  template: string,
  upstreamOutputs: Record<string, Record<string, unknown>>
): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (_match, rawPath: string) => {
    const path = rawPath.trim();
    const parts = path.split('.');
    if (parts.length < 3 || parts[1] !== 'output') return '';
    const nodeId = parts[0]!;
    let current: unknown = upstreamOutputs[nodeId];
    for (const segment of parts.slice(2)) {
      if (!current || typeof current !== 'object' || Array.isArray(current)) return '';
      current = (current as Record<string, unknown>)[segment];
    }
    return current === undefined || current === null ? '' : String(current);
  });
}

function readProviderEventId(record: Record<string, unknown> | undefined): string {
  if (!record) return '';
  for (const key of ['provider_event_id', 'callSid', 'CallSid']) {
    const value = String(record[key] ?? '').trim();
    if (value) return value;
  }
  const body = record.body;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return readProviderEventId(body as Record<string, unknown>);
  }
  return '';
}

function pickStableSessionId(...candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    const value = String(candidate ?? '').trim();
    if (!value || value.includes('{{')) continue;
    if (!isEphemeralRunSessionId(value)) return value;
  }
  return '';
}

export function resolveCallLogSessionId(
  canvas: CanvasDocument,
  callLogNodeId: string,
  upstreamOutputs: Record<string, Record<string, unknown>>,
  mockPayload?: Record<string, unknown>
): {
  agentNodeId?: string;
  triggerNodeId?: string;
  sessionId: string;
  connected: boolean;
  ephemeral: boolean;
} {
  const agentNodeId = findAgentForToolNode(canvas, callLogNodeId);
  if (!agentNodeId) {
    return { connected: false, sessionId: '', ephemeral: false };
  }

  const triggerNodeId = findUpstreamTriggerNodeId(canvas, agentNodeId);
  const agentNode = canvas.nodes.find((node) => node.id === agentNodeId);
  const sessionTemplate = String(agentNode?.config?.sessionId ?? '').trim();
  const fromTemplate = sessionTemplate ? resolveTokenTemplate(sessionTemplate, upstreamOutputs) : '';
  const fromTrigger = triggerNodeId ? readProviderEventId(upstreamOutputs[triggerNodeId]) : '';
  const fromAnyTrigger = Object.values(upstreamOutputs)
    .map((output) => readProviderEventId(output))
    .find(Boolean);
  const fromMock = readProviderEventId(mockPayload);

  const sessionId = pickStableSessionId(fromTemplate, fromTrigger, fromMock, fromAnyTrigger);
  const fallbackAgentSession = String(upstreamOutputs[agentNodeId]?.sessionId ?? '').trim();

  if (sessionId) {
    return {
      agentNodeId,
      triggerNodeId,
      sessionId,
      connected: true,
      ephemeral: false,
    };
  }

  if (fallbackAgentSession) {
    return {
      agentNodeId,
      triggerNodeId,
      sessionId: fallbackAgentSession,
      connected: true,
      ephemeral: isEphemeralRunSessionId(fallbackAgentSession),
    };
  }

  return {
    agentNodeId,
    triggerNodeId,
    sessionId: '',
    connected: true,
    ephemeral: false,
  };
}

function normalizeNote(raw: unknown): CallLogNote | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const text = String(record.text ?? record.value ?? '').trim();
  const id = String(record.id ?? record.field ?? '').trim();
  if (!text || !id) return null;
  const createdAt = String(record.createdAt ?? record.updatedAt ?? new Date().toISOString());
  const updatedAt = String(record.updatedAt ?? createdAt);
  return { id, text, createdAt, updatedAt };
}

export function extractCallLogNotesFromCache(
  nodeExecutionCache: Record<string, NodeExecutionOutput>,
  agentNodeId?: string,
  callLogNodeId?: string
): CallLogNote[] {
  const byId = new Map<string, CallLogNote>();
  const sources = agentNodeId
    ? [nodeExecutionCache[agentNodeId]].filter(Boolean)
    : Object.values(nodeExecutionCache);

  for (const result of sources) {
    if (!result || result.status !== 'success' || !result.output) continue;

    const toolCalls = result.output.toolCalls;
    if (!Array.isArray(toolCalls)) continue;

    for (const call of toolCalls) {
      const toolNodeId = String((call as { toolNodeId?: string }).toolNodeId ?? '');
      const name = String((call as { name?: string }).name ?? '');
      const isCallLogTool =
        (callLogNodeId && toolNodeId === callLogNodeId) ||
        name.includes('call_log') ||
        toolNodeId.includes('call_log');
      if (!isCallLogTool) continue;

      const output = (call as { output?: Record<string, unknown> }).output;
      if (!output) continue;

      const notes = output.notes ?? output.items;
      if (Array.isArray(notes)) {
        for (const note of notes) {
          const normalized = normalizeNote(note);
          if (normalized) byId.set(normalized.id, normalized);
        }
      }
    }
  }

  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function callLogSummary(notes: CallLogNote[]): string {
  if (notes.length === 0) return 'No notes recorded yet for this call.';
  return notes.map((note, index) => `${index + 1}. ${note.text}`).join('\n');
}

export function dedupeCallLogNotesByText(notes: CallLogNote[]): CallLogNote[] {
  const byText = new Map<string, CallLogNote>();
  for (const note of notes) {
    const key = note.text.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!key) continue;
    const existing = byText.get(key);
    if (!existing || note.updatedAt >= existing.updatedAt) {
      byText.set(key, note);
    }
  }
  return [...byText.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function callLogCacheSignature(
  nodeExecutionCache: Record<string, NodeExecutionOutput>,
  agentNodeId?: string
): string {
  const agentResult = agentNodeId ? nodeExecutionCache[agentNodeId] : undefined;
  if (!agentResult) return '';
  return JSON.stringify(agentResult.output?.toolCalls ?? []);
}

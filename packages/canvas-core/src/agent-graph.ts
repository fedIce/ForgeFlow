import type { AttachmentType, WorkflowScript } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import type { CanvasDocument, CanvasEdge } from './types.js';

export interface AgentAttachments {
  chatModelNodeId?: string;
  memoryNodeId?: string;
  toolNodeIds: string[];
}

export function isAttachmentEdge(edge: { edgeKind?: string; sourceHandle?: string; attachmentType?: string }): boolean {
  return (
    edge.edgeKind === 'attachment' ||
    edge.sourceHandle === 'attachment' ||
    Boolean(edge.attachmentType)
  );
}

export function isExecutionEdge(edge: {
  edgeKind?: string;
  sourceHandle?: string;
  attachmentType?: string;
}): boolean {
  if (isAttachmentEdge(edge)) return false;
  return (edge.edgeKind ?? 'execution') === 'execution';
}

export function getExecutionEdges<T extends { edgeKind?: string }>(edges: T[]): T[] {
  return edges.filter(isExecutionEdge);
}

export function getAttachmentEdges<T extends { edgeKind?: string }>(edges: T[]): T[] {
  return edges.filter(isAttachmentEdge);
}

function assignAttachmentPort(
  result: AgentAttachments,
  port: AttachmentType | undefined,
  attachedNodeId: string
): void {
  if (!port) return;
  if (port === 'chatModel') result.chatModelNodeId = attachedNodeId;
  else if (port === 'memory') result.memoryNodeId = attachedNodeId;
  else if (port === 'tool') result.toolNodeIds.push(attachedNodeId);
}

function inferPortFromNodeType(nodeType: string | undefined): AttachmentType | undefined {
  if (!nodeType) return undefined;
  const port = inferAttachmentPort(nodeType, undefined);
  return port ?? undefined;
}

function resolveAttachmentPort(
  edge: { targetHandle?: string; sourceHandle?: string; attachmentType?: string },
  direction: 'toAgent' | 'fromAgent',
  sourceNodeType?: string,
  attachedNodeType?: string
): AttachmentType | undefined {
  const raw =
    direction === 'toAgent'
      ? edge.targetHandle ?? edge.attachmentType
      : edge.attachmentType ??
        (edge.sourceHandle !== 'attachment' ? edge.sourceHandle : undefined);
  if (raw === 'chatModel' || raw === 'memory' || raw === 'tool') return raw;
  return direction === 'toAgent'
    ? inferPortFromNodeType(sourceNodeType)
    : inferPortFromNodeType(attachedNodeType);
}

export function resolveAgentAttachments(
  script: WorkflowScript,
  agentNodeId: string
): AgentAttachments {
  const result: AgentAttachments = { toolNodeIds: [] };
  const nodeTypeById = new Map(script.nodes.map((node) => [node.id, node.type]));

  for (const edge of script.edges) {
    if (!isAttachmentEdge(edge)) continue;

    if (edge.targetNode === agentNodeId) {
      assignAttachmentPort(
        result,
        resolveAttachmentPort(edge, 'toAgent', nodeTypeById.get(edge.sourceNode)),
        edge.sourceNode
      );
      continue;
    }

    if (edge.sourceNode === agentNodeId) {
      assignAttachmentPort(
        result,
        resolveAttachmentPort(edge, 'fromAgent', undefined, nodeTypeById.get(edge.targetNode)),
        edge.targetNode
      );
    }
  }

  result.toolNodeIds.sort();
  return result;
}

function looksLikeAttachmentEdge(edge: CanvasEdge): boolean {
  const sourceHandle = String(edge.sourceHandle ?? '');
  const targetHandle = String(edge.targetHandle ?? '');
  return (
    edge.edgeKind === 'attachment' ||
    edge.sourceHandle === 'attachment' ||
    edge.attachmentType !== undefined ||
    targetHandle === 'chatModel' ||
    targetHandle === 'memory' ||
    targetHandle === 'tool' ||
    sourceHandle === 'chatModel' ||
    sourceHandle === 'memory' ||
    sourceHandle === 'tool'
  );
}

export function normalizeCanvasAttachmentEdges(
  doc: CanvasDocument,
  manifests: Map<string, PluginManifest>
): CanvasDocument {
  const nodeById = new Map(doc.nodes.map((node) => [node.id, node]));
  let changed = false;

  const edges = doc.edges.map((edge) => {
    const source = nodeById.get(edge.sourceNode);
    const target = nodeById.get(edge.targetNode);
    if (!source || !target) return edge;

    const sourceManifest = manifests.get(source.type);
    const targetManifest = manifests.get(target.type);
    const sourcePort = inferAttachmentPort(source.type, sourceManifest);
    const targetPort = inferAttachmentPort(target.type, targetManifest);
    const targetIsAgent = isAgentOrchestrator(target.type, targetManifest);
    const sourceIsAgent = isAgentOrchestrator(source.type, sourceManifest);
    const attachmentLike = looksLikeAttachmentEdge(edge);

    if (
      sourcePort &&
      targetIsAgent &&
      (attachmentLike || edge.targetHandle === 'default' || !edge.targetHandle)
    ) {
      const normalized = {
        ...edge,
        edgeKind: 'attachment' as const,
        attachmentType: sourcePort,
        sourceNode: source.id,
        targetNode: target.id,
        sourceHandle: 'attachment' as const,
        targetHandle: sourcePort,
      };
      if (
        edge.edgeKind !== normalized.edgeKind ||
        edge.attachmentType !== normalized.attachmentType ||
        edge.sourceNode !== normalized.sourceNode ||
        edge.targetNode !== normalized.targetNode ||
        edge.sourceHandle !== normalized.sourceHandle ||
        edge.targetHandle !== normalized.targetHandle
      ) {
        changed = true;
        return normalized;
      }
      return edge;
    }

    if (targetPort && sourceIsAgent && attachmentLike) {
      const normalized = {
        ...edge,
        edgeKind: 'attachment' as const,
        attachmentType: targetPort,
        sourceNode: target.id,
        targetNode: source.id,
        sourceHandle: 'attachment' as const,
        targetHandle: targetPort,
      };
      if (
        edge.edgeKind !== normalized.edgeKind ||
        edge.attachmentType !== normalized.attachmentType ||
        edge.sourceNode !== normalized.sourceNode ||
        edge.targetNode !== normalized.targetNode ||
        edge.sourceHandle !== normalized.sourceHandle ||
        edge.targetHandle !== normalized.targetHandle
      ) {
        changed = true;
        return normalized;
      }
    }

    return edge;
  });

  return changed ? { ...doc, edges } : doc;
}

export function inferAttachmentPort(
  nodeType: string,
  manifest?: Pick<PluginManifest, 'agentCapabilities' | 'category'>
): AttachmentType | null {
  const cap = manifest?.agentCapabilities;
  if (cap?.attachmentPort) return cap.attachmentPort;
  if (cap?.role === 'chatModel' || nodeType.startsWith('ai_model.')) return 'chatModel';
  if (cap?.role === 'memory' || nodeType.startsWith('ai_memory.')) return 'memory';
  if (cap?.toolCapable || cap?.role === 'tool' || nodeType.startsWith('action.')) return 'tool';
  return null;
}

export function isAgentOrchestrator(
  nodeType: string,
  manifest?: Pick<PluginManifest, 'agentCapabilities' | 'category'>
): boolean {
  if (manifest?.agentCapabilities?.role === 'orchestrator') return true;
  return nodeType.startsWith('ai_agent.');
}

export interface AgentGraphValidationIssue {
  code: string;
  message: string;
  nodeId?: string;
}

export function validateAgentGraph(
  doc: CanvasDocument,
  manifests: Map<string, PluginManifest>
): AgentGraphValidationIssue[] {
  const issues: AgentGraphValidationIssue[] = [];
  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));

  for (const node of doc.nodes) {
    const manifest = manifests.get(node.type);
    if (!isAgentOrchestrator(node.type, manifest)) continue;

    const attachments = resolveAgentAttachments(
      {
        schemaVersion: '1.0.0',
        id: doc.workflowId,
        name: doc.name,
        entrypoints: [],
        nodes: doc.nodes.map((n) => ({ id: n.id, type: n.type, config: n.config })),
        edges: doc.edges.map((e) => ({
          id: e.id,
          edgeKind: e.edgeKind,
          attachmentType: e.attachmentType,
          sourceNode: e.sourceNode,
          sourceHandle: e.sourceHandle,
          targetNode: e.targetNode,
          targetHandle: e.targetHandle,
        })),
      },
      node.id
    );

    if (!attachments.chatModelNodeId) {
      issues.push({
        code: 'AGENT_MISSING_CHAT_MODEL',
        message: `Agent "${node.id}" requires a Chat Model attachment`,
        nodeId: node.id,
      });
    }

    const memoryEdges = getAttachmentEdges(doc.edges).filter(
      (e) => e.targetNode === node.id && e.targetHandle === 'memory'
    );
    if (memoryEdges.length > 1) {
      issues.push({
        code: 'AGENT_MULTIPLE_MEMORY',
        message: `Agent "${node.id}" may have at most one Memory attachment`,
        nodeId: node.id,
      });
    }
  }

  for (const edge of getAttachmentEdges(doc.edges)) {
    const source = nodeById.get(edge.sourceNode);
    const target = nodeById.get(edge.targetNode);
    if (!source || !target) continue;

    const sourceManifest = manifests.get(source.type);
    const targetManifest = manifests.get(target.type);
    const agentNode = isAgentOrchestrator(target.type, targetManifest)
      ? target
      : isAgentOrchestrator(source.type, sourceManifest)
        ? source
        : null;

    if (!agentNode) {
      issues.push({
        code: 'ATTACHMENT_INVALID_TARGET',
        message: `Attachment edge ${edge.id} must connect an agent to a component`,
        nodeId: target.id,
      });
      continue;
    }

    const attachedNode = agentNode.id === target.id ? source : target;
    const attachedManifest = manifests.get(attachedNode.type);
    const port =
      agentNode.id === target.id
        ? resolveAttachmentPort(edge, 'toAgent', source.type)
        : resolveAttachmentPort(edge, 'fromAgent', undefined, attachedNode.type);

    if (!port || !['chatModel', 'memory', 'tool'].includes(port)) {
      issues.push({
        code: 'ATTACHMENT_INVALID_PORT',
        message: `Attachment edge ${edge.id} requires targetHandle chatModel, memory, or tool`,
        nodeId: agentNode.id,
      });
      continue;
    }

    const expectedPort = inferAttachmentPort(attachedNode.type, attachedManifest);
    if (expectedPort && expectedPort !== port) {
      issues.push({
        code: 'ATTACHMENT_PORT_MISMATCH',
        message: `Node "${attachedNode.id}" (${attachedNode.type}) cannot attach to ${port} port`,
        nodeId: attachedNode.id,
      });
    }

    if (port === 'chatModel') {
      const existing = getAttachmentEdges(doc.edges).filter((candidate) => {
        if (candidate.id === edge.id) return false;
        const candidatePort =
          candidate.targetNode === agentNode.id
            ? resolveAttachmentPort(candidate, 'toAgent', nodeById.get(candidate.sourceNode)?.type)
            : candidate.sourceNode === agentNode.id
              ? resolveAttachmentPort(
                  candidate,
                  'fromAgent',
                  undefined,
                  nodeById.get(candidate.targetNode)?.type
                )
              : undefined;
        return candidatePort === 'chatModel';
      });
      if (existing.length > 0) {
        issues.push({
          code: 'AGENT_MULTIPLE_CHAT_MODELS',
          message: `Agent "${agentNode.id}" may have only one Chat Model`,
          nodeId: agentNode.id,
        });
      }
    }
  }

  for (const node of doc.nodes) {
    const manifest = manifests.get(node.type);
    const agentConfig = (node.config?.agentTool ?? node.config) as Record<string, unknown> | undefined;
    const fieldPolicies = (agentConfig?.fieldPolicies ?? node.config?.fieldPolicies) as
      | Record<string, string>
      | undefined;
    const configSchema = manifest?.configSchema as
      | { properties?: Record<string, Record<string, unknown>>; required?: string[] }
      | undefined;
    if (!configSchema?.properties || !fieldPolicies) continue;

    for (const [field, policy] of Object.entries(fieldPolicies)) {
      if (policy !== 'required-user') continue;
      const value = node.config?.[field];
      if (value === undefined || value === null || value === '') {
        issues.push({
          code: 'TOOL_REQUIRED_USER_FIELD',
          message: `Tool node "${node.id}" requires user value for "${field}"`,
          nodeId: node.id,
        });
      }
    }
  }

  return issues;
}

export function validateAttachmentConnection(
  doc: CanvasDocument,
  connection: Pick<CanvasEdge, 'sourceNode' | 'targetNode' | 'targetHandle' | 'edgeKind'>,
  manifests: Map<string, PluginManifest>
): string | null {
  if ((connection.edgeKind ?? 'execution') !== 'attachment') return null;

  const source = doc.nodes.find((n) => n.id === connection.sourceNode);
  const target = doc.nodes.find((n) => n.id === connection.targetNode);
  if (!source || !target) return 'Unknown node';

  const targetManifest = manifests.get(target.type);
  if (!isAgentOrchestrator(target.type, targetManifest)) {
    return 'Attachments must connect to an agent node';
  }

  const port = connection.targetHandle as AttachmentType | undefined;
  if (!port) return 'Select an agent port (Chat Model, Memory, or Tool)';

  const sourceManifest = manifests.get(source.type);
  const expected = inferAttachmentPort(source.type, sourceManifest);
  if (!expected) return `${source.type} cannot be attached as an agent component`;
  if (expected !== port) return `${source.type} must attach to the ${expected} port`;

  return null;
}

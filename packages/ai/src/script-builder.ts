import type { WorkflowEdge, WorkflowNode, WorkflowScript } from '@flowforge/contracts';
import { WORKFLOW_SCHEMA_VERSION } from '@flowforge/contracts';

export interface BuildLinearWorkflowOptions {
  workflowId: string;
  name: string;
  description?: string;
  tenantId?: string;
  triggerType: string;
  actionTypes: string[];
}

function nodeId(prefix: string, index: number): string {
  return `${prefix}_${index}`;
}

function defaultConfig(nodeType: string): Record<string, unknown> | undefined {
  if (nodeType === 'trigger.webhook') {
    return { path: '/bookings', method: 'POST' };
  }
  if (nodeType === 'trigger.sms.twilio') {
    return { phoneNumber: '+15551234567', credentialRef: 'default' };
  }
  if (nodeType === 'trigger.voice.twilio') {
    return {
      phoneNumber: '+15551234567',
      credentialRef: 'default',
      greetingText: 'Welcome. How can we help you today?',
    };
  }
  if (nodeType === 'trigger.whatsapp') {
    return { phoneNumberId: '1234567890', credentialRef: 'default', verifyToken: 'default' };
  }
  if (nodeType === 'trigger.email.inbound') {
    return { inboundAddress: 'bookings@example.com', credentialRef: 'default' };
  }
  if (nodeType === 'trigger.chat') {
    return { welcomeMessage: 'Hello! How can I help you today?', defaultUserId: 'user' };
  }
  if (nodeType === 'action.transform') {
    return { uppercaseAliases: { customer_name: 'formatted_name' } };
  }
  if (nodeType === 'action.gmail.send') {
    return { credentialRef: 'default' };
  }
  if (nodeType === 'action.google.sheets') {
    return {
      credentialRef: 'default',
      operation: 'append',
      spreadsheetId: '',
      range: 'Sheet1!A:Z',
    };
  }
  return undefined;
}

function defaultBindings(
  nodeType: string,
  upstreamId: string,
  upstreamType: string
): Record<string, unknown> | undefined {
  if (nodeType === 'action.transform') {
    return undefined;
  }
  if (nodeType === 'action.notify') {
    if (upstreamType === 'action.transform') {
      return { message: `New booking for {{${upstreamId}.output.formatted_name}}` };
    }
    return { message: `Notification from workflow` };
  }
  if (nodeType === 'action.validate') {
    return { amount: `{{${upstreamId}.output.amount}}` };
  }
  if (nodeType === 'action.log') {
    return { data: `{{${upstreamId}.output}}` };
  }
  if (nodeType === 'action.aggregate') {
    return {
      notify_result: `{{${upstreamId}.output}}`,
      log_result: `{{${upstreamId}.output}}`,
    };
  }
  if (nodeType === 'action.gmail.send') {
    return {
      to: `{{${upstreamId}.output.email}}`,
      subject: 'Booking confirmation',
      body: `Hello {{${upstreamId}.output.customer_name}}`,
    };
  }
  if (nodeType === 'action.google.sheets') {
    return {
      values: {
        customer_name: `{{${upstreamId}.output.customer_name}}`,
        party_size: `{{${upstreamId}.output.party_size}}`,
      },
    };
  }
  return undefined;
}

export function buildLinearWorkflow(options: BuildLinearWorkflowOptions): WorkflowScript {
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];
  const chain = [options.triggerType, ...options.actionTypes];

  let prevId: string | null = null;
  let prevType: string | null = null;

  chain.forEach((type, index) => {
    const prefix = type.startsWith('trigger.') ? 'node_trigger' : 'node_action';
    const id = nodeId(prefix, index + 1);
    const config = defaultConfig(type);
    const inputBindings =
      prevId && prevType ? defaultBindings(type, prevId, prevType) : undefined;

    nodes.push({
      id,
      type,
      ...(config ? { config } : {}),
      ...(inputBindings ? { inputBindings } : {}),
    });

    if (prevId) {
      edges.push({
        id: `edge_${edges.length + 1}`,
        sourceNode: prevId,
        sourceHandle: 'onSuccess',
        targetNode: id,
      });
    }

    prevId = id;
    prevType = type;
  });

  const entrypoints = nodes.filter((n) => n.type.startsWith('trigger.')).map((n) => n.id);

  return {
    schemaVersion: WORKFLOW_SCHEMA_VERSION,
    id: options.workflowId,
    name: options.name,
    description: options.description,
    entrypoints,
    nodes,
    edges,
    ...(options.tenantId
      ? { metadata: { tenantId: options.tenantId, tags: ['ai-generated'] } }
      : { metadata: { tags: ['ai-generated'] } }),
  };
}

export function mergeScriptPatch(
  current: WorkflowScript,
  patchNodes: WorkflowNode[],
  patchEdges: WorkflowEdge[]
): WorkflowScript {
  const existingIds = new Set(current.nodes.map((n) => n.id));
  let counter = current.nodes.length + 1;

  const idMap = new Map<string, string>();
  const newNodes: WorkflowNode[] = patchNodes.map((node) => {
    if (!existingIds.has(node.id)) {
      return node;
    }
    const newId = `${node.type.replace('.', '_')}_${counter++}`;
    idMap.set(node.id, newId);
    return { ...node, id: newId };
  });

  const remap = (id: string) => idMap.get(id) ?? id;

  const newEdges: WorkflowEdge[] = patchEdges.map((edge, i) => ({
    ...edge,
    id: `edge_patch_${current.edges.length + i + 1}`,
    sourceNode: remap(edge.sourceNode),
    targetNode: remap(edge.targetNode),
  }));

  const tailNode = [...current.nodes].reverse().find((n) => !n.type.startsWith('trigger.'));
  const patchHead = newNodes.find((n) => !n.type.startsWith('trigger.'));
  const bridgeEdges: WorkflowEdge[] = [];
  if (tailNode && patchHead && !newEdges.some((e) => e.targetNode === patchHead.id)) {
    bridgeEdges.push({
      id: `edge_bridge_${current.edges.length + newEdges.length + 1}`,
      sourceNode: tailNode.id,
      sourceHandle: 'onSuccess',
      targetNode: patchHead.id,
    });
  }

  return {
    ...current,
    nodes: [...current.nodes, ...newNodes],
    edges: [...current.edges, ...newEdges, ...bridgeEdges],
  };
}

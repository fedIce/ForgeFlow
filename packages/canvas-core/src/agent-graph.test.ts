import { describe, expect, it } from 'vitest';
import { createEmptyCanvas } from './types.js';
import { validateAgentGraph, resolveAgentAttachments, normalizeCanvasAttachmentEdges } from './agent-graph.js';
import type { PluginManifest } from '@flowforge/plugin-sdk';

const manifests = new Map<string, PluginManifest>([
  [
    'ai_agent.tools',
    {
      id: 'ai_agent.tools',
      name: 'Tools Agent',
      version: '1.0.0',
      category: 'ai_agent',
      compatibleWorkflowSchema: ['1.0.0'],
      entry: './handler.js',
      ai_hints: { natural_language_keywords: ['agent'], purpose_description: 'agent' },
      inputs: { properties: {} },
      outputs: { properties: {} },
      agentCapabilities: { role: 'orchestrator', acceptsAttachments: ['chatModel', 'memory', 'tool'] },
    },
  ],
  [
    'ai_model.gemini',
    {
      id: 'ai_model.gemini',
      name: 'Gemini',
      version: '1.0.0',
      category: 'utility',
      compatibleWorkflowSchema: ['1.0.0'],
      entry: './handler.js',
      ai_hints: { natural_language_keywords: ['gemini'], purpose_description: 'model' },
      inputs: { properties: {} },
      outputs: { properties: {} },
      agentCapabilities: { role: 'chatModel', attachmentPort: 'chatModel' },
    },
  ],
]);

describe('validateAgentGraph', () => {
  it('requires chat model on agent', () => {
    const doc = createEmptyCanvas('00000000-0000-4000-8000-000000000001', 'Test');
    doc.nodes.push({ id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 200, y: 0 } });

    const issues = validateAgentGraph(doc, manifests);
    expect(issues.some((i) => i.code === 'AGENT_MISSING_CHAT_MODEL')).toBe(true);
  });

  it('accepts agent with chat model attachment', () => {
    const doc = createEmptyCanvas('00000000-0000-4000-8000-000000000001', 'Test');
    doc.nodes.push(
      { id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 200, y: 0 } },
      { id: 'node_model_1', type: 'ai_model.gemini', position: { x: 200, y: 120 } }
    );
    doc.edges.push({
      id: 'edge_attach_1',
      edgeKind: 'attachment',
      attachmentType: 'chatModel',
      sourceNode: 'node_model_1',
      sourceHandle: 'attachment',
      targetNode: 'node_ai_1',
      targetHandle: 'chatModel',
    });

    const issues = validateAgentGraph(doc, manifests);
    expect(issues.some((i) => i.code === 'AGENT_MISSING_CHAT_MODEL')).toBe(false);
  });

  it('accepts reversed attachment edge direction', () => {
    const doc = createEmptyCanvas('00000000-0000-4000-8000-000000000001', 'Test');
    doc.nodes.push(
      { id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 200, y: 0 } },
      { id: 'node_model_1', type: 'ai_model.gemini', position: { x: 200, y: 120 } }
    );
    doc.edges.push({
      id: 'edge_attach_1',
      edgeKind: 'attachment',
      attachmentType: 'chatModel',
      sourceNode: 'node_ai_1',
      sourceHandle: 'chatModel',
      targetNode: 'node_model_1',
      targetHandle: 'attachment',
    });

    const attachments = resolveAgentAttachments(
      {
        schemaVersion: '1.0.0',
        id: doc.workflowId,
        name: doc.name,
        entrypoints: [],
        nodes: doc.nodes.map((n) => ({ id: n.id, type: n.type })),
        edges: doc.edges,
      },
      'node_ai_1'
    );
    expect(attachments.chatModelNodeId).toBe('node_model_1');
  });

  it('resolves attachments from attachmentType when targetHandle missing', () => {
    const doc = createEmptyCanvas('00000000-0000-4000-8000-000000000001', 'Test');
    doc.nodes.push(
      { id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 200, y: 0 } },
      { id: 'node_model_1', type: 'ai_model.gemini', position: { x: 200, y: 120 } },
      { id: 'node_mem_1', type: 'ai_memory.window', position: { x: 320, y: 120 } }
    );
    doc.edges.push(
      {
        id: 'edge_attach_1',
        edgeKind: 'attachment',
        attachmentType: 'chatModel',
        sourceNode: 'node_model_1',
        sourceHandle: 'attachment',
        targetNode: 'node_ai_1',
      },
      {
        id: 'edge_attach_2',
        edgeKind: 'attachment',
        attachmentType: 'memory',
        sourceNode: 'node_mem_1',
        sourceHandle: 'attachment',
        targetNode: 'node_ai_1',
      }
    );

    const issues = validateAgentGraph(doc, manifests);
    expect(issues.some((i) => i.code === 'AGENT_MISSING_CHAT_MODEL')).toBe(false);
  });

  it('infers chat model when attachment edge uses default target handle', () => {
    const doc = createEmptyCanvas('00000000-0000-4000-8000-000000000001', 'Test');
    doc.nodes.push(
      { id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 200, y: 0 } },
      { id: 'node_model_1', type: 'ai_model.gemini', position: { x: 200, y: 120 } }
    );
    doc.edges.push({
      id: 'edge_attach_1',
      sourceNode: 'node_model_1',
      sourceHandle: 'attachment',
      targetNode: 'node_ai_1',
      targetHandle: 'default',
    });

    const attachments = resolveAgentAttachments(
      {
        schemaVersion: '1.0.0',
        id: doc.workflowId,
        name: doc.name,
        entrypoints: [],
        nodes: doc.nodes.map((n) => ({ id: n.id, type: n.type })),
        edges: doc.edges,
      },
      'node_ai_1'
    );
    expect(attachments.chatModelNodeId).toBe('node_model_1');

    const issues = validateAgentGraph(doc, manifests);
    expect(issues.some((i) => i.code === 'AGENT_MISSING_CHAT_MODEL')).toBe(false);
  });

  it('normalizes miswired attachment edges on load', () => {
    const doc = createEmptyCanvas('00000000-0000-4000-8000-000000000001', 'Test');
    doc.nodes.push(
      { id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 200, y: 0 } },
      { id: 'node_gmail_1', type: 'action.gmail.send', position: { x: 320, y: 120 } }
    );
    doc.edges.push({
      id: 'edge_attach_gmail',
      sourceNode: 'node_gmail_1',
      sourceHandle: 'attachment',
      targetNode: 'node_ai_1',
      targetHandle: 'default',
    });

    const normalized = normalizeCanvasAttachmentEdges(doc, manifests);
    expect(normalized.edges[0]?.edgeKind).toBe('attachment');
    expect(normalized.edges[0]?.targetHandle).toBe('tool');
    expect(normalized.edges[0]?.attachmentType).toBe('tool');
  });
});

import { describe, expect, it } from 'vitest';
import { buildOutputToken, buildSampleOutput, getFlowExecutionOrder, getFlowExecutionOrderFromEntrypoint, getUpstreamNodes, getAllowedUpstreamNodeIds, validateBindingsScope } from './nodeGraph';
import type { CanvasDocument } from '@flowforge/canvas-core';

const canvas: CanvasDocument = {
  schemaVersion: '1.0.0',
  workflowId: 'wf-1',
  name: 'Test',
  nodes: [
    { id: 'node_trigger_1', type: 'trigger.webhook', position: { x: 0, y: 0 }, isEntrypoint: true },
    { id: 'node_action_1', type: 'action.notify', position: { x: 200, y: 0 } },
  ],
  edges: [{ id: 'edge_1', sourceNode: 'node_trigger_1', targetNode: 'node_action_1', sourceHandle: 'onSuccess' }],
};

describe('nodeGraph', () => {
  it('orders nodes from a single entrypoint when triggers share downstream nodes', () => {
    const shared: CanvasDocument = {
      schemaVersion: '1.0.0',
      workflowId: 'wf-shared',
      name: 'Shared agent',
      nodes: [
        { id: 'node_trigger_voice', type: 'trigger.voice.twilio', position: { x: 0, y: 0 }, isEntrypoint: true },
        { id: 'node_trigger_chat', type: 'trigger.chat', position: { x: 0, y: 120 }, isEntrypoint: true },
        { id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 220, y: 0 } },
        { id: 'node_action_1', type: 'action.voice.respond', position: { x: 440, y: 0 } },
      ],
      edges: [
        { id: 'e1', sourceNode: 'node_trigger_voice', targetNode: 'node_ai_1', sourceHandle: 'onSuccess' },
        { id: 'e2', sourceNode: 'node_trigger_chat', targetNode: 'node_ai_1', sourceHandle: 'onSuccess' },
        { id: 'e3', sourceNode: 'node_ai_1', targetNode: 'node_action_1', sourceHandle: 'onSuccess' },
      ],
    };

    expect(getFlowExecutionOrderFromEntrypoint(shared, 'node_trigger_voice')).toEqual([
      'node_trigger_voice',
      'node_ai_1',
      'node_action_1',
    ]);
    expect(getFlowExecutionOrderFromEntrypoint(shared, 'node_trigger_chat')).toEqual([
      'node_trigger_chat',
      'node_ai_1',
      'node_action_1',
    ]);
  });

  it('finds upstream nodes connected to target', () => {
    const upstream = getUpstreamNodes(canvas, 'node_action_1');
    expect(upstream).toHaveLength(1);
    expect(upstream[0]?.node.id).toBe('node_trigger_1');
  });

  it('orders nodes from entrypoint along success edges', () => {
    expect(getFlowExecutionOrder(canvas)).toEqual(['node_trigger_1', 'node_action_1']);
  });

  it('builds output token strings', () => {
    expect(buildOutputToken('node_trigger_1', 'customer_name')).toBe(
      '{{node_trigger_1.output.customer_name}}'
    );
  });

  it('builds sample output from manifest fields', () => {
    const sample = buildSampleOutput({
      id: 'action.notify',
      name: 'Notify',
      version: '1.0.0',
      category: 'action',
      outputs: {
        properties: {
          sent: { type: 'boolean' },
          message: { type: 'string' },
        },
      },
    });
    expect(sample).toEqual({ sent: true, message: 'example' });
  });

  it('builds generic sample output for transform', () => {
    const sample = buildSampleOutput({
      id: 'action.transform',
      name: 'Transform',
      version: '1.0.0',
      category: 'action',
      outputs: {
        type: 'object',
        additionalProperties: true,
      },
    });
    expect(sample).toEqual({});
  });

  it('excludes unconnected nodes from allowed upstream set', () => {
    const fanout: CanvasDocument = {
      schemaVersion: '1.0.0',
      workflowId: 'wf-fanout',
      name: 'Fanout',
      nodes: [
        { id: 'node_trigger_1', type: 'trigger.webhook', position: { x: 0, y: 0 } },
        { id: 'node_notify_1', type: 'action.notify', position: { x: 0, y: 100 } },
        { id: 'node_log_1', type: 'action.log', position: { x: 200, y: 100 } },
        { id: 'node_aggregate_1', type: 'action.aggregate', position: { x: 100, y: 200 } },
      ],
      edges: [
        { id: 'e1', sourceNode: 'node_trigger_1', targetNode: 'node_notify_1' },
        { id: 'e2', sourceNode: 'node_trigger_1', targetNode: 'node_log_1' },
        { id: 'e3', sourceNode: 'node_notify_1', targetNode: 'node_aggregate_1' },
        { id: 'e4', sourceNode: 'node_log_1', targetNode: 'node_aggregate_1' },
      ],
    };

    const allowed = getAllowedUpstreamNodeIds(fanout, 'node_aggregate_1');
    expect([...allowed].sort()).toEqual(['node_log_1', 'node_notify_1']);
    expect(allowed.has('node_trigger_1')).toBe(false);
  });

  it('flags bindings that reference non-connected nodes', () => {
    const allowed = new Set(['node_action_1']);
    const result = validateBindingsScope(
      { message: 'Hi {{node_trigger_1.output.name}}' },
      allowed
    );
    expect(result.valid).toBe(false);
    expect(result.invalidRefs).toContain('node_trigger_1');
  });

  it('does not list siblings as upstream for notify node', () => {
    const fanout: CanvasDocument = {
      schemaVersion: '1.0.0',
      workflowId: 'wf-fanout',
      name: 'Fanout',
      nodes: [
        { id: 'node_trigger_1', type: 'trigger.webhook', position: { x: 0, y: 0 } },
        { id: 'node_notify_1', type: 'action.notify', position: { x: 0, y: 100 } },
        { id: 'node_log_1', type: 'action.log', position: { x: 200, y: 100 } },
      ],
      edges: [
        { id: 'e1', sourceNode: 'node_trigger_1', targetNode: 'node_notify_1' },
        { id: 'e2', sourceNode: 'node_trigger_1', targetNode: 'node_log_1' },
      ],
    };

    const upstream = getUpstreamNodes(fanout, 'node_notify_1');
    expect(upstream.map((u) => u.node.id)).toEqual(['node_trigger_1']);
  });
});

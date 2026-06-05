import { describe, expect, it } from 'vitest';
import {
  TokenHydrationResolver,
  buildExecutionContext,
  buildExecutionContextForNode,
  getAncestorNodeIds,
} from '../src/token-resolver.js';
import { buildGraphIndex } from '../src/scheduler.js';
import fanoutWorkflow from '../../contracts/fixtures/fanout-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

describe('scoped execution context', () => {
  const script = fanoutWorkflow as WorkflowScript;
  const graph = buildGraphIndex(script);

  const nodeOutputs = {
    node_trigger_1: { output: { event_type: 'order.created' }, status: 'success' },
    node_notify_1: { output: { sent: true, message: 'Event: order.created' }, status: 'success' },
    node_log_1: { output: { logged: true }, status: 'success' },
  };

  it('includes only ancestor outputs for aggregate node', () => {
    const ancestors = getAncestorNodeIds(graph, 'node_aggregate_1');
    expect([...ancestors].sort()).toEqual(['node_log_1', 'node_notify_1', 'node_trigger_1']);

    const context = buildExecutionContextForNode(
      'node_aggregate_1',
      'node_trigger_1',
      { event_type: 'order.created' },
      nodeOutputs,
      graph
    );

    const resolver = new TokenHydrationResolver({ missingKeyMode: 'fail' });
    expect(resolver.resolveValue('{{node_notify_1.output.sent}}', context)).toBe(true);
    expect(resolver.resolveValue('{{node_log_1.output.logged}}', context)).toBe(true);
  });

  it('excludes sibling branch outputs from notify node context', () => {
    const context = buildExecutionContextForNode(
      'node_notify_1',
      'node_trigger_1',
      { event_type: 'order.created' },
      nodeOutputs,
      graph
    );

    const resolver = new TokenHydrationResolver({ missingKeyMode: 'null' });
    expect(resolver.resolveValue('{{node_trigger_1.output.event_type}}', context)).toBe('order.created');
    expect(resolver.resolveValue('{{node_log_1.output.logged}}', context)).toBeNull();
  });

  it('full buildExecutionContext still exposes all completed nodes', () => {
    const full = buildExecutionContext('node_trigger_1', { event_type: 'x' }, nodeOutputs);
    expect(full.node_log_1).toBeDefined();
    expect(full.node_notify_1).toBeDefined();
  });
});

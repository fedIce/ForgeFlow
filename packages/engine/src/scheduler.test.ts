import { describe, expect, it } from 'vitest';
import { DagScheduler, getDownstreamNodes, buildGraphIndex } from '../src/scheduler.js';
import branchWorkflow from '../../contracts/fixtures/branch-workflow.json' with { type: 'json' };
import fanoutWorkflow from '../../contracts/fixtures/fanout-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

describe('DagScheduler', () => {
  it('schedules linear downstream nodes on success', () => {
    const script = branchWorkflow as WorkflowScript;
    const scheduler = new DagScheduler(script, 'node_trigger_1');

    scheduler.markCompleted('node_trigger_1', 'success');
    const next = scheduler.scheduleNext('onSuccess', 'node_trigger_1');
    expect(next).toEqual(['node_validate_1']);

    const ready = scheduler.popReady();
    expect(ready).toBe('node_validate_1');
  });

  it('routes to onError branch on failure', () => {
    const script = branchWorkflow as WorkflowScript;
    const scheduler = new DagScheduler(script, 'node_trigger_1');

    scheduler.markCompleted('node_trigger_1', 'success');
    scheduler.scheduleNext('onSuccess', 'node_trigger_1');
    scheduler.popReady();
    scheduler.markCompleted('node_validate_1', 'error');

    const errorBranch = scheduler.scheduleNext('onError', 'node_validate_1');
    expect(errorBranch).toEqual(['node_error_1']);
  });

  it('handles fanout with join dependencies', () => {
    const script = fanoutWorkflow as WorkflowScript;
    const graph = buildGraphIndex(script);
    const scheduler = new DagScheduler(script, 'node_trigger_1');

    scheduler.markCompleted('node_trigger_1', 'success');
    const fanout = scheduler.scheduleNext('onSuccess', 'node_trigger_1');
    expect(fanout.sort()).toEqual(['node_log_1', 'node_notify_1']);

    scheduler.popReady();
    scheduler.popReady();

    const aggregateDeps = graph.edgesByTarget.get('node_aggregate_1')?.map((e) => e.sourceNode).sort();
    expect(aggregateDeps).toEqual(['node_log_1', 'node_notify_1']);
  });

  it('returns deterministic ordering for downstream nodes', () => {
    const script = fanoutWorkflow as WorkflowScript;
    const graph = buildGraphIndex(script);
    const first = getDownstreamNodes(graph, 'node_trigger_1', 'onSuccess');
    const second = getDownstreamNodes(graph, 'node_trigger_1', 'onSuccess');
    expect(first).toEqual(second);
  });

  it('does not block shared downstream nodes on unfired alternate trigger entrypoints', () => {
    const script: WorkflowScript = {
      schemaVersion: '1.0.0',
      id: '00000000-0000-4000-8000-000000000002',
      name: 'Shared agent',
      entrypoints: ['node_trigger_voice', 'node_trigger_chat'],
      nodes: [
        { id: 'node_trigger_voice', type: 'trigger.voice.twilio' },
        { id: 'node_trigger_chat', type: 'trigger.chat' },
        { id: 'node_ai_1', type: 'ai_agent.tools' },
        { id: 'node_action_1', type: 'action.voice.respond' },
      ],
      edges: [
        {
          id: 'edge_voice',
          sourceNode: 'node_trigger_voice',
          sourceHandle: 'onSuccess',
          targetNode: 'node_ai_1',
        },
        {
          id: 'edge_chat',
          sourceNode: 'node_trigger_chat',
          sourceHandle: 'onSuccess',
          targetNode: 'node_ai_1',
        },
        {
          id: 'edge_agent',
          sourceNode: 'node_ai_1',
          sourceHandle: 'onSuccess',
          targetNode: 'node_action_1',
        },
      ],
    };

    const scheduler = new DagScheduler(script, 'node_trigger_voice');
    scheduler.markCompleted('node_trigger_voice', 'success');
    scheduler.scheduleNext('onSuccess', 'node_trigger_voice');

    expect(scheduler.popReady()).toBe('node_ai_1');
  });

  it('treats default edge handles as onSuccess for trigger scheduling', () => {
    const script: WorkflowScript = {
      schemaVersion: '1.0.0',
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Default handle',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_trigger_1', type: 'trigger.webhook' },
        { id: 'node_action_1', type: 'action.log' },
      ],
      edges: [
        {
          id: 'edge_1',
          sourceNode: 'node_trigger_1',
          sourceHandle: 'default',
          targetNode: 'node_action_1',
        },
      ],
    };

    const downstream = getDownstreamNodes(buildGraphIndex(script), 'node_trigger_1', 'onSuccess');
    expect(downstream).toEqual(['node_action_1']);
  });
});

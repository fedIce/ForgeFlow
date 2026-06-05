import { describe, expect, it } from 'vitest';
import { fromWorkflowScript } from './deserializer.js';
import { mergeCanvasWithWorkflowScript } from './merge.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

describe('mergeCanvasWithWorkflowScript', () => {
  it('restores missing inputBindings from persisted script', () => {
    const full = fromWorkflowScript(linearWorkflow as WorkflowScript);
    const stripped = {
      ...full,
      nodes: full.nodes.map((node) => {
        const { inputBindings: _removed, ...rest } = node;
        return rest;
      }),
    };

    const merged = mergeCanvasWithWorkflowScript(stripped, linearWorkflow as WorkflowScript);
    const transform = merged.nodes.find((n) => n.id === 'node_action_1');
    expect(transform?.inputBindings).toEqual({
      customer_name: '{{node_trigger_1.output.customer_name}}',
      party_size: '{{node_trigger_1.output.party_size}}',
    });
  });
});

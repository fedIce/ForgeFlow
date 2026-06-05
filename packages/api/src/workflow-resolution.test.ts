import { describe, expect, it } from 'vitest';
import { fromWorkflowScript } from '@flowforge/canvas-core';
import { prepareCanvasForExecution } from './workflow-resolution.js';
import { executeSingleNode } from './execute-node.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

const TENANT = '660e8400-e29b-41d4-a716-446655440000';

describe('prepareCanvasForExecution', () => {
  it('restores bindings on canvas stripped of inputBindings', async () => {
    const canvas = fromWorkflowScript(linearWorkflow as WorkflowScript);
    for (const node of canvas.nodes) delete node.inputBindings;

    const prepared = prepareCanvasForExecution(canvas.workflowId, canvas, linearWorkflow as WorkflowScript);
    const transform = prepared.nodes.find((n) => n.id === 'node_action_1');
    expect(transform?.inputBindings?.customer_name).toContain('node_trigger_1');

    const result = await executeSingleNode({
      canvas: prepared,
      nodeId: 'node_action_1',
      mockPayload: { customer_name: 'Alice', party_size: 4 },
      tenantId: TENANT,
    });

    expect(result.output).toEqual({
      customer_name: 'Alice',
      formatted_name: 'ALICE',
      party_size: 4,
    });
  });
});

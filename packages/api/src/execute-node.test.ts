import { describe, expect, it } from 'vitest';
import { fromWorkflowScript } from '@flowforge/canvas-core';
import { executeSingleNode } from './execute-node.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import restaurantWorkflow from '../../contracts/fixtures/restaurant-voice-receptionist.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

const TENANT = '660e8400-e29b-41d4-a716-446655440000';

describe('executeSingleNode upstream chain', () => {
  it('passes transform output to notify via bindings', async () => {
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);

    const notifyResult = await executeSingleNode({
      canvas,
      nodeId: 'node_notify_1',
      mockPayload: { customer_name: 'Alice', party_size: 4 },
      tenantId: TENANT,
    });

    expect(notifyResult.status).toBe('success');
    expect(notifyResult.output?.message).toBe('New booking for ALICE');
    expect(notifyResult.chain.node_action_1?.output?.formatted_name).toBe('ALICE');
    expect(notifyResult.chain.node_trigger_1?.output?.customer_name).toBe('Alice');
  });

  it('executes transform with nested webhook body payload', async () => {
    const canvas = fromWorkflowScript(linearWorkflow as WorkflowScript);

    const transformResult = await executeSingleNode({
      canvas,
      nodeId: 'node_action_1',
      mockPayload: { body: { customer_name: 'Dan', party_size: 5 } },
      tenantId: TENANT,
    });

    expect(transformResult.status).toBe('success');
    expect(transformResult.output).toEqual({
      customer_name: 'Dan',
      formatted_name: 'DAN',
      party_size: 5,
    });
  });

  it('executes transform with trigger payload', async () => {
    const canvas = fromWorkflowScript(linearWorkflow as WorkflowScript);

    const transformResult = await executeSingleNode({
      canvas,
      nodeId: 'node_action_1',
      mockPayload: { customer_name: 'Bob', party_size: 2 },
      tenantId: TENANT,
    });

    expect(transformResult.status).toBe('success');
    expect(transformResult.output?.formatted_name).toBe('BOB');
    expect(transformResult.output?.customer_name).toBe('Bob');
    expect(transformResult.output?.party_size).toBe(2);
  });

  it('executes voice receptionist agent with fromInput prompt and fallback template', async () => {
    process.env.FLOWFORGE_AGENT_STUB = '1';
    const script = restaurantWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript({
      ...script,
      nodes: script.nodes.map((node) =>
        node.id === 'node_ai_1'
          ? {
              ...node,
              config: {
                ...node.config,
                promptSource: 'fromInput',
                prompt: 'Reply to: {{node_trigger_1.output.body_text}}',
              },
            }
          : node
      ),
    });

    const result = await executeSingleNode({
      canvas,
      nodeId: 'node_ai_1',
      mockPayload: { customer_name: 'Test User', party_size: 2 },
      upstreamOutputs: {
        node_trigger_1: {
          body_text: 'Table for two at seven',
          provider_event_id: 'CA-studio-mock-1',
        },
      },
      tenantId: TENANT,
    });

    expect(result.status).toBe('success');
    expect(String(result.output?.text ?? '')).not.toBe('');
    expect(result.error?.message ?? '').not.toMatch(/Agent prompt is empty/);
    delete process.env.FLOWFORGE_AGENT_STUB;
  });
});

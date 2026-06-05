import { describe, expect, it } from 'vitest';
import { executeTriggerLocally } from './localNodeExecute';
import type { CanvasDocument } from '@flowforge/canvas-core';

const canvas: CanvasDocument = {
  schemaVersion: '1.0.0',
  workflowId: 'wf-1',
  name: 'Test',
  nodes: [
    {
      id: 'node_trigger_1',
      type: 'trigger.webhook',
      position: { x: 0, y: 0 },
      isEntrypoint: true,
      config: { method: 'POST', path: 'bookings', headers: { 'X-Test': '1' } },
    },
  ],
  edges: [],
};

describe('executeTriggerLocally', () => {
  it('returns mock payload as webhook output', () => {
    const result = executeTriggerLocally(canvas, 'node_trigger_1', {
      customer_name: 'Alice',
      party_size: 2,
    });
    expect(result.status).toBe('success');
    expect(result.output?.customer_name).toBe('Alice');
    expect(result.output?._trigger).toBe(true);
    expect(result.output?._webhook).toMatchObject({ method: 'POST', path: 'bookings' });
  });

  it('flattens nested body fields to top-level output', () => {
    const result = executeTriggerLocally(canvas, 'node_trigger_1', {
      body: { customer_name: 'Carol', party_size: 3 },
    });
    expect(result.status).toBe('success');
    expect(result.output?.customer_name).toBe('Carol');
    expect(result.output?.party_size).toBe(3);
  });
});

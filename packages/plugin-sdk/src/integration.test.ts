import { describe, expect, it } from 'vitest';
import { CompositeNodeExecutor } from './runtime/CompositeNodeExecutor.js';
import { PluginTestHarness } from './testing/PluginTestHarness.js';
import { createBuiltinRegistry } from '@flowforge/plugins';

describe('Plugin integration via ExecutionEngine', () => {
  const registry = createBuiltinRegistry();
  const executor = new CompositeNodeExecutor({ registry });
  const harness = new PluginTestHarness({ executor });

  it('runs linear-workflow fixture end-to-end', async () => {
    const result = await harness.runFixture('linear-workflow', {
      customer_name: 'Bob',
      party_size: 2,
    });
    expect(result.status).toBe('completed');
    expect(result.completedNodes).toContain('node_notify_1');
    expect(result.steps).toBeGreaterThan(0);
  });

  it('runs branch-workflow with success path', async () => {
    const result = await harness.runFixture('branch-workflow', { amount: 50 });
    expect(result.status).toBe('completed');
    expect(result.completedNodes).toContain('node_success_1');
  });

  it('runs branch-workflow with error path', async () => {
    const result = await harness.runFixture('branch-workflow', { amount: -5 });
    expect(result.status).toBe('completed');
    expect(result.completedNodes).toContain('node_error_1');
  });

  it('runs fanout-workflow with join node', async () => {
    const result = await harness.runFixture('fanout-workflow', { event_type: 'signup' });
    expect(result.status).toBe('completed');
    expect(result.completedNodes).toContain('node_aggregate_1');
  });
});

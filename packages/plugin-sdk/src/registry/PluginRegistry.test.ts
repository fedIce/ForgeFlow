import { describe, expect, it } from 'vitest';
import { PluginRegistry } from '../registry/PluginRegistry.js';
import { CompositeNodeExecutor } from '../runtime/CompositeNodeExecutor.js';
import { createBuiltinRegistry } from '@flowforge/plugins';
import type { NodeExecutionInput } from '@flowforge/contracts';

describe('PluginRegistry', () => {
  it('registers and resolves built-in plugins', () => {
    const registry = createBuiltinRegistry();
    expect(registry.has('trigger.webhook')).toBe(true);
    expect(registry.has('action.transform')).toBe(true);
    expect(registry.list()).toHaveLength(21);
  });

  it('lists plugins by category', () => {
    const registry = createBuiltinRegistry();
    expect(registry.listByCategory('trigger')).toHaveLength(5);
    expect(registry.listByCategory('action')).toHaveLength(13);
  });

  it('returns PLUGIN_NOT_FOUND for unknown types', async () => {
    const registry = new PluginRegistry();
    const executor = new CompositeNodeExecutor({ registry });

    const input: NodeExecutionInput = {
      runId: 'run-1',
      nodeId: 'node-1',
      nodeType: 'action.unknown',
      tenantId: '660e8400-e29b-41d4-a716-446655440000',
      attempt: 1,
      inputContext: {},
    };

    const result = await executor.execute(input);
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('PLUGIN_NOT_FOUND');
  });
});

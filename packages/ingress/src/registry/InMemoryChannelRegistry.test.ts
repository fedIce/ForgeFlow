import { describe, expect, it } from 'vitest';
import { InMemoryChannelRegistry } from './InMemoryChannelRegistry.js';

describe('InMemoryChannelRegistry', () => {
  const tenantId = '660e8400-e29b-41d4-a716-446655440000';
  const workflowId = '550e8400-e29b-41d4-a716-446655440000';

  it('resolves webhook channels by path', async () => {
    const registry = new InMemoryChannelRegistry();
    await registry.syncWebhookChannels({
      tenantId,
      workflowId,
      triggers: [{ nodeId: 'node_trigger_1', path: 'bookings' }],
    });

    const resolved = await registry.resolveByPath(tenantId, 'webhook', 'bookings');
    expect(resolved?.entrypointNodeId).toBe('node_trigger_1');
    expect(resolved?.workflowId).toBe(workflowId);
  });

  it('creates and resolves widget channels by token', async () => {
    const registry = new InMemoryChannelRegistry();
    const { publicToken, config } = await registry.createWidgetChannel({
      tenantId,
      workflowId,
      entrypointNodeId: 'node_trigger_1',
    });

    const resolved = await registry.resolveByToken(publicToken);
    expect(resolved?.widgetConfig?.title).toBe(config.title);
    expect(resolved?.channel.publicToken).toBe(publicToken);
  });
});

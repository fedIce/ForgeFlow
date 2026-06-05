import { describe, expect, it } from 'vitest';
import { InMemoryWebhookRegistry } from '@flowforge/plugin-sdk';

describe('WebhookRegistry', () => {
  it('registers and looks up webhooks by path and token', async () => {
    const registry = new InMemoryWebhookRegistry();
    const reg = await registry.register(
      '660e8400-e29b-41d4-a716-446655440000',
      'trigger.webhook',
      '/hooks/test',
      ['POST']
    );

    const found = await registry.lookupByPath('/hooks/test', reg.token);
    expect(found?.pluginId).toBe('trigger.webhook');
  });

  it('lists webhooks for tenant', async () => {
    const registry = new InMemoryWebhookRegistry();
    const tenantId = '660e8400-e29b-41d4-a716-446655440000';
    await registry.register(tenantId, 'trigger.webhook', '/a', ['POST']);
    await registry.register(tenantId, 'trigger.webhook', '/b', ['POST']);

    const list = await registry.list(tenantId);
    expect(list).toHaveLength(2);
  });
});

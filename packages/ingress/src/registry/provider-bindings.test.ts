import { describe, expect, it } from 'vitest';
import { InMemoryChannelRegistry } from './InMemoryChannelRegistry.js';
import { InMemoryProviderBindingRegistry } from './InMemoryProviderBindingRegistry.js';

describe('provider binding registry', () => {
  it('resolves binding by provider resource id', async () => {
    const channelRegistry = new InMemoryChannelRegistry();
    const bindingRegistry = new InMemoryProviderBindingRegistry(channelRegistry);
    const tenantId = '660e8400-e29b-41d4-a716-446655440000';
    const workflowId = '550e8400-e29b-41d4-a716-446655440000';

    const channel = await channelRegistry.upsertChannel({
      id: '11111111-1111-1111-1111-111111111111',
      tenantId,
      channel: 'webhook',
      workflowId,
      entrypointNodeId: 'node_trigger_1',
      path: 'ingress/twilio/sms/+15558675310',
      publicToken: null,
      methods: ['POST'],
      allowedOrigins: [],
      status: 'active',
    });

    await bindingRegistry.upsertBinding({
      id: '22222222-2222-2222-2222-222222222222',
      tenantId,
      provider: 'twilio',
      resourceId: '+15558675310',
      ingressChannelId: channel.id,
      credentialRef: 'default',
    });

    const resolved = await bindingRegistry.resolveByResource('twilio', '+15558675310');
    expect(resolved?.workflowId).toBe(workflowId);
    expect(resolved?.entrypointNodeId).toBe('node_trigger_1');
  });
});

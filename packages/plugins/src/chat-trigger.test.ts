import { describe, expect, it } from 'vitest';
import { buildChatTriggerOutput, triggerChatHandler } from '../src/builtins.js';

describe('trigger.chat', () => {
  it('builds chat output with body_text and session id', () => {
    const output = buildChatTriggerOutput('Hello agent', {
      sessionId: 'chat-session-1',
      userId: 'alice',
    });

    expect(output.body_text).toBe('Hello agent');
    expect(output.provider_event_id).toBe('chat-session-1');
    expect(output.from).toBe('alice');
    expect(output.body).toMatchObject({
      body: 'Hello agent',
      channel: 'chat',
      provider: 'chat',
    });
  });

  it('handler normalizes inbound chat context', async () => {
    const result = await triggerChatHandler({
      runId: 'run-1',
      nodeId: 'node_trigger_chat',
      nodeType: 'trigger.chat',
      tenantId: 'tenant',
      attempt: 1,
      config: { defaultUserId: 'guest' },
      inputContext: {
        body_text: 'Book a table for two',
        provider_event_id: 'chat-99',
      },
      upstreamOutputs: {},
    });

    expect(result.status).toBe('success');
    expect(result.output?.body_text).toBe('Book a table for two');
    expect(result.output?.provider_event_id).toBe('chat-99');
  });
});

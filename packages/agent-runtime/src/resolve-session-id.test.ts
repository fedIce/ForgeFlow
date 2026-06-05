import { describe, expect, it } from 'vitest';
import { isEphemeralRunSessionId, resolveAgentSessionId } from './resolve-session-id.js';

describe('resolveAgentSessionId', () => {
  it('prefers stable CallSid from resolved config over runId', () => {
    const sessionId = resolveAgentSessionId({
      configSessionId: 'CA-live-1',
      inputContext: {},
      upstreamOutputs: {},
      runId: 'd87e2208-46c5-4220-aa02-fae44e4b294a',
    });

    expect(sessionId).toBe('CA-live-1');
  });

  it('reads provider_event_id from trigger upstream output when config token is unresolved', () => {
    const sessionId = resolveAgentSessionId({
      configSessionId: '{{node_trigger_1.output.provider_event_id}}',
      inputContext: {},
      upstreamOutputs: {
        node_trigger_1: { provider_event_id: 'CA-live-1', body_text: 'Table for two' },
      },
      triggerNodeId: 'node_trigger_1',
      runId: 'd87e2208-46c5-4220-aa02-fae44e4b294a',
    });

    expect(sessionId).toBe('CA-live-1');
  });

  it('falls back to runId only when no stable session id exists', () => {
    const runId = 'd87e2208-46c5-4220-aa02-fae44e4b294a';
    const sessionId = resolveAgentSessionId({
      configSessionId: '',
      inputContext: {},
      upstreamOutputs: {},
      runId,
    });

    expect(sessionId).toBe(runId);
    expect(isEphemeralRunSessionId(sessionId)).toBe(true);
  });

  it('skips ephemeral UUID candidates and uses CallSid from input context', () => {
    const sessionId = resolveAgentSessionId({
      configSessionId: 'a1b2c3d4-e5f6-4789-a012-3456789abcde',
      inputContext: { provider_event_id: 'CA-from-context' },
      upstreamOutputs: {},
      runId: 'd87e2208-46c5-4220-aa02-fae44e4b294a',
    });

    expect(sessionId).toBe('CA-from-context');
  });
});

describe('isEphemeralRunSessionId', () => {
  it('detects UUID run ids', () => {
    expect(isEphemeralRunSessionId('d87e2208-46c5-4220-aa02-fae44e4b294a')).toBe(true);
    expect(isEphemeralRunSessionId('CA-live-1')).toBe(false);
  });
});

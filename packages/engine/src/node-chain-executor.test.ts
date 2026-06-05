import { describe, expect, it } from 'vitest';
import { buildEffectiveMockPayload } from './node-chain-executor.js';
import type { WorkflowScript } from '@flowforge/contracts';

describe('buildEffectiveMockPayload', () => {
  it('merges voice trigger defaults when mock payload lacks body_text', () => {
    const script = {
      schemaVersion: '1.0.0',
      id: 'wf-1',
      name: 'Voice',
      entrypoints: ['node_trigger_1'],
      nodes: [{ id: 'node_trigger_1', type: 'trigger.voice.twilio' }],
      edges: [],
    } as WorkflowScript;

    const payload = buildEffectiveMockPayload(script, {
      customer_name: 'Test User',
      party_size: 2,
    });

    expect(payload.body_text).toBe('Table for two at seven pm');
    expect(payload.customer_name).toBe('Test User');
    expect(payload.party_size).toBe(2);
  });

  it('prefers cached upstream trigger output over defaults', () => {
    const script = {
      schemaVersion: '1.0.0',
      id: 'wf-1',
      name: 'Voice',
      entrypoints: ['node_trigger_1'],
      nodes: [{ id: 'node_trigger_1', type: 'trigger.voice.twilio' }],
      edges: [],
    } as WorkflowScript;

    const payload = buildEffectiveMockPayload(
      script,
      { customer_name: 'Test User' },
      {
        node_trigger_1: {
          body_text: "Hello. I'd like to book a table for 2.",
          provider_event_id: 'CA-live-1',
        },
      }
    );

    expect(payload.body_text).toBe("Hello. I'd like to book a table for 2.");
    expect(payload.provider_event_id).toBe('CA-live-1');
  });

  it('uses explicit triggerNodeId for defaults when entrypoint differs', () => {
    const script = {
      schemaVersion: '1.0.0',
      id: 'wf-1',
      name: 'Multi trigger',
      entrypoints: ['node_trigger_1', 'node_trigger_2'],
      nodes: [
        { id: 'node_trigger_1', type: 'trigger.voice.twilio' },
        { id: 'node_trigger_2', type: 'trigger.chat' },
      ],
      edges: [],
    } as WorkflowScript;

    const payload = buildEffectiveMockPayload(
      script,
      { body_text: 'Book a table for four' },
      undefined,
      'node_trigger_2'
    );

    expect(payload.body_text).toBe('Book a table for four');
    expect(payload.body).toMatchObject({ channel: 'chat' });
  });
});

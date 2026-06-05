import { describe, expect, it } from 'vitest';
import { contractValidator } from '@flowforge/contracts';
import { buildWidgetEnvelope } from '../envelope/build-envelope.js';
import { normalizeWidgetBookingFields } from './widget-booking.js';

describe('widget-booking normalizer', () => {
  it('produces trigger output from booking fields', () => {
    const output = normalizeWidgetBookingFields({
      customer_name: 'Alice',
      party_size: 2,
      email: 'alice@example.com',
    });

    expect(output.customer_name).toBe('Alice');
    expect(output.party_size).toBe(2);
    expect(output._trigger).toBe(true);
  });

  it('builds a valid widget ingress envelope', () => {
    const payload = normalizeWidgetBookingFields({ customer_name: 'Bob', party_size: 4 });
    const envelope = buildWidgetEnvelope({
      tenantId: '660e8400-e29b-41d4-a716-446655440000',
      workflowId: '550e8400-e29b-41d4-a716-446655440000',
      entrypointNodeId: 'node_trigger_1',
      payload,
      idempotencyKey: 'widget-test-1',
    });

    expect(() => contractValidator.validateIngressEnvelope(envelope)).not.toThrow();
    expect(envelope.channel).toBe('widget');
  });
});

import { describe, expect, it } from 'vitest';
import { buildTriggerPreviewOutput } from './triggerPreview';

describe('buildTriggerPreviewOutput', () => {
  it('flattens nested body fields', () => {
    expect(buildTriggerPreviewOutput({ body: { customer_name: 'Alice', party_size: 2 } })).toMatchObject({
      customer_name: 'Alice',
      party_size: 2,
    });
  });

  it('passes through flat mock payload', () => {
    expect(buildTriggerPreviewOutput({ customer_name: 'Test User', party_size: 2 })).toMatchObject({
      customer_name: 'Test User',
      party_size: 2,
    });
  });
});

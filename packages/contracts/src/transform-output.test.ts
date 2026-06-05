import { describe, expect, it } from 'vitest';
import { buildTransformOutput } from './transform-output.js';

describe('buildTransformOutput', () => {
  it('passes through and normalizes arbitrary fields', () => {
    expect(
      buildTransformOutput({
        first_name: '  alice  ',
        count: '4',
        active: true,
        tags: [' a ', 'b'],
      })
    ).toEqual({
      first_name: 'alice',
      count: 4,
      active: true,
      tags: ['a', 'b'],
    });
  });

  it('applies uppercase aliases from config', () => {
    expect(
      buildTransformOutput(
        { customer_name: '  alice  ', party_size: 4 },
        { uppercaseAliases: { customer_name: 'formatted_name' } }
      )
    ).toEqual({
      customer_name: 'alice',
      formatted_name: 'ALICE',
      party_size: 4,
    });
  });

  it('skips internal keys and invalid numeric strings', () => {
    expect(
      buildTransformOutput({
        customer_name: 'Eve',
        party_size: 'n/a',
        _webhook: { method: 'POST' },
      })
    ).toEqual({
      customer_name: 'Eve',
      party_size: 'n/a',
    });
  });
});

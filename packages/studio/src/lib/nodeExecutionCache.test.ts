import { describe, expect, it } from 'vitest';
import {
  extractSuccessfulOutputs,
  removeNodeFromExecutionCache,
} from './nodeExecutionCache';

describe('nodeExecutionCache', () => {
  it('extracts only successful outputs', () => {
    const cache = {
      node_a: { status: 'success' as const, output: { name: 'Alice' } },
      node_b: { status: 'error' as const, error: { code: 'X', message: 'fail', retryable: false } },
      node_c: { status: 'success' as const, output: { count: 3 } },
    };

    expect(extractSuccessfulOutputs(cache)).toEqual({
      node_a: { name: 'Alice' },
      node_c: { count: 3 },
    });
  });

  it('removes a node entry without mutating the original cache', () => {
    const cache = {
      node_a: { status: 'success' as const, output: { ok: true } },
      node_b: { status: 'success' as const, output: { ok: true } },
    };

    const next = removeNodeFromExecutionCache(cache, 'node_a');
    expect(next).toEqual({
      node_b: { status: 'success', output: { ok: true } },
    });
    expect(cache.node_a).toBeDefined();
  });
});

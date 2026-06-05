import { describe, expect, it } from 'vitest';
import { InMemoryRateLimiter } from './InMemoryRateLimiter.js';

describe('InMemoryRateLimiter', () => {
  it('blocks requests above the configured limit', async () => {
    const limiter = new InMemoryRateLimiter({ defaultLimit: 2, defaultWindowMs: 60_000 });
    expect((await limiter.check('burst-test')).allowed).toBe(true);
    expect((await limiter.check('burst-test')).allowed).toBe(true);
    const blocked = await limiter.check('burst-test');
    expect(blocked.allowed).toBe(false);
  });
});

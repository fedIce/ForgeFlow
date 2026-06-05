import { describe, expect, it } from 'vitest';
import { RedisKeys, RedisTTL } from '../src/redis-keys.js';

describe('RedisKeys', () => {
  it('generates namespaced run context keys', () => {
    expect(RedisKeys.runContext('run-123')).toBe('ff:run:run-123:context');
  });

  it('generates idempotency keys scoped to tenant', () => {
    expect(RedisKeys.idempotency('tenant-1', 'key-abc')).toBe('ff:idempotency:tenant-1:key-abc');
  });

  it('defines TTL values for all runtime keys', () => {
    expect(RedisTTL.runContext).toBeGreaterThan(0);
    expect(RedisTTL.idempotency).toBeGreaterThan(RedisTTL.runContext);
  });
});

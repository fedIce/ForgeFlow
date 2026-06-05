import type { Redis } from 'ioredis';
import type { RateLimitResult, RateLimiter } from './InMemoryRateLimiter.js';

export class RedisRateLimiter implements RateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly defaultLimit = 120,
    private readonly defaultWindowMs = 60_000
  ) {}

  async check(key: string, limit?: number, windowMs?: number): Promise<RateLimitResult> {
    const max = limit ?? this.defaultLimit;
    const window = windowMs ?? this.defaultWindowMs;
    const redisKey = `ff:ingress:rate:${key}`;
    const now = Date.now();
    const windowStart = now - window;

    const pipeline = this.redis.multi();
    pipeline.zremrangebyscore(redisKey, 0, windowStart);
    pipeline.zadd(redisKey, now, `${now}:${Math.random()}`);
    pipeline.zcard(redisKey);
    pipeline.pexpire(redisKey, window);
    const results = await pipeline.exec();

    const count = Number(results?.[2]?.[1] ?? 0);
    if (count > max) {
      return { allowed: false, remaining: 0, retryAfterMs: window };
    }

    return { allowed: true, remaining: Math.max(0, max - count) };
  }
}

export class FallbackRateLimiter implements RateLimiter {
  constructor(
    private readonly primary: RateLimiter,
    private readonly fallback: RateLimiter
  ) {}

  async check(key: string, limit?: number, windowMs?: number): Promise<RateLimitResult> {
    try {
      return await this.primary.check(key, limit, windowMs);
    } catch {
      return this.fallback.check(key, limit, windowMs);
    }
  }
}

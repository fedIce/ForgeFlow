import {
  FallbackRateLimiter,
  InMemoryRateLimiter,
  RedisRateLimiter,
  type RateLimiter,
} from '@flowforge/ingress';
import { createRedisClient } from '@flowforge/storage';

export function createIngressRateLimiter(): RateLimiter {
  const memory = new InMemoryRateLimiter({
    defaultLimit: Number(process.env.INGRESS_RATE_LIMIT ?? 120),
    defaultWindowMs: Number(process.env.INGRESS_RATE_WINDOW_MS ?? 60_000),
  });

  if (process.env.INGRESS_RATE_LIMITER === 'memory') {
    return memory;
  }

  try {
    const redis = createRedisClient();
    const redisLimiter = new RedisRateLimiter(
      redis,
      Number(process.env.INGRESS_RATE_LIMIT ?? 120),
      Number(process.env.INGRESS_RATE_WINDOW_MS ?? 60_000)
    );
    return new FallbackRateLimiter(redisLimiter, memory);
  } catch {
    return memory;
  }
}

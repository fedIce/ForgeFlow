export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs?: number;
}

export interface RateLimiter {
  check(key: string, limit?: number, windowMs?: number): Promise<RateLimitResult>;
}

export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private readonly defaultLimit: number;
  private readonly defaultWindowMs: number;

  constructor(options?: { defaultLimit?: number; defaultWindowMs?: number }) {
    this.defaultLimit = options?.defaultLimit ?? 60;
    this.defaultWindowMs = options?.defaultWindowMs ?? 60_000;
  }

  async check(key: string, limit?: number, windowMs?: number): Promise<RateLimitResult> {
    const max = limit ?? this.defaultLimit;
    const window = windowMs ?? this.defaultWindowMs;
    const now = Date.now();
    const bucket = this.buckets.get(key);

    if (!bucket || now >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + window });
      return { allowed: true, remaining: max - 1 };
    }

    if (bucket.count >= max) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: bucket.resetAt - now,
      };
    }

    bucket.count += 1;
    return { allowed: true, remaining: max - bucket.count };
  }
}

export function rateLimitKey(parts: Array<string | undefined | null>): string {
  return parts.filter(Boolean).join(':');
}

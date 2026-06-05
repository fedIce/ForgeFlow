/**
 * Redis key namespace for Layer 1 runtime state.
 * All keys are ephemeral; durable history lives in PostgreSQL.
 */
export const RedisKeys = {
  /** Active run context map: node outputs and global state */
  runContext: (runId: string) => `ff:run:${runId}:context`,

  /** Ready queue for pending node executions */
  runQueue: (runId: string) => `ff:run:${runId}:queue`,

  /** In-progress node tracking set */
  runInProgress: (runId: string) => `ff:run:${runId}:in_progress`,

  /** Completed nodes set for join/fan-in detection */
  runCompleted: (runId: string) => `ff:run:${runId}:completed`,

  /** Telemetry event buffer (list) flushed to PostgreSQL */
  telemetryBuffer: (runId: string) => `ff:run:${runId}:telemetry`,

  /** Run metadata snapshot */
  runMeta: (runId: string) => `ff:run:${runId}:meta`,

  /** Idempotency cache (short TTL backup to PostgreSQL) */
  idempotency: (tenantId: string, key: string) => `ff:idempotency:${tenantId}:${key}`,
} as const;

/** Default TTLs in seconds */
export const RedisTTL = {
  runContext: 86400,      // 24 hours
  runQueue: 86400,
  runInProgress: 86400,
  runCompleted: 86400,
  telemetryBuffer: 86400,
  runMeta: 86400,
  idempotency: 604800,    // 7 days
} as const;

export const RedisKeyPrefix = 'ff:' as const;

import { Redis } from 'ioredis';
import type { RuntimeContextStore, TelemetryEvent } from '@flowforge/contracts';
import { RedisKeys, RedisTTL } from './redis-keys.js';

export interface RedisConfig {
  url?: string;
  host?: string;
  port?: number;
}

export function createRedisClient(config: RedisConfig = {}): Redis {
  const url = config.url ?? process.env.REDIS_URL ?? 'redis://localhost:6379';
  return new Redis(url, { maxRetriesPerRequest: 3, ...config });
}

export class RedisRuntimeContextStore implements RuntimeContextStore {
  constructor(private readonly redis: Redis) {}

  async getContext(runId: string): Promise<Record<string, unknown>> {
    const raw = await this.redis.get(RedisKeys.runContext(runId));
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, unknown>;
  }

  async setContext(runId: string, context: Record<string, unknown>): Promise<void> {
    const key = RedisKeys.runContext(runId);
    await this.redis.set(key, JSON.stringify(context), 'EX', RedisTTL.runContext);
  }

  async appendNodeOutput(
    runId: string,
    nodeId: string,
    output: Record<string, unknown>
  ): Promise<void> {
    const context = await this.getContext(runId);
    const nodeOutputs = (context.nodeOutputs as Record<string, unknown>) ?? {};
    nodeOutputs[nodeId] = { output, status: 'success' };
    context.nodeOutputs = nodeOutputs;
    await this.setContext(runId, context);

    await this.redis.sadd(RedisKeys.runCompleted(runId), nodeId);
    await this.redis.expire(RedisKeys.runCompleted(runId), RedisTTL.runCompleted);
  }

  async recordNodeError(
    runId: string,
    nodeId: string,
    error: Record<string, unknown>
  ): Promise<void> {
    const context = await this.getContext(runId);
    const nodeOutputs = (context.nodeOutputs as Record<string, unknown>) ?? {};
    nodeOutputs[nodeId] = { error, status: 'error' };
    context.nodeOutputs = nodeOutputs;
    await this.setContext(runId, context);

    await this.redis.sadd(RedisKeys.runCompleted(runId), nodeId);
    await this.redis.expire(RedisKeys.runCompleted(runId), RedisTTL.runCompleted);
  }

  async pushQueue(runId: string, nodeIds: string[]): Promise<void> {
    if (nodeIds.length === 0) return;
    const key = RedisKeys.runQueue(runId);
    await this.redis.rpush(key, ...nodeIds);
    await this.redis.expire(key, RedisTTL.runQueue);
  }

  async popQueue(runId: string): Promise<string | null> {
    const nodeId = await this.redis.lpop(RedisKeys.runQueue(runId));
    return nodeId;
  }

  async getQueueLength(runId: string): Promise<number> {
    return this.redis.llen(RedisKeys.runQueue(runId));
  }

  async isNodeCompleted(runId: string, nodeId: string): Promise<boolean> {
    const result = await this.redis.sismember(RedisKeys.runCompleted(runId), nodeId);
    return result === 1;
  }

  async getCompletedNodes(runId: string): Promise<Set<string>> {
    const members = await this.redis.smembers(RedisKeys.runCompleted(runId));
    return new Set(members);
  }

  async pushTelemetry(event: TelemetryEvent): Promise<void> {
    const key = RedisKeys.telemetryBuffer(event.runId);
    await this.redis.rpush(key, JSON.stringify(event));
    await this.redis.expire(key, RedisTTL.telemetryBuffer);
  }

  async getTelemetryBuffer(runId: string): Promise<TelemetryEvent[]> {
    const items = await this.redis.lrange(RedisKeys.telemetryBuffer(runId), 0, -1);
    return items.map((item: string) => JSON.parse(item) as TelemetryEvent);
  }

  async clearTelemetryBuffer(runId: string): Promise<void> {
    await this.redis.del(RedisKeys.telemetryBuffer(runId));
  }

  async setIdempotencyCache(
    tenantId: string,
    idempotencyKey: string,
    runId: string
  ): Promise<void> {
    const key = RedisKeys.idempotency(tenantId, idempotencyKey);
    await this.redis.set(key, runId, 'EX', RedisTTL.idempotency, 'NX');
  }

  async getIdempotencyCache(tenantId: string, idempotencyKey: string): Promise<string | null> {
    return this.redis.get(RedisKeys.idempotency(tenantId, idempotencyKey));
  }
}

export class InMemoryRuntimeContextStore implements RuntimeContextStore {
  private readonly contexts = new Map<string, Record<string, unknown>>();
  private readonly telemetry = new Map<string, TelemetryEvent[]>();
  readonly completed = new Map<string, Set<string>>();
  readonly queues = new Map<string, string[]>();

  async getContext(runId: string): Promise<Record<string, unknown>> {
    return { ...(this.contexts.get(runId) ?? {}) };
  }

  async setContext(runId: string, context: Record<string, unknown>): Promise<void> {
    this.contexts.set(runId, { ...context });
  }

  async appendNodeOutput(
    runId: string,
    nodeId: string,
    output: Record<string, unknown>
  ): Promise<void> {
    const context = await this.getContext(runId);
    const nodeOutputs = (context.nodeOutputs as Record<string, unknown>) ?? {};
    nodeOutputs[nodeId] = { output, status: 'success' };
    context.nodeOutputs = nodeOutputs;
    await this.setContext(runId, context);

    const completed = this.completed.get(runId) ?? new Set();
    completed.add(nodeId);
    this.completed.set(runId, completed);
  }

  async pushTelemetry(event: TelemetryEvent): Promise<void> {
    const buf = this.telemetry.get(event.runId) ?? [];
    buf.push(event);
    this.telemetry.set(event.runId, buf);
  }

  async getTelemetryBuffer(runId: string): Promise<TelemetryEvent[]> {
    return [...(this.telemetry.get(runId) ?? [])];
  }

  async clearTelemetryBuffer(runId: string): Promise<void> {
    this.telemetry.delete(runId);
  }

  pushQueueSync(runId: string, nodeIds: string[]): void {
    const queue = this.queues.get(runId) ?? [];
    queue.push(...nodeIds);
    this.queues.set(runId, queue);
  }

  popQueueSync(runId: string): string | null {
    const queue = this.queues.get(runId) ?? [];
    return queue.shift() ?? null;
  }

  isNodeCompletedSync(runId: string, nodeId: string): boolean {
    return this.completed.get(runId)?.has(nodeId) ?? false;
  }

  getCompletedNodesSync(runId: string): Set<string> {
    return new Set(this.completed.get(runId) ?? []);
  }
}

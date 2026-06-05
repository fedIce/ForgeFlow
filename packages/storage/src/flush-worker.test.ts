import { describe, expect, it } from 'vitest';
import { TelemetryFlushWorker, createTelemetryEvent, InMemoryRuntimeContextStore, InMemoryRunHistoryStore } from '../src/index.js';

describe('TelemetryFlushWorker', () => {
  it('flushes step and run telemetry to durable history', async () => {
    const runtimeStore = new InMemoryRuntimeContextStore();
    const historyStore = new InMemoryRunHistoryStore();
    const flushWorker = new TelemetryFlushWorker(runtimeStore, historyStore);

    const runId = 'run-flush-001';
    const tenantId = '660e8400-e29b-41d4-a716-446655440000';

    await historyStore.createRun({
      runId,
      tenantId,
      workflowId: '11111111-1111-1111-1111-111111111111',
      workflowVersionId: 'version-001',
      status: 'running',
      entrypointNodeId: 'node_trigger_1',
      idempotencyKey: 'flush-test',
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      startedAt: new Date().toISOString(),
    });

    await runtimeStore.pushTelemetry(
      createTelemetryEvent('step.completed', runId, tenantId, {
        stepId: 'step-001',
        nodeId: 'node_action_1',
        nodeType: 'action.test',
        attempt: 1,
        output: { ok: true },
        startedAt: new Date().toISOString(),
        durationMs: 42,
      })
    );

    await runtimeStore.pushTelemetry(
      createTelemetryEvent('run.completed', runId, tenantId, {
        completedNodes: ['node_trigger_1', 'node_action_1'],
      })
    );

    await flushWorker.flushRun(runId);

    expect(historyStore.steps).toHaveLength(1);
    expect(historyStore.steps[0]?.status).toBe('success');
    expect(historyStore.runs.get(runId)?.status).toBe('completed');
    expect(await runtimeStore.getTelemetryBuffer(runId)).toHaveLength(0);
  });
});

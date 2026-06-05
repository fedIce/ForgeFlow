import { describe, expect, it } from 'vitest';
import {
  ExecutionEngine,
  MockNodeExecutor,
  DuplicateEventError,
} from '../src/execution-engine.js';
import {
  InMemoryWorkflowStore,
  InMemoryRunHistoryStore,
  InMemoryRuntimeContextStore,
  TelemetryFlushWorker,
} from '@flowforge/storage';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import branchWorkflow from '../../contracts/fixtures/branch-workflow.json' with { type: 'json' };
import fanoutWorkflow from '../../contracts/fixtures/fanout-workflow.json' with { type: 'json' };
import type { NormalizedEventEnvelope, WorkflowScript, NodeExecutionInput } from '@flowforge/contracts';

const TENANT_ID = '660e8400-e29b-41d4-a716-446655440000';

function createEngine(script: WorkflowScript, executor?: MockNodeExecutor) {
  const workflowStore = new InMemoryWorkflowStore();
  const historyStore = new InMemoryRunHistoryStore();
  const runtimeStore = new InMemoryRuntimeContextStore();
  const nodeExecutor = executor ?? new MockNodeExecutor();
  const versionId = 'version-001';

  workflowStore.register(TENANT_ID, script.id, versionId, script);

  const flushWorker = new TelemetryFlushWorker(runtimeStore, historyStore);

  const engine = new ExecutionEngine({
    workflowStore,
    historyStore,
    runtimeStore,
    nodeExecutor,
    flushWorker,
  });

  return { engine, historyStore, runtimeStore };
}

function createEnvelope(
  workflowId: string,
  entrypointNodeId: string,
  payload: Record<string, unknown>,
  idempotencyKey = 'evt-001'
): NormalizedEventEnvelope {
  return {
    schemaVersion: '1.0.0',
    eventId: crypto.randomUUID(),
    idempotencyKey,
    tenantId: TENANT_ID,
    workflowId,
    entrypointNodeId,
    channel: 'webhook',
    payload,
    receivedAt: new Date().toISOString(),
  };
}

describe('ExecutionEngine', () => {
  it('executes linear workflow end-to-end', async () => {
    const script = linearWorkflow as WorkflowScript;
    const { engine, historyStore } = createEngine(script);

    const result = await engine.execute(
      createEnvelope(script.id, 'node_trigger_1', {
        customer_name: 'Bob',
        party_size: 2,
      })
    );

    expect(result.status).toBe('completed');
    expect(result.completedNodes).toContain('node_notify_1');
    expect(historyStore.steps.length).toBeGreaterThan(0);

    const transformStep = historyStore.steps.find((s) => s.nodeId === 'node_action_1');
    expect(transformStep?.output).toEqual({
      customer_name: 'Bob',
      formatted_name: 'BOB',
      party_size: 2,
    });

    const notifyStep = historyStore.steps.find((s) => s.nodeId === 'node_notify_1');
    expect(notifyStep?.output?.message).toBe('New booking for BOB');
  });

  it('routes to error branch when node fails', async () => {
    const script = branchWorkflow as WorkflowScript;
    const executor = new MockNodeExecutor();
    executor.register('action.validate', async () => ({
      status: 'error',
      error: { code: 'VALIDATION_FAILED', message: 'Invalid amount' },
    }));

    const { engine } = createEngine(script, executor);

    const result = await engine.execute(
      createEnvelope(script.id, 'node_trigger_1', { amount: -1 })
    );

    expect(result.status).toBe('completed');
    expect(result.completedNodes).toContain('node_error_1');
    expect(result.completedNodes).not.toContain('node_success_1');
  });

  it('executes fanout workflow with join node', async () => {
    const script = fanoutWorkflow as WorkflowScript;
    const { engine } = createEngine(script);

    const result = await engine.execute(
      createEnvelope(script.id, 'node_trigger_1', { event_type: 'signup' })
    );

    expect(result.status).toBe('completed');
    expect(result.completedNodes).toContain('node_aggregate_1');
  });

  it('rejects duplicate idempotency keys', async () => {
    const script = linearWorkflow as WorkflowScript;
    const { engine } = createEngine(script);

    const envelope = createEnvelope(script.id, 'node_trigger_1', { customer_name: 'Eve' }, 'dup-key');

    await engine.execute(envelope);

    await expect(engine.execute({ ...envelope, eventId: crypto.randomUUID() })).rejects.toThrow(
      DuplicateEventError
    );
  });

  it('passes trigger body_text to ai_agent.tools with promptSource fromInput', async () => {
    const workflowId = crypto.randomUUID();
    const script = {
      schemaVersion: '1.0.0' as const,
      id: workflowId,
      name: 'Agent Voice',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_trigger_1', type: 'trigger.voice.twilio', config: {} },
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: {
            promptSource: 'fromInput',
            sessionId: '{{node_trigger_1.output.provider_event_id}}',
          },
        },
      ],
      edges: [
        {
          id: 'edge_1',
          sourceNode: 'node_trigger_1',
          sourceHandle: 'onSuccess',
          targetNode: 'node_ai_1',
        },
      ],
    } as WorkflowScript;

    const executor = new MockNodeExecutor();
    let capturedPrompt = '';
    executor.register('ai_agent.tools', async (input) => {
      capturedPrompt = String(input.inputContext.body_text ?? input.inputContext.prompt ?? '');
      return {
        status: 'success',
        output: { text: 'Reply', sessionId: 'sess', toolCalls: [], iterations: 1 },
      };
    });

    const { engine } = createEngine(script, executor);
    const result = await engine.execute(
      createEnvelope(script.id, 'node_trigger_1', {
        body_text: 'Table for two at seven',
        provider_event_id: 'CA-test-1',
      })
    );

    expect(result.status).toBe('completed');
    expect(capturedPrompt).toBe('Table for two at seven');
  });

  it('retries failing nodes per retry policy', async () => {
    const script = branchWorkflow as WorkflowScript;
    let attempts = 0;
    const executor = new MockNodeExecutor();

    executor.register('action.validate', async (_input: NodeExecutionInput) => {
      attempts++;
      if (attempts < 2) {
        return {
          status: 'error',
          error: { code: 'TRANSIENT', message: 'Retry me', retryable: true },
        };
      }
      return { status: 'success', output: { order_id: 'ORD-123' } };
    });

    const { engine } = createEngine(script, executor);

    const result = await engine.execute(
      createEnvelope(script.id, 'node_trigger_1', { amount: 100 })
    );

    expect(result.status).toBe('completed');
    expect(attempts).toBe(2);
    expect(result.completedNodes).toContain('node_success_1');
  });
});

describe('Load sanity', () => {
  it('handles concurrent workflow runs', async () => {
    const script = linearWorkflow as WorkflowScript;

    const runs = Array.from({ length: 20 }, (_, i) => {
      const { engine } = createEngine(script);
      return engine.execute(
        createEnvelope(
          script.id,
          'node_trigger_1',
          { customer_name: `User${i}`, party_size: 2 },
          `load-${i}`
        )
      );
    });

    const results = await Promise.all(runs);
    const failures = results.filter((r) => r.status !== 'completed');
    expect(failures, JSON.stringify(failures)).toHaveLength(0);
    expect(results.every((r) => r.status === 'completed')).toBe(true);
  });
});

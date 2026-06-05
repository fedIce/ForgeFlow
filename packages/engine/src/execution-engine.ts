import { randomUUID } from 'node:crypto';
import {
  contractValidator,
  validateWorkflowGraphIntegrity,
  buildTransformOutput,
  type NormalizedEventEnvelope,
  type NodeExecutionInput,
  type NodeExecutionOutput,
  type NodeExecutor,
  type RunHistoryStore,
  type RuntimeContextStore,
  type WorkflowScript,
  type WorkflowStore,
  type ErrorEnvelope,
} from '@flowforge/contracts';
import {
  createTelemetryEvent,
  TelemetryFlushWorker,
  type InMemoryRuntimeContextStore,
} from '@flowforge/storage';
import { buildExecutionContext, buildExecutionContextForNode, extractUpstreamOutputs, prepareNodeExecutionFields, TokenHydrationResolver } from './token-resolver.js';
import { buildGraphIndex, computeBackoff, DagScheduler, sleep } from './scheduler.js';

export interface ExecutionEngineConfig {
  workflowStore: WorkflowStore;
  runtimeStore: RuntimeContextStore;
  historyStore: RunHistoryStore;
  nodeExecutor: NodeExecutor;
  flushWorker?: TelemetryFlushWorker;
  tokenResolver?: TokenHydrationResolver;
}

export interface ExecutionResult {
  runId: string;
  status: 'completed' | 'failed';
  error?: ErrorEnvelope;
  completedNodes: string[];
}

export class DuplicateEventError extends Error {
  constructor(public readonly existingRunId: string) {
    super(`Duplicate idempotency key; existing run: ${existingRunId}`);
    this.name = 'DuplicateEventError';
  }
}

export class ExecutionEngine {
  private readonly tokenResolver: TokenHydrationResolver;
  private readonly flushWorker: TelemetryFlushWorker;

  constructor(private readonly config: ExecutionEngineConfig) {
    this.tokenResolver =
      config.tokenResolver ??
      new TokenHydrationResolver({ missingKeyMode: 'fail' });
    this.flushWorker =
      config.flushWorker ??
      new TelemetryFlushWorker(config.runtimeStore, config.historyStore);
  }

  async execute(envelope: NormalizedEventEnvelope): Promise<ExecutionResult> {
    contractValidator.validateIngressEnvelope(envelope);

    const existingRunId = await this.checkIdempotency(envelope);
    if (existingRunId) {
      throw new DuplicateEventError(existingRunId);
    }

    const { versionId, script } = await this.resolveWorkflow(envelope);
    contractValidator.validateWorkflowScript(script);
    validateWorkflowGraphIntegrity(script);

    const runId = randomUUID();
    const startedAt = new Date().toISOString();

    await this.config.historyStore.createRun({
      runId,
      tenantId: envelope.tenantId,
      workflowId: envelope.workflowId,
      workflowVersionId: versionId,
      status: 'running',
      entrypointNodeId: envelope.entrypointNodeId,
      idempotencyKey: envelope.idempotencyKey,
      eventId: envelope.eventId,
      startedAt,
    });

    await this.config.historyStore.registerIdempotency(
      envelope.tenantId,
      envelope.idempotencyKey,
      runId
    );

    await this.emitTelemetry('run.started', runId, envelope.tenantId, {
      workflowId: envelope.workflowId,
      entrypointNodeId: envelope.entrypointNodeId,
    });

    const nodeOutputs: Record<
      string,
      { output?: Record<string, unknown>; error?: Record<string, unknown>; status: string }
    > = {};

    await this.config.runtimeStore.setContext(
      runId,
      buildExecutionContext(envelope.entrypointNodeId, envelope.payload, nodeOutputs)
    );

    const scheduler = new DagScheduler(script, envelope.entrypointNodeId);
    const graph = buildGraphIndex(script);
    let runError: ErrorEnvelope | undefined;

    try {
      await this.executeTriggerNode(
        runId,
        envelope,
        script,
        scheduler,
        nodeOutputs
      );

      while (scheduler.hasWork() || !scheduler.isComplete()) {
        const nodeId = scheduler.popReady();
        if (!nodeId) {
          if (scheduler.isComplete()) break;
          throw new Error('Scheduler deadlock: pending nodes with unmet dependencies');
        }

        const node = scheduler.getNode(nodeId);
        if (!node) continue;

        const result = await this.executeNodeWithRetry(
          runId,
          envelope,
          node,
          nodeOutputs,
          graph,
          script
        );

        if (result.status === 'success') {
          scheduler.markCompleted(nodeId, 'success');
          const nextNodes = scheduler.scheduleNext('onSuccess', nodeId);
          this.pushQueueIfMemory(runId, nextNodes);
        } else if (result.status === 'error') {
          scheduler.markCompleted(nodeId, 'error');
          const nextNodes = scheduler.scheduleNext('onError', nodeId);
          if (nextNodes.length === 0) {
            runError = result.error ?? {
              code: 'NODE_EXECUTION_FAILED',
              message: `Node ${nodeId} failed with no error branch`,
            };
            break;
          }
          this.pushQueueIfMemory(runId, nextNodes);
        } else {
          scheduler.markCompleted(nodeId, 'success');
        }
      }
    } catch (err) {
      runError = this.toErrorEnvelope(err);
    }

    const completedNodes = [...scheduler.getCompletedNodes()];
    const status = runError ? 'failed' : 'completed';

    await this.emitTelemetry(
      runError ? 'run.failed' : 'run.completed',
      runId,
      envelope.tenantId,
      { completedNodes, error: runError }
    );

    await this.flushWorker.flushRun(runId);

    return { runId, status, error: runError, completedNodes };
  }

  private async executeTriggerNode(
    runId: string,
    envelope: NormalizedEventEnvelope,
    script: WorkflowScript,
    scheduler: DagScheduler,
    nodeOutputs: Record<string, { output?: Record<string, unknown>; status: string }>
  ): Promise<void> {
    const triggerNode = script.nodes.find((n) => n.id === envelope.entrypointNodeId);
    if (!triggerNode) return;

    nodeOutputs[envelope.entrypointNodeId] = {
      output: envelope.payload,
      status: 'success',
    };

    await this.config.runtimeStore.appendNodeOutput(
      runId,
      envelope.entrypointNodeId,
      envelope.payload
    );

    scheduler.markCompleted(envelope.entrypointNodeId, 'success');
    const nextNodes = scheduler.scheduleNext('onSuccess', envelope.entrypointNodeId);
    this.pushQueueIfMemory(runId, nextNodes);

    await this.emitTelemetry('step.completed', runId, envelope.tenantId, {
      stepId: randomUUID(),
      nodeId: envelope.entrypointNodeId,
      nodeType: triggerNode.type,
      attempt: 1,
      output: envelope.payload,
      startedAt: envelope.receivedAt,
      durationMs: 0,
    });
  }

  private async executeNodeWithRetry(
    runId: string,
    envelope: NormalizedEventEnvelope,
    node: import('@flowforge/contracts').WorkflowNode,
    nodeOutputs: Record<
      string,
      { output?: Record<string, unknown>; error?: Record<string, unknown>; status: string }
    >,
    graph: ReturnType<typeof buildGraphIndex>,
    script: WorkflowScript
  ): Promise<NodeExecutionOutput> {
    const retryPolicy = node.retryPolicy ?? { maxAttempts: 1, backoffMs: 0, backoffMultiplier: 1 };
    const maxAttempts = retryPolicy.maxAttempts ?? 1;
    let lastResult: NodeExecutionOutput = { status: 'error', error: { code: 'UNKNOWN', message: 'No attempts made' } };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) {
        await this.emitTelemetry('step.retrying', runId, envelope.tenantId, {
          nodeId: node.id,
          attempt,
        });
        await sleep(computeBackoff(attempt, retryPolicy.backoffMs ?? 0, retryPolicy.backoffMultiplier ?? 1));
      }

      const context = buildExecutionContextForNode(
        node.id,
        envelope.entrypointNodeId,
        envelope.payload,
        nodeOutputs,
        graph
      );

      const { config, inputContext } = prepareNodeExecutionFields(
        node,
        context,
        envelope.payload,
        this.tokenResolver
      );

      const execInput: NodeExecutionInput = {
        runId,
        nodeId: node.id,
        nodeType: node.type,
        tenantId: envelope.tenantId,
        attempt,
        config,
        inputContext,
        upstreamOutputs: extractUpstreamOutputs(context),
        workflowScript: script,
      };

      const startedAt = new Date().toISOString();
      await this.emitTelemetry('step.started', runId, envelope.tenantId, {
        nodeId: node.id,
        nodeType: node.type,
        attempt,
        inputContext,
        startedAt,
      });

      const startMs = Date.now();
      let result: NodeExecutionOutput;

      try {
        result = await this.config.nodeExecutor.execute(execInput);
      } catch (err) {
        result = {
          status: 'error',
          error: this.toErrorEnvelope(err),
        };
      }

      const durationMs = Date.now() - startMs;
      result.metrics = { ...result.metrics, durationMs, retryCount: attempt - 1 };

      if (result.status === 'success' && result.output) {
        nodeOutputs[node.id] = { output: result.output, status: 'success' };
        await this.config.runtimeStore.appendNodeOutput(runId, node.id, result.output);
        await this.config.runtimeStore.setContext(
          runId,
          buildExecutionContext(envelope.entrypointNodeId, envelope.payload, nodeOutputs)
        );

        await this.emitTelemetry('step.completed', runId, envelope.tenantId, {
          stepId: randomUUID(),
          nodeId: node.id,
          nodeType: node.type,
          attempt,
          inputContext,
          output: result.output,
          startedAt,
          durationMs,
        });

        return result;
      }

      lastResult = result;

      if (result.error && !result.error.retryable && attempt < maxAttempts) {
        break;
      }
    }

    nodeOutputs[node.id] = {
      error: lastResult.error ? { ...lastResult.error } : undefined,
      status: 'error',
    };

    await this.config.runtimeStore.setContext(
      runId,
      buildExecutionContext(envelope.entrypointNodeId, envelope.payload, nodeOutputs)
    );

    await this.emitTelemetry('step.failed', runId, envelope.tenantId, {
      stepId: randomUUID(),
      nodeId: node.id,
      nodeType: node.type,
      attempt: maxAttempts,
      error: lastResult.error,
      durationMs: lastResult.metrics?.durationMs,
    });

    return lastResult;
  }

  private async resolveWorkflow(
    envelope: NormalizedEventEnvelope
  ): Promise<{ versionId: string; script: WorkflowScript }> {
    if (envelope.workflowVersionId) {
      const version = await this.config.workflowStore.getVersion(
        envelope.tenantId,
        envelope.workflowVersionId
      );
      if (!version) throw new Error(`Workflow version ${envelope.workflowVersionId} not found`);
      return version;
    }

    const active = await this.config.workflowStore.getActiveVersion(
      envelope.tenantId,
      envelope.workflowId
    );
    if (!active) throw new Error(`No active workflow version for ${envelope.workflowId}`);
    return active;
  }

  private async checkIdempotency(envelope: NormalizedEventEnvelope): Promise<string | null> {
    return this.config.historyStore.checkIdempotency(
      envelope.tenantId,
      envelope.idempotencyKey
    );
  }

  private async emitTelemetry(
    eventType: import('@flowforge/contracts').TelemetryEvent['eventType'],
    runId: string,
    tenantId: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    await this.config.runtimeStore.pushTelemetry(
      createTelemetryEvent(eventType, runId, tenantId, payload)
    );
  }

  private pushQueueIfMemory(runId: string, nodeIds: string[]): void {
    const store = this.config.runtimeStore as InMemoryRuntimeContextStore;
    if (typeof store.pushQueueSync === 'function') {
      store.pushQueueSync(runId, nodeIds);
    }
  }

  private toErrorEnvelope(err: unknown): ErrorEnvelope {
    if (err instanceof Error) {
      return {
        code: err.name,
        message: err.message,
        retryable: false,
        stack: err.stack,
      };
    }
    return {
      code: 'UNKNOWN_ERROR',
      message: String(err),
      retryable: false,
    };
  }
}

export class MockNodeExecutor implements NodeExecutor {
  private readonly handlers = new Map<
    string,
    (input: NodeExecutionInput) => Promise<NodeExecutionOutput>
  >();

  register(
    nodeType: string,
    handler: (input: NodeExecutionInput) => Promise<NodeExecutionOutput>
  ): void {
    this.handlers.set(nodeType, handler);
  }

  async execute(input: NodeExecutionInput): Promise<NodeExecutionOutput> {
    const handler = this.handlers.get(input.nodeType);
    if (handler) return handler(input);

    if (input.nodeType === 'action.transform') {
      return {
        status: 'success',
        output: buildTransformOutput(input.inputContext, input.config),
      };
    }

    return {
      status: 'success',
      output: {
        ...input.inputContext,
        _executed: true,
        nodeType: input.nodeType,
      },
    };
  }
}

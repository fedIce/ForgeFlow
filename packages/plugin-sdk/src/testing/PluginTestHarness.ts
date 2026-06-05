import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import type { NormalizedEventEnvelope, WorkflowScript } from '@flowforge/contracts';
import { ExecutionEngine } from '@flowforge/engine';
import {
  InMemoryRunHistoryStore,
  InMemoryRuntimeContextStore,
  InMemoryWorkflowStore,
  TelemetryFlushWorker,
} from '@flowforge/storage';
import type { CompositeNodeExecutor } from '../runtime/CompositeNodeExecutor.js';
import type { PluginManifest } from '../types.js';
import { manifestValidator } from '../manifest/validator.js';

export interface PluginTestHarnessOptions {
  executor: CompositeNodeExecutor;
  tenantId?: string;
  fixturesDir?: string;
}

export interface HarnessRunResult {
  runId: string;
  status: 'completed' | 'failed';
  completedNodes: string[];
  steps: number;
}

export class PluginTestHarness {
  private readonly executor: CompositeNodeExecutor;
  private readonly tenantId: string;
  private readonly fixturesDir: string;

  constructor(options: PluginTestHarnessOptions) {
    this.executor = options.executor;
    this.tenantId = options.tenantId ?? '660e8400-e29b-41d4-a716-446655440000';
    this.fixturesDir =
      options.fixturesDir ??
      join(dirname(fileURLToPath(import.meta.url)), '../../../contracts/fixtures');
  }

  loadFixture(name: string): WorkflowScript {
    const path = join(this.fixturesDir, `${name}.json`);
    const script = JSON.parse(readFileSync(path, 'utf-8')) as WorkflowScript;
    return script;
  }

  validateManifest(manifestPath: string): PluginManifest {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as PluginManifest;
    if (!manifestValidator.isValid(manifest)) {
      throw new Error('Invalid plugin manifest');
    }
    return manifest;
  }

  async runFixture(
    fixtureName: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<HarnessRunResult> {
    const script = this.loadFixture(fixtureName);
    const workflowStore = new InMemoryWorkflowStore();
    const historyStore = new InMemoryRunHistoryStore();
    const runtimeStore = new InMemoryRuntimeContextStore();
    const versionId = 'test-version-001';

    workflowStore.register(this.tenantId, script.id, versionId, script);

    const engine = new ExecutionEngine({
      workflowStore,
      historyStore,
      runtimeStore,
      nodeExecutor: this.executor,
      flushWorker: new TelemetryFlushWorker(runtimeStore, historyStore),
    });

    const envelope: NormalizedEventEnvelope = {
      schemaVersion: '1.0.0',
      eventId: randomUUID(),
      idempotencyKey: idempotencyKey ?? `harness-${fixtureName}-${randomUUID()}`,
      tenantId: this.tenantId,
      workflowId: script.id,
      entrypointNodeId: script.entrypoints[0]!,
      channel: 'manual',
      payload,
      receivedAt: new Date().toISOString(),
    };

    const result = await engine.execute(envelope);

    return {
      runId: result.runId,
      status: result.status,
      completedNodes: result.completedNodes,
      steps: historyStore.steps.length,
    };
  }
}

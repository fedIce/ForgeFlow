import type { FlushWorker, RunHistoryStore, RuntimeContextStore, TelemetryEvent } from '@flowforge/contracts';
import { randomUUID } from 'node:crypto';

export class TelemetryFlushWorker implements FlushWorker {
  constructor(
    private readonly runtimeStore: RuntimeContextStore,
    private readonly historyStore: RunHistoryStore & {
      appendUsageEvent?: (
        tenantId: string,
        eventType: string,
        payload: Record<string, unknown>,
        runId?: string
      ) => Promise<void>;
    }
  ) {}

  async flushRun(runId: string): Promise<void> {
    const events = await this.runtimeStore.getTelemetryBuffer(runId);

    for (const event of events) {
      await this.persistEvent(event);
    }

    await this.runtimeStore.clearTelemetryBuffer(runId);
  }

  private async persistEvent(event: TelemetryEvent): Promise<void> {
    if (this.historyStore.appendUsageEvent) {
      await this.historyStore.appendUsageEvent(
        event.tenantId,
        event.eventType,
        event.payload,
        event.runId
      );
    }

    if (event.eventType === 'step.completed' || event.eventType === 'step.failed') {
      const payload = event.payload;
      await this.historyStore.appendStep({
        stepId: (payload.stepId as string) ?? randomUUID(),
        runId: event.runId,
        nodeId: payload.nodeId as string,
        nodeType: payload.nodeType as string,
        attempt: (payload.attempt as number) ?? 1,
        status: event.eventType === 'step.completed' ? 'success' : 'error',
        inputContext: payload.inputContext as Record<string, unknown> | undefined,
        output: payload.output as Record<string, unknown> | undefined,
        error: payload.error as import('@flowforge/contracts').ErrorEnvelope | undefined,
        startedAt: (payload.startedAt as string) ?? event.timestamp,
        completedAt: event.timestamp,
        durationMs: payload.durationMs as number | undefined,
      });
    }

    if (event.eventType === 'run.completed' || event.eventType === 'run.failed') {
      await this.historyStore.updateRun(event.runId, {
        status: event.eventType === 'run.completed' ? 'completed' : 'failed',
        completedAt: event.timestamp,
        error: event.payload.error as import('@flowforge/contracts').ErrorEnvelope | undefined,
      });
    }
  }
}

export function createTelemetryEvent(
  eventType: TelemetryEvent['eventType'],
  runId: string,
  tenantId: string,
  payload: Record<string, unknown> = {}
): TelemetryEvent {
  return {
    eventType,
    runId,
    tenantId,
    timestamp: new Date().toISOString(),
    payload,
  };
}

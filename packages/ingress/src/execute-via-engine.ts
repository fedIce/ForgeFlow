import { buildWebhookEnvelope, buildWidgetEnvelope } from './envelope/build-envelope.js';
import type { EngineExecutor, ExecuteViaEngineResult, RuntimeContextReader } from './types.js';

function extractNodeOutputsFromContext(
  context: Record<string, unknown>
): Record<string, unknown> | undefined {
  const nodeOutputs: Record<string, unknown> = {};

  const nested = context.nodeOutputs;
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    Object.assign(nodeOutputs, nested as Record<string, unknown>);
  }

  for (const [key, value] of Object.entries(context)) {
    if (key === 'trigger' || key === 'nodeOutputs') continue;
    if (value && typeof value === 'object' && 'status' in (value as object)) {
      nodeOutputs[key] = value;
    }
  }

  return Object.keys(nodeOutputs).length > 0 ? nodeOutputs : undefined;
}

export async function executeViaEngine(
  executor: EngineExecutor,
  input: Parameters<typeof buildWebhookEnvelope>[0],
  runtimeReader?: RuntimeContextReader
): Promise<ExecuteViaEngineResult> {
  const envelope = buildWebhookEnvelope(input);
  const result = await executor(envelope);
  let nodeOutputs: Record<string, unknown> | undefined;
  if (runtimeReader) {
    const context = await runtimeReader.getContext(result.runId);
    nodeOutputs = extractNodeOutputsFromContext(context);
  }
  return { runId: result.runId, status: result.status, nodeOutputs };
}

export async function executeWidgetViaEngine(
  executor: EngineExecutor,
  input: Parameters<typeof buildWidgetEnvelope>[0],
  runtimeReader?: RuntimeContextReader
): Promise<ExecuteViaEngineResult> {
  const envelope = buildWidgetEnvelope(input);
  const result = await executor(envelope);
  let nodeOutputs: Record<string, unknown> | undefined;
  if (runtimeReader) {
    const context = await runtimeReader.getContext(result.runId);
    nodeOutputs = extractNodeOutputsFromContext(context);
  }
  return { runId: result.runId, status: result.status, nodeOutputs };
}

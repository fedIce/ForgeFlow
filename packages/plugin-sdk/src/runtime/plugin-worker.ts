import { parentPort, workerData } from 'node:worker_threads';
import type { NodeExecutionInput, NodeExecutionOutput } from '@flowforge/contracts';

interface WorkerData {
  input: NodeExecutionInput;
  pluginId: string;
  tenantId: string;
  nodeId: string;
  maxOutputBytes: number;
}

const data = workerData as WorkerData;

async function run(): Promise<void> {
  const output: NodeExecutionOutput = {
    status: 'success',
    output: {
      ...data.input.inputContext,
      _worker: true,
      pluginId: data.pluginId,
    },
  };

  const serialized = JSON.stringify(output.output ?? {});
  if (serialized.length > data.maxOutputBytes) {
    parentPort?.postMessage({
      status: 'error',
      error: {
        code: 'OUTPUT_TOO_LARGE',
        message: `Output exceeds ${data.maxOutputBytes} bytes`,
        retryable: false,
      },
    } satisfies NodeExecutionOutput);
    return;
  }

  parentPort?.postMessage(output);
}

run().catch((err: Error) => {
  parentPort?.postMessage({
    status: 'error',
    error: {
      code: 'PLUGIN_CRASH',
      message: err.message,
      retryable: true,
      stack: err.stack,
    },
  } satisfies NodeExecutionOutput);
});

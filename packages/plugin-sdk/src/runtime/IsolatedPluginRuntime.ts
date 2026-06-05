import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type { NodeExecutionInput, NodeExecutionOutput } from '@flowforge/contracts';
import type {
  CredentialStore,
  IsolatedRuntimeOptions,
  PluginHandler,
  RegisteredPlugin,
  WebhookRegistry,
} from '../types.js';
import { DEFAULT_RUNTIME as DEFAULTS } from '../types.js';
import { createPluginContext } from './PluginContext.js';

const WORKER_BOOTSTRAP = fileURLToPath(new URL('./plugin-worker.js', import.meta.url));

export class IsolatedPluginRuntime {
  constructor(
    private readonly options: IsolatedRuntimeOptions = {},
    private readonly credentialStore?: CredentialStore,
    private readonly webhookRegistry?: WebhookRegistry
  ) {}

  async execute(
    plugin: RegisteredPlugin,
    input: NodeExecutionInput,
    handler?: PluginHandler
  ): Promise<NodeExecutionOutput> {
    const runtime = { ...DEFAULTS, ...plugin.manifest.runtime };
    const timeoutMs = runtime.timeoutMs ?? this.options.defaultTimeoutMs ?? DEFAULTS.timeoutMs;
    const maxOutputBytes =
      runtime.maxOutputBytes ?? this.options.defaultMaxOutputBytes ?? DEFAULTS.maxOutputBytes;

    if (runtime.isolation === 'inline' || !handler) {
      return this.executeInline(plugin, input, handler);
    }

    if (runtime.isolation === 'subprocess') {
      return this.executeInline(plugin, input, handler);
    }

    return this.executeInWorker(plugin, input, handler, timeoutMs, maxOutputBytes);
  }

  private async executeInline(
    plugin: RegisteredPlugin,
    input: NodeExecutionInput,
    handler?: PluginHandler
  ): Promise<NodeExecutionOutput> {
    const fn = handler ?? plugin.handler;
    const ctx = createPluginContext({
      tenantId: input.tenantId,
      pluginId: plugin.manifest.id,
      runId: input.runId,
      nodeId: input.nodeId,
      credentialStore: this.credentialStore,
      webhookRegistry: this.webhookRegistry,
    });

    try {
      const result = await fn(input, ctx);
      return this.enforceOutputLimit(result, plugin.manifest.runtime?.maxOutputBytes ?? DEFAULTS.maxOutputBytes);
    } catch (err) {
      return this.toErrorOutput(err);
    }
  }

  private async executeInWorker(
    plugin: RegisteredPlugin,
    input: NodeExecutionInput,
    handler: PluginHandler,
    timeoutMs: number,
    maxOutputBytes: number
  ): Promise<NodeExecutionOutput> {
    if (plugin.packageRoot) {
      return this.executeInline(plugin, input, handler);
    }

    return new Promise((resolve) => {
      const worker = new Worker(WORKER_BOOTSTRAP, {
        workerData: {
          input,
          pluginId: plugin.manifest.id,
          tenantId: input.tenantId,
          nodeId: input.nodeId,
          maxOutputBytes,
        },
      });

      const timer = setTimeout(() => {
        worker.terminate().catch(() => {});
        resolve({
          status: 'error',
          error: {
            code: 'PLUGIN_TIMEOUT',
            message: `Plugin ${plugin.manifest.id} exceeded timeout of ${timeoutMs}ms`,
            retryable: true,
          },
        });
      }, timeoutMs);

      worker.on('message', (msg: NodeExecutionOutput) => {
        clearTimeout(timer);
        resolve(this.enforceOutputLimit(msg, maxOutputBytes));
      });

      worker.on('error', (err) => {
        clearTimeout(timer);
        resolve({
          status: 'error',
          error: {
            code: 'PLUGIN_CRASH',
            message: err.message,
            retryable: true,
            stack: err.stack,
          },
        });
      });

      worker.on('exit', (code) => {
        if (code !== 0) {
          clearTimeout(timer);
          resolve({
            status: 'error',
            error: {
              code: 'PLUGIN_CRASH',
              message: `Worker exited with code ${code}`,
              retryable: true,
            },
          });
        }
      });
    });
  }

  private enforceOutputLimit(
    output: NodeExecutionOutput,
    maxBytes: number
  ): NodeExecutionOutput {
    if (output.output) {
      const serialized = JSON.stringify(output.output);
      if (serialized.length > maxBytes) {
        return {
          status: 'error',
          error: {
            code: 'OUTPUT_TOO_LARGE',
            message: `Plugin output exceeds max size of ${maxBytes} bytes`,
            retryable: false,
          },
        };
      }
    }
    return output;
  }

  private toErrorOutput(err: unknown): NodeExecutionOutput {
    if (err instanceof Error) {
      return {
        status: 'error',
        error: {
          code: err.name,
          message: err.message,
          retryable: false,
          stack: err.stack,
        },
      };
    }
    return {
      status: 'error',
      error: { code: 'UNKNOWN', message: String(err), retryable: false },
    };
  }
}

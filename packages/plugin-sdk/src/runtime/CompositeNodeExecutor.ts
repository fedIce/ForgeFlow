import type { NodeExecutor, NodeExecutionInput, NodeExecutionOutput } from '@flowforge/contracts';
import type { CredentialStore, WebhookRegistry } from '../types.js';
import { PluginRegistry } from '../registry/PluginRegistry.js';
import { IsolatedPluginRuntime } from './IsolatedPluginRuntime.js';

export interface CompositeNodeExecutorConfig {
  registry: PluginRegistry;
  credentialStore?: CredentialStore;
  webhookRegistry?: WebhookRegistry;
  useIsolation?: boolean;
}

export class CompositeNodeExecutor implements NodeExecutor {
  private readonly registry: PluginRegistry;
  private readonly runtime: IsolatedPluginRuntime;
  private readonly useIsolation: boolean;

  constructor(config: CompositeNodeExecutorConfig) {
    this.registry = config.registry;
    this.runtime = new IsolatedPluginRuntime({}, config.credentialStore, config.webhookRegistry);
    this.useIsolation = config.useIsolation ?? false;
  }

  async execute(input: NodeExecutionInput): Promise<NodeExecutionOutput> {
    const plugin = this.registry.get(input.nodeType);
    if (!plugin) {
      return {
        status: 'error',
        error: {
          code: 'PLUGIN_NOT_FOUND',
          message: `No handler registered for node type: ${input.nodeType}`,
          retryable: false,
        },
      };
    }

    const isolation = plugin.manifest.runtime?.isolation ?? 'inline';
    if (this.useIsolation && isolation === 'worker' && !plugin.packageRoot) {
      return this.runtime.execute(plugin, input);
    }

    return this.runtime.execute(plugin, input, plugin.handler);
  }
}

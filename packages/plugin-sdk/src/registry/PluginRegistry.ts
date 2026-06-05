import type {
  NodeExecutionInput,
  NodeExecutionOutput,
} from '@flowforge/contracts';
import type {
  PluginHandler,
  PluginManifest,
  RegisteredPlugin,
} from '../types.js';

export class PluginRegistry {
  private readonly plugins = new Map<string, RegisteredPlugin>();

  register(manifest: PluginManifest, handler: PluginHandler, packageRoot?: string): void {
    this.plugins.set(manifest.id, { manifest, handler, packageRoot });
  }

  registerPlugin(plugin: RegisteredPlugin): void {
    this.plugins.set(plugin.manifest.id, plugin);
  }

  get(nodeType: string): RegisteredPlugin | undefined {
    return this.plugins.get(nodeType);
  }

  has(nodeType: string): boolean {
    return this.plugins.has(nodeType);
  }

  list(): RegisteredPlugin[] {
    return [...this.plugins.values()];
  }

  listByCategory(category: PluginManifest['category']): RegisteredPlugin[] {
    return this.list().filter((p) => p.manifest.category === category);
  }

  mergeFrom(other: PluginRegistry): void {
    for (const plugin of other.list()) {
      this.registerPlugin(plugin);
    }
  }
}

export function createRegistryNodeExecutor(
  registry: PluginRegistry,
  executeHandler: (
    plugin: RegisteredPlugin,
    input: NodeExecutionInput
  ) => Promise<NodeExecutionOutput>
): { execute: (input: NodeExecutionInput) => Promise<NodeExecutionOutput> } {
  return {
    async execute(input: NodeExecutionInput): Promise<NodeExecutionOutput> {
      const plugin = registry.get(input.nodeType);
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
      return executeHandler(plugin, input);
    },
  };
}

import { PluginRegistry, type CredentialStore } from '@flowforge/plugin-sdk';
import { builtinPlugins } from './builtins.js';
import { setAgentRegistry } from './agent-handlers.js';

export function createBuiltinRegistry(credentialStore?: CredentialStore): PluginRegistry {
  const registry = new PluginRegistry();
  for (const plugin of builtinPlugins) {
    registry.register(plugin.manifest, plugin.handler);
  }
  setAgentRegistry(registry, credentialStore);
  return registry;
}

export * from './builtins.js';

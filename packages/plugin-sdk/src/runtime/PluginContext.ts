import type { CredentialStore, PluginContext, PluginCredential, PluginLogger, WebhookRegistry } from '../types.js';

export function createPluginContext(options: {
  tenantId: string;
  pluginId: string;
  runId: string;
  nodeId: string;
  credentialStore?: CredentialStore;
  webhookRegistry?: WebhookRegistry;
  logger?: PluginLogger;
}): PluginContext {
  const log: PluginLogger = options.logger ?? {
    info: () => {},
    warn: () => {},
    error: () => {},
  };

  return {
    tenantId: options.tenantId,
    pluginId: options.pluginId,
    runId: options.runId,
    nodeId: options.nodeId,
    log,
    credentials: {
      async get(ref: string) {
        if (!options.credentialStore) return null;
        return options.credentialStore.get(options.tenantId, options.pluginId, ref);
      },
      async getForPlugin(pluginId: string, ref: string) {
        if (!options.credentialStore) return null;
        return options.credentialStore.get(options.tenantId, pluginId, ref);
      },
      async setForPlugin(pluginId: string, ref: string, credential: PluginCredential) {
        if (!options.credentialStore) {
          throw new Error('Credential store not configured');
        }
        await options.credentialStore.set(options.tenantId, pluginId, ref, credential);
      },
    },
    webhooks: {
      async register(path: string, methods?: string[]) {
        if (!options.webhookRegistry) {
          throw new Error('Webhook registry not configured');
        }
        return options.webhookRegistry.register(
          options.tenantId,
          options.pluginId,
          path,
          methods ?? ['POST']
        );
      },
    },
  };
}

export function createConsoleLogger(prefix: string): PluginLogger {
  return {
    info(message, meta) {
      console.log(`[${prefix}] INFO: ${message}`, meta ?? '');
    },
    warn(message, meta) {
      console.warn(`[${prefix}] WARN: ${message}`, meta ?? '');
    },
    error(message, meta) {
      console.error(`[${prefix}] ERROR: ${message}`, meta ?? '');
    },
  };
}

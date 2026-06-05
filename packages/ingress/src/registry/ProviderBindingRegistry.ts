import type { ProviderBindingRecord, ResolvedProviderTarget } from '../providers/types.js';

export interface ProviderBindingRegistry {
  upsertBinding(
    binding: Omit<ProviderBindingRecord, 'createdAt'> & { createdAt?: string }
  ): Promise<ProviderBindingRecord>;
  resolveByResource(provider: string, resourceId: string): Promise<ResolvedProviderTarget | null>;
  listByWorkflow(tenantId: string, workflowId: string): Promise<ProviderBindingRecord[]>;
  removeByWorkflow(tenantId: string, workflowId: string): Promise<void>;
  syncProviderBindings(input: {
    tenantId: string;
    workflowId: string;
    bindings: Array<{
      provider: string;
      resourceId: string;
      ingressChannelId: string;
      entrypointNodeId: string;
      credentialRef?: string | null;
      webhookSecretRef?: string | null;
    }>;
  }): Promise<ProviderBindingRecord[]>;
}

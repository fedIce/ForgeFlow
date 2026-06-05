import { randomUUID } from 'node:crypto';
import type { ChannelRegistry } from './ChannelRegistry.js';
import type { ProviderBindingRecord, ResolvedProviderTarget } from '../providers/types.js';
import type { ProviderBindingRegistry } from './ProviderBindingRegistry.js';

export class InMemoryProviderBindingRegistry implements ProviderBindingRegistry {
  private readonly bindings = new Map<string, ProviderBindingRecord>();
  private readonly resourceIndex = new Map<string, string>();

  constructor(private readonly channelRegistry: ChannelRegistry) {}

  private resourceKey(provider: string, resourceId: string): string {
    return `${provider}:${resourceId}`;
  }

  async upsertBinding(
    binding: Omit<ProviderBindingRecord, 'createdAt'> & { createdAt?: string }
  ): Promise<ProviderBindingRecord> {
    const full: ProviderBindingRecord = {
      ...binding,
      createdAt: binding.createdAt ?? new Date().toISOString(),
    };
    this.bindings.set(full.id, full);
    this.resourceIndex.set(this.resourceKey(full.provider, full.resourceId), full.id);
    return full;
  }

  async resolveByResource(provider: string, resourceId: string): Promise<ResolvedProviderTarget | null> {
    const id = this.resourceIndex.get(this.resourceKey(provider, resourceId));
    if (!id) return null;
    const binding = this.bindings.get(id);
    if (!binding) return null;

    const channel = await this.channelRegistry.getById(binding.ingressChannelId);
    if (!channel || channel.status !== 'active') return null;

    return {
      binding,
      tenantId: binding.tenantId,
      workflowId: channel.workflowId,
      entrypointNodeId: channel.entrypointNodeId,
    };
  }

  async listByWorkflow(tenantId: string, workflowId: string): Promise<ProviderBindingRecord[]> {
    const channels = await this.channelRegistry.listByWorkflow(tenantId, workflowId);
    const channelIds = new Set(channels.map((c) => c.id));
    return [...this.bindings.values()].filter(
      (b) => b.tenantId === tenantId && channelIds.has(b.ingressChannelId)
    );
  }

  async removeByWorkflow(tenantId: string, workflowId: string): Promise<void> {
    const channels = await this.channelRegistry.listByWorkflow(tenantId, workflowId);
    const channelIds = new Set(channels.map((c) => c.id));
    for (const [id, binding] of this.bindings.entries()) {
      if (binding.tenantId !== tenantId || !channelIds.has(binding.ingressChannelId)) continue;
      this.resourceIndex.delete(this.resourceKey(binding.provider, binding.resourceId));
      this.bindings.delete(id);
    }
  }

  async syncProviderBindings(input: {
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
  }): Promise<ProviderBindingRecord[]> {
    await this.removeByWorkflow(input.tenantId, input.workflowId);

    const synced: ProviderBindingRecord[] = [];
    for (const item of input.bindings) {
      const record = await this.upsertBinding({
        id: randomUUID(),
        tenantId: input.tenantId,
        provider: item.provider,
        resourceId: item.resourceId,
        ingressChannelId: item.ingressChannelId,
        credentialRef: item.credentialRef ?? null,
        webhookSecretRef: item.webhookSecretRef ?? null,
      });
      synced.push(record);
    }
    return synced;
  }
}

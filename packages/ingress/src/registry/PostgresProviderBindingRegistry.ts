import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { ChannelRegistry } from './ChannelRegistry.js';
import type { ProviderBindingRecord, ResolvedProviderTarget } from '../providers/types.js';
import type { ProviderBindingRegistry } from './ProviderBindingRegistry.js';

function mapBinding(row: {
  id: string;
  tenant_id: string;
  provider: string;
  resource_id: string;
  ingress_channel_id: string;
  credential_ref: string | null;
  webhook_secret_ref: string | null;
  created_at: Date;
}): ProviderBindingRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    provider: row.provider,
    resourceId: row.resource_id,
    ingressChannelId: row.ingress_channel_id,
    credentialRef: row.credential_ref,
    webhookSecretRef: row.webhook_secret_ref,
    createdAt: row.created_at.toISOString(),
  };
}

export class PostgresProviderBindingRegistry implements ProviderBindingRegistry {
  constructor(
    private readonly pool: pg.Pool,
    private readonly channelRegistry: ChannelRegistry
  ) {}

  async upsertBinding(
    binding: Omit<ProviderBindingRecord, 'createdAt'> & { createdAt?: string }
  ): Promise<ProviderBindingRecord> {
    const createdAt = binding.createdAt ?? new Date().toISOString();
    await this.pool.query(
      `INSERT INTO provider_channel_bindings
        (id, tenant_id, provider, resource_id, ingress_channel_id, credential_ref, webhook_secret_ref, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (provider, resource_id) DO UPDATE SET
         tenant_id = EXCLUDED.tenant_id,
         ingress_channel_id = EXCLUDED.ingress_channel_id,
         credential_ref = EXCLUDED.credential_ref,
         webhook_secret_ref = EXCLUDED.webhook_secret_ref`,
      [
        binding.id,
        binding.tenantId,
        binding.provider,
        binding.resourceId,
        binding.ingressChannelId,
        binding.credentialRef ?? null,
        binding.webhookSecretRef ?? null,
        createdAt,
      ]
    );
    return { ...binding, createdAt };
  }

  async resolveByResource(provider: string, resourceId: string): Promise<ResolvedProviderTarget | null> {
    const result = await this.pool.query(
      `SELECT * FROM provider_channel_bindings WHERE provider = $1 AND resource_id = $2 LIMIT 1`,
      [provider, resourceId]
    );
    const row = result.rows[0];
    if (!row) return null;

    const binding = mapBinding(row);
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
    if (channels.length === 0) return [];

    const channelIds = channels.map((c) => c.id);
    const result = await this.pool.query(
      `SELECT * FROM provider_channel_bindings WHERE ingress_channel_id = ANY($1::uuid[])`,
      [channelIds]
    );
    return result.rows.map(mapBinding);
  }

  async removeByWorkflow(tenantId: string, workflowId: string): Promise<void> {
    const channels = await this.channelRegistry.listByWorkflow(tenantId, workflowId);
    if (channels.length === 0) return;
    const channelIds = channels.map((c) => c.id);
    await this.pool.query(
      `DELETE FROM provider_channel_bindings WHERE ingress_channel_id = ANY($1::uuid[])`,
      [channelIds]
    );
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

import { randomUUID } from 'node:crypto';
import { contractValidator, type IngressChannel, type NormalizedEventEnvelope } from '@flowforge/contracts';
import type { ExecuteViaEngineInput } from '../types.js';

export function buildEnvelope(input: ExecuteViaEngineInput): NormalizedEventEnvelope {
  const envelope: NormalizedEventEnvelope = {
    schemaVersion: '1.0.0',
    eventId: randomUUID(),
    idempotencyKey: input.idempotencyKey ?? `${input.channel}-${randomUUID()}`,
    tenantId: input.tenantId,
    workflowId: input.workflowId,
    entrypointNodeId: input.entrypointNodeId,
    channel: input.channel,
    payload: input.payload,
    receivedAt: new Date().toISOString(),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };

  contractValidator.validateIngressEnvelope(envelope);
  return envelope;
}

export function buildWidgetEnvelope(
  input: Omit<ExecuteViaEngineInput, 'channel'> & { channel?: IngressChannel }
): NormalizedEventEnvelope {
  return buildEnvelope({ ...input, channel: input.channel ?? 'widget' });
}

export function buildWebhookEnvelope(
  input: Omit<ExecuteViaEngineInput, 'channel'> & { channel?: IngressChannel }
): NormalizedEventEnvelope {
  return buildEnvelope({ ...input, channel: input.channel ?? 'webhook' });
}

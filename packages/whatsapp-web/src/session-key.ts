import type { WhatsAppWebSessionTarget } from './types.js';

export function buildWhatsAppWebSessionKey(target: Pick<WhatsAppWebSessionTarget, 'tenantId' | 'workflowId' | 'nodeId'>): string {
  return `${target.tenantId}:${target.workflowId}:${target.nodeId}`;
}

export function parseWhatsAppWebSessionKey(sessionKey: string): {
  tenantId: string;
  workflowId: string;
  nodeId: string;
} | null {
  const parts = sessionKey.split(':');
  if (parts.length < 3) return null;
  const nodeId = parts.pop()!;
  const workflowId = parts.pop()!;
  const tenantId = parts.join(':');
  if (!tenantId || !workflowId || !nodeId) return null;
  return { tenantId, workflowId, nodeId };
}

export function sanitizeAuthDirSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

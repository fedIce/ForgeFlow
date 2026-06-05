import type { WorkflowScript } from '@flowforge/contracts';
import { buildInboundPayload } from './normalizers/http-request.js';
import {
  buildWebhookOutput,
  findWebhookTriggerByPath,
  methodAllowed,
  normalizeHookPathSuffix,
} from './normalizers/webhook.js';
import { executeViaEngine } from './execute-via-engine.js';
import type {
  EngineExecutor,
  HttpLikeRequest,
  WebhookCaptureEvent,
  WebhookTestCapture,
} from './types.js';

export type WorkflowStoreLike = {
  getTenantIdForWorkflow?: (workflowId: string) => Promise<string | null>;
  getDraft: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ script: WorkflowScript; layout: Record<string, unknown> } | null>;
  getActiveVersion: (
    tenantId: string,
    workflowId: string
  ) => Promise<{ versionId: string; script: WorkflowScript } | null>;
  meta?: Map<string, { id: string }>;
};

export async function resolveTenantForWorkflow(
  store: WorkflowStoreLike,
  workflowId: string,
  fallbackTenantId: string
): Promise<string | null> {
  if (typeof store.getTenantIdForWorkflow === 'function') {
    const tenantId = await store.getTenantIdForWorkflow(workflowId);
    if (tenantId) return tenantId;
  }

  if (store.meta) {
    for (const key of store.meta.keys()) {
      const separator = key.indexOf(':');
      if (separator === -1) continue;
      const tenantId = key.slice(0, separator);
      const wfId = key.slice(separator + 1);
      if (wfId === workflowId) return tenantId;
    }
  }

  const draft = await store.getDraft(fallbackTenantId, workflowId);
  if (draft) return fallbackTenantId;

  const active = await store.getActiveVersion(fallbackTenantId, workflowId);
  if (active) return fallbackTenantId;

  return null;
}

export function hookPathSuffixFromRequestPath(path: string): string {
  const raw = path.startsWith('/') ? path.slice(1) : path;
  return normalizeHookPathSuffix(raw);
}

export interface HandleWebhookInput {
  mode: 'test' | 'production';
  workflowId: string;
  req: HttpLikeRequest;
  workflowStore: WorkflowStoreLike;
  defaultTenantId: string;
  executor: EngineExecutor;
  testCapture?: WebhookTestCapture;
}

export type HandleWebhookResult =
  | { ok: true; status: number; body: Record<string, unknown> }
  | { ok: false; status: number; body: Record<string, unknown> };

export async function handleWebhookRequest(input: HandleWebhookInput): Promise<HandleWebhookResult> {
  const pathSuffix = hookPathSuffixFromRequestPath(input.req.path);
  const tenantId = await resolveTenantForWorkflow(
    input.workflowStore,
    input.workflowId,
    input.defaultTenantId
  );

  if (!tenantId) {
    return { ok: false, status: 404, body: { error: 'Workflow not found' } };
  }

  const draft = await input.workflowStore.getDraft(tenantId, input.workflowId);
  const active = await input.workflowStore.getActiveVersion(tenantId, input.workflowId);
  const nodes = draft?.script.nodes ?? active?.script.nodes ?? [];

  const match = findWebhookTriggerByPath(nodes, pathSuffix);
  if (!match) {
    return {
      ok: false,
      status: 404,
      body: { error: `No webhook trigger registered for path "${pathSuffix}"` },
    };
  }

  if (!methodAllowed(match.config.method, input.req.method)) {
    return {
      ok: false,
      status: 405,
      body: {
        error: `Method ${input.req.method} not allowed. Expected ${String(match.config.method ?? 'POST')}.`,
      },
    };
  }

  const inbound = buildInboundPayload(input.req);
  const output = buildWebhookOutput(inbound, match.config, pathSuffix, input.req.method);

  if (input.mode === 'test') {
    const event: WebhookCaptureEvent = {
      workflowId: input.workflowId,
      nodeId: match.nodeId,
      pathSuffix,
      method: input.req.method,
      payload: inbound,
      output,
      receivedAt: new Date().toISOString(),
    };
    input.testCapture?.capture(event);

    if (active) {
      const result = await executeViaEngine(input.executor, {
        tenantId,
        workflowId: input.workflowId,
        entrypointNodeId: match.nodeId,
        payload: output,
        idempotencyKey: `webhook-test-${pathSuffix}-${Date.now()}`,
        metadata: { pathSuffix, method: input.req.method, mode: 'test' },
      });

      return {
        ok: true,
        status: 200,
        body: {
          received: true,
          nodeId: match.nodeId,
          runId: result.runId,
          status: result.status,
        },
      };
    }

    return { ok: true, status: 200, body: { received: true, nodeId: match.nodeId } };
  }

  if (!active) {
    return {
      ok: false,
      status: 400,
      body: { error: 'Workflow is not published. Use the test URL while editing.' },
    };
  }

  input.testCapture?.capture({
    workflowId: input.workflowId,
    nodeId: match.nodeId,
    pathSuffix,
    method: input.req.method,
    payload: inbound,
    output,
    receivedAt: new Date().toISOString(),
  });

  const result = await executeViaEngine(input.executor, {
    tenantId,
    workflowId: input.workflowId,
    entrypointNodeId: match.nodeId,
    payload: output,
    idempotencyKey: `webhook-${pathSuffix}-${Date.now()}`,
    metadata: { pathSuffix, method: input.req.method },
  });

  const responseMode = String(match.config.responseMode ?? 'immediate');
  if (responseMode === 'lastNode') {
    return { ok: true, status: 200, body: { runId: result.runId, status: result.status } };
  }

  return {
    ok: true,
    status: 200,
    body: { received: true, runId: result.runId, status: result.status },
  };
}

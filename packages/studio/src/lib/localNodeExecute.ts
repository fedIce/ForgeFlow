import type { CanvasDocument } from '@flowforge/canvas-core';
import type { NodeExecutionOutput } from '@flowforge/contracts';

/** Studio-local test execution when the API is unavailable (triggers only). */
export function executeTriggerLocally(
  canvas: CanvasDocument,
  nodeId: string,
  mockPayload: Record<string, unknown> = {}
): NodeExecutionOutput {
  const node = canvas.nodes.find((n) => n.id === nodeId);
  if (!node) {
    return {
      status: 'error',
      error: { code: 'NODE_NOT_FOUND', message: `Node not found: ${nodeId}`, retryable: false },
    };
  }

  if (node.type !== 'trigger.webhook') {
    return {
      status: 'error',
      error: {
        code: 'LOCAL_EXEC_UNSUPPORTED',
        message: 'Local execution supports trigger.webhook only. Start the API for other node types.',
        retryable: false,
      },
    };
  }

  const config = node.config ?? {};
  const method = String(config.method ?? 'POST');
  const path = String(config.path ?? nodeId);
  const headers = (config.headers as Record<string, unknown>) ?? {};

  const rawBody = mockPayload.body;
  const bodyFields =
    rawBody !== undefined && rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  return {
    status: 'success',
    output: {
      ...bodyFields,
      ...mockPayload,
      headers: { ...headers, ...(mockPayload.headers as Record<string, unknown> | undefined) },
      query: mockPayload.query ?? {},
      body: rawBody ?? mockPayload,
      _webhook: {
        method,
        path,
        customBaseUrl: config.customBaseUrl,
        authentication: config.authentication ?? 'none',
        responseMode: config.responseMode ?? 'immediate',
        configuredHeaders: headers,
      },
      _trigger: true,
    },
  };
}

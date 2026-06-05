import { describe, expect, it } from 'vitest';
import { IsolatedPluginRuntime } from '../runtime/IsolatedPluginRuntime.js';
import { triggerWebhookManifest, triggerWebhookHandler } from '@flowforge/plugins';
import type { NodeExecutionInput } from '@flowforge/contracts';

describe('IsolatedPluginRuntime', () => {
  it('rejects oversized output', async () => {
    const runtime = new IsolatedPluginRuntime();
    const bigHandler = async () => ({
      status: 'success' as const,
      output: { data: 'x'.repeat(300000) },
    });

    const result = await runtime.execute(
      { manifest: { ...triggerWebhookManifest, runtime: { isolation: 'inline', maxOutputBytes: 1024 } }, handler: bigHandler },
      {
        runId: 'run-1',
        nodeId: 'node-1',
        nodeType: 'trigger.webhook',
        tenantId: '660e8400-e29b-41d4-a716-446655440000',
        attempt: 1,
        inputContext: {},
      },
      bigHandler
    );

    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('OUTPUT_TOO_LARGE');
  });

  it('normalizes handler crashes to error envelope', async () => {
    const runtime = new IsolatedPluginRuntime();
    const crashHandler = async () => {
      throw new Error('Plugin exploded');
    };

    const result = await runtime.execute(
      { manifest: triggerWebhookManifest, handler: crashHandler },
      {
        runId: 'run-1',
        nodeId: 'node-1',
        nodeType: 'trigger.webhook',
        tenantId: '660e8400-e29b-41d4-a716-446655440000',
        attempt: 1,
        inputContext: {},
      },
      crashHandler
    );

    expect(result.status).toBe('error');
    expect(result.error?.message).toBe('Plugin exploded');
  });

  it('executes inline handler successfully', async () => {
    const runtime = new IsolatedPluginRuntime();
    const input: NodeExecutionInput = {
      runId: 'run-1',
      nodeId: 'node-1',
      nodeType: 'trigger.webhook',
      tenantId: '660e8400-e29b-41d4-a716-446655440000',
      attempt: 1,
      inputContext: { customer_name: 'Test' },
    };

    const result = await runtime.execute(
      { manifest: triggerWebhookManifest, handler: triggerWebhookHandler },
      input,
      triggerWebhookHandler
    );

    expect(result.status).toBe('success');
    expect(result.output?.customer_name).toBe('Test');
  });
});

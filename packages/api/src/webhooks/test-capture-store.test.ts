import { describe, expect, it } from 'vitest';
import { WebhookTestCaptureStore } from './test-capture-store.js';

describe('WebhookTestCaptureStore', () => {
  it('delivers a captured event to a single waiter', async () => {
    const store = new WebhookTestCaptureStore();
    const wait = store.waitForEvent('wf-1', 'node_chat', 1000);
    store.capture({
      workflowId: 'wf-1',
      nodeId: 'node_chat',
      pathSuffix: 'chat',
      method: 'POST',
      payload: { message: 'Hello' },
      output: { body_text: 'Hello' },
      receivedAt: '2026-01-01T00:00:00.000Z',
    });

    await expect(wait).resolves.toMatchObject({
      output: { body_text: 'Hello' },
    });
  });

  it('delivers each capture to only one waiter when multiple are registered', async () => {
    const store = new WebhookTestCaptureStore();
    const first = store.waitForEvent('wf-1', 'node_chat', 1000);
    const second = store.waitForEvent('wf-1', 'node_chat', 1000);

    store.capture({
      workflowId: 'wf-1',
      nodeId: 'node_chat',
      pathSuffix: 'chat',
      method: 'POST',
      payload: { message: 'Hello' },
      output: { body_text: 'Hello' },
      receivedAt: '2026-01-01T00:00:00.000Z',
    });

    const results = await Promise.all([first, second]);
    const delivered = results.filter(Boolean);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.output).toEqual({ body_text: 'Hello' });
  });
});

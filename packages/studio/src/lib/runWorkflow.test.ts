import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createEmptyCanvas } from '@flowforge/canvas-core';
import { createCanvasStore } from '../store/canvasStore';
import { runWorkflowWithCache } from './runWorkflow';
import linearWorkflow from '../../../contracts/fixtures/linear-workflow.json';
import type { WorkflowScript } from '@flowforge/contracts';

const executeNodeMock = vi.fn();

vi.mock('../api', () => ({
  saveDraft: vi.fn().mockResolvedValue({}),
  publishWorkflow: vi.fn().mockResolvedValue({}),
  runWorkflow: vi.fn().mockResolvedValue({
    status: 'completed',
    completedNodes: ['node_trigger_1', 'node_action_1', 'node_notify_1'],
    chain: {
      node_trigger_1: { status: 'success', output: { customer_name: 'Test', party_size: 2 } },
      node_action_1: { status: 'success', output: { formatted_name: 'TEST' } },
      node_notify_1: { status: 'success', output: { message: 'New booking for TEST' } },
    },
  }),
  executeNode: (...args: unknown[]) => executeNodeMock(...args),
}));

function seedLinearCanvas(store: ReturnType<typeof createCanvasStore>) {
  const script = linearWorkflow as WorkflowScript;
  store.getState().setCanvas({
    ...createEmptyCanvas(script.id, script.name),
    nodes: script.nodes.map((n, i) => ({
      id: n.id,
      type: n.type,
      position: { x: i * 220, y: 0 },
      isEntrypoint: n.id === 'node_trigger_1',
      inputBindings: n.inputBindings,
      config: n.config,
    })),
    edges: script.edges.map((e) => ({
      id: e.id,
      sourceNode: e.sourceNode,
      targetNode: e.targetNode,
      sourceHandle: e.sourceHandle ?? 'onSuccess',
      targetHandle: 'default' as const,
    })),
  });
}

describe('runWorkflowWithCache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    executeNodeMock.mockImplementation(async (_wfId: string, nodeId: string) => {
      const outputs: Record<string, { status: 'success'; output: Record<string, unknown> }> = {
        node_trigger_1: { status: 'success', output: { customer_name: 'Test', party_size: 2 } },
        node_action_1: { status: 'success', output: { formatted_name: 'TEST' } },
        node_notify_1: { status: 'success', output: { message: 'New booking for TEST' } },
      };
      const chain: Record<string, unknown> = {};
      if (nodeId === 'node_trigger_1') chain.node_trigger_1 = outputs.node_trigger_1;
      if (nodeId === 'node_action_1') {
        chain.node_trigger_1 = outputs.node_trigger_1;
        chain.node_action_1 = outputs.node_action_1;
      }
      if (nodeId === 'node_notify_1') {
        chain.node_trigger_1 = outputs.node_trigger_1;
        chain.node_action_1 = outputs.node_action_1;
        chain.node_notify_1 = outputs.node_notify_1;
      }
      return { ...outputs[nodeId as keyof typeof outputs], chain };
    });
  });

  it('executes nodes in path order and caches outputs with status', async () => {
    const store = createCanvasStore(linearWorkflow.id, linearWorkflow.name);
    seedLinearCanvas(store);

    const result = await runWorkflowWithCache(store);

    expect(result.status).toBe('completed');
    expect(executeNodeMock).toHaveBeenCalledTimes(3);
    expect(store.getState().nodeExecutionCache.node_action_1?.output).toEqual({ formatted_name: 'TEST' });
    expect(store.getState().nodeExecutionStatus.node_notify_1).toBe('success');
    expect(store.getState().flowExecuting).toBe(false);
  });

  it('cancels mid-run when abort signal fires', async () => {
    executeNodeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () =>
              resolve({
                status: 'success',
                output: {},
                chain: { node_trigger_1: { status: 'success', output: {} } },
              }),
            50
          );
        })
    );

    const store = createCanvasStore(linearWorkflow.id, linearWorkflow.name);
    seedLinearCanvas(store);

    const runPromise = runWorkflowWithCache(store);
    await new Promise((r) => setTimeout(r, 10));
    store.getState().cancelFlowExecution();

    const result = await runPromise;
    expect(result.status).toBe('cancelled');
    expect(store.getState().flowExecuting).toBe(false);
    expect(store.getState().statusMessage).toContain('cancelled');
  });

  it('isolated run from entrypoint preserves unrelated cache entries', async () => {
    const store = createCanvasStore(linearWorkflow.id, linearWorkflow.name);
    seedLinearCanvas(store);
    store.getState().cacheNodeExecution('other_node', {
      status: 'success',
      output: { preserved: true },
    });

    await runWorkflowWithCache(store, {
      triggerNodeId: 'node_trigger_1',
      mockPayload: { customer_name: 'Test', party_size: 2 },
      isolated: true,
    });

    expect(store.getState().nodeExecutionCache.other_node?.output).toEqual({ preserved: true });
    expect(store.getState().nodeExecutionCache.node_notify_1?.status).toBe('success');
  });
});

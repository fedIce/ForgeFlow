import { describe, expect, it } from 'vitest';
import { createCanvasStore } from './canvasStore';
import { createEmptyCanvas } from '@flowforge/canvas-core';

describe('canvasStore', () => {
  it('defaults shelf open and chat collapsed', () => {
    const store = createCanvasStore('wf-1', 'Test');
    expect(store.getState().shelfOpen).toBe(true);
    expect(store.getState().chatOpen).toBe(false);
  });

  it('toggles panel state', () => {
    const store = createCanvasStore('wf-1', 'Test');
    expect(store.getState().shelfOpen).toBe(true);
    store.getState().toggleShelf();
    expect(store.getState().shelfOpen).toBe(false);
    store.getState().toggleChat();
    expect(store.getState().chatOpen).toBe(true);
  });

  it('removeEdge removes edge from canvas', () => {
    const store = createCanvasStore('wf-1', 'Test');
    const canvas = {
      ...createEmptyCanvas('wf-1', 'Test'),
      nodes: [
        { id: 'n1', type: 'trigger.webhook', position: { x: 0, y: 0 }, isEntrypoint: true },
        { id: 'n2', type: 'action.transform', position: { x: 200, y: 0 } },
      ],
      edges: [{ id: 'e1', sourceNode: 'n1', targetNode: 'n2', sourceHandle: 'onSuccess', targetHandle: 'default' }],
    };
    store.getState().setCanvas(canvas);
    store.getState().removeEdge('e1');
    expect(store.getState().canvas.edges).toHaveLength(0);
  });

  it('removeNodeById clears selection and execution cache', () => {
    const store = createCanvasStore('wf-1', 'Test');
    const canvas = {
      ...createEmptyCanvas('wf-1', 'Test'),
      nodes: [{ id: 'n1', type: 'action.transform', position: { x: 0, y: 0 } }],
      edges: [],
    };
    store.getState().setCanvas(canvas);
    store.getState().openNode('n1');
    store.getState().cacheNodeExecution('n1', { status: 'success', output: { ok: true } });
    store.getState().removeNodeById('n1');
    expect(store.getState().canvas.nodes).toHaveLength(0);
    expect(store.getState().openedNodeId).toBeNull();
    expect(store.getState().nodeExecutionCache.n1).toBeUndefined();
  });

  it('sets selectedNodeIds updates multi-select', () => {
    const store = createCanvasStore('wf-1', 'Test');
    store.getState().setSelectedNodeIds(['a', 'b']);
    expect(store.getState().selectedNodeIds).toEqual(['a', 'b']);
  });

  it('beginFlowExecution marks nodes pending and clears cache', () => {
    const store = createCanvasStore('wf-1', 'Test');
    store.getState().cacheNodeExecution('n1', { status: 'success', output: { ok: true } });
    store.getState().beginFlowExecution(['n1', 'n2']);
    expect(store.getState().nodeExecutionStatus).toEqual({ n1: 'pending', n2: 'pending' });
    expect(store.getState().nodeExecutionCache).toEqual({});
    expect(store.getState().flowExecuting).toBe(true);
    expect(store.getState().flowAbortController).toBeTruthy();
  });

  it('cancelFlowExecution aborts active controller', () => {
    const store = createCanvasStore('wf-1', 'Test');
    const controller = store.getState().beginFlowExecution(['n1']);
    store.getState().cancelFlowExecution();
    expect(controller.signal.aborted).toBe(true);
  });

  it('blocks non-trigger nodes until a trigger exists', () => {
    const store = createCanvasStore('wf-1', 'Test');
    store.getState().registerManifest({
      id: 'trigger.webhook',
      name: 'Webhook Trigger',
      version: '1.0.0',
      category: 'trigger',
      compatibleWorkflowSchema: ['1.0.0'],
      entry: './handler.js',
      inputs: { properties: {} },
      outputs: { properties: {} },
      runtime: { isolation: 'inline', timeoutMs: 30000 },
    });
    store.getState().registerManifest({
      id: 'action.transform',
      name: 'Transform Data',
      version: '1.0.0',
      category: 'action',
      compatibleWorkflowSchema: ['1.0.0'],
      entry: './handler.js',
      inputs: { properties: {} },
      outputs: { properties: {} },
      runtime: { isolation: 'inline', timeoutMs: 30000 },
    });

    const blocked = store.getState().addPluginNode('action.transform', { x: 0, y: 0 });
    expect(blocked).toBe(false);
    expect(store.getState().canvas.nodes).toHaveLength(0);

    const addedTrigger = store.getState().addPluginNode('trigger.webhook', { x: 0, y: 0 });
    expect(addedTrigger).toBe(true);
    const addedAction = store.getState().addPluginNode('action.transform', { x: 200, y: 0 });
    expect(addedAction).toBe(true);
    expect(store.getState().canvas.nodes).toHaveLength(2);
  });

  it('supports multiple trigger listen sessions independently', () => {
    const store = createCanvasStore('wf-1', 'Test');
    store.getState().beginTriggerListen('node_webhook', false);
    store.getState().beginTriggerListen('node_chat', true);

    expect(store.getState().isTriggerListening('node_webhook')).toBe(true);
    expect(store.getState().isTriggerListening('node_chat')).toBe(true);
    expect(store.getState().isTriggerListening()).toBe(true);

    store.getState().stopTriggerListen('node_webhook');
    expect(store.getState().isTriggerListening('node_webhook')).toBe(false);
    expect(store.getState().isTriggerListening('node_chat')).toBe(true);
  });

  it('acks trigger listen events only once per capture id', () => {
    const store = createCanvasStore('wf-1', 'Test');
    expect(store.getState().ackTriggerListenEvent('node_chat', 'evt-1')).toBe(true);
    expect(store.getState().ackTriggerListenEvent('node_chat', 'evt-1')).toBe(false);
    expect(store.getState().ackTriggerListenEvent('node_chat', 'evt-2')).toBe(true);
  });

  it('claims trigger listen captures only once per capture id', () => {
    const store = createCanvasStore('wf-1', 'Test');
    expect(store.getState().claimTriggerListenCapture('node_chat', 'cap-1')).toBe(true);
    expect(store.getState().claimTriggerListenCapture('node_chat', 'cap-1')).toBe(false);
  });

  it('isolated flow runs do not clear existing execution cache', () => {
    const store = createCanvasStore('wf-1', 'Test');
    store.getState().cacheNodeExecution('n1', { status: 'success', output: { ok: true } });

    const first = store.getState().beginFlowRun({ nodeIds: ['n2', 'n3'], triggerNodeId: 't1', exclusive: false });
    expect(store.getState().nodeExecutionCache.n1?.output).toEqual({ ok: true });
    store.getState().applyFlowRunStep(first.runId, 'n2', { status: 'success', output: { step: 2 } });
    expect(store.getState().nodeExecutionCache.n2?.output).toEqual({ step: 2 });

    const second = store.getState().beginFlowRun({ nodeIds: ['n4'], triggerNodeId: 't2', exclusive: false });
    expect(store.getState().nodeExecutionCache.n1?.output).toEqual({ ok: true });
    expect(store.getState().nodeExecutionCache.n2?.output).toEqual({ step: 2 });

    store.getState().endFlowRun(first.runId);
    store.getState().endFlowRun(second.runId);
    expect(store.getState().flowExecuting).toBe(false);
  });
});

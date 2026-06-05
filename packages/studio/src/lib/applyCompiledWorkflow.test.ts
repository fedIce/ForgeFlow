import { describe, expect, it } from 'vitest';
import { createEmptyCanvas } from '@flowforge/canvas-core';
import { createCanvasStore } from '../store/canvasStore';
import { applyCompiledWorkflow } from './applyCompiledWorkflow';
import type { WorkflowScript } from '@flowforge/contracts';

const sampleScript: WorkflowScript = {
  schemaVersion: '1.0.0',
  id: 'wf-1',
  name: 'Test Flow',
  entrypoints: ['node_trigger_1'],
  nodes: [
    { id: 'node_trigger_1', type: 'trigger.webhook', config: { path: '/bookings' } },
    { id: 'node_action_1', type: 'action.notify', inputBindings: { message: 'Hi' } },
  ],
  edges: [
    {
      id: 'edge_1',
      sourceNode: 'node_trigger_1',
      sourceHandle: 'onSuccess',
      targetNode: 'node_action_1',
    },
  ],
};

describe('applyCompiledWorkflow', () => {
  it('replace mode hydrates canvas with nodes and edges', () => {
    const store = createCanvasStore('wf-1', 'Empty');
    applyCompiledWorkflow(store, sampleScript, 'replace');
    const canvas = store.getState().canvas;
    expect(canvas.nodes.length).toBe(2);
    expect(canvas.edges.length).toBe(1);
    expect(canvas.nodes[0]?.position).toBeDefined();
    expect(store.getState().statusMessage).toContain('Save');
  });

  it('patch mode appends nodes to existing canvas', () => {
    const store = createCanvasStore('wf-1', 'Existing');
    store.getState().setCanvas({
      ...createEmptyCanvas('wf-1', 'Existing'),
      nodes: [{ id: 'node_trigger_1', type: 'trigger.webhook', position: { x: 0, y: 0 }, isEntrypoint: true }],
      edges: [],
    });

    applyCompiledWorkflow(
      store,
      {
        ...sampleScript,
        nodes: [{ id: 'node_action_2', type: 'action.log', inputBindings: { data: {} } }],
        edges: [],
        entrypoints: ['node_trigger_1'],
      },
      'patch'
    );

    expect(store.getState().canvas.nodes.length).toBeGreaterThan(1);
  });
});

import { describe, expect, it } from 'vitest';
import { createCanvasStore } from '../store/canvasStore';
import { createEmptyCanvas } from '@flowforge/canvas-core';

describe('DeletableEdge store integration', () => {
  it('removeEdge deletes connection when invoked like edge delete button', () => {
    const store = createCanvasStore('wf-1', 'Test');
    store.getState().setCanvas({
      ...createEmptyCanvas('wf-1', 'Test'),
      nodes: [
        { id: 'n1', type: 'trigger.webhook', position: { x: 0, y: 0 }, isEntrypoint: true },
        { id: 'n2', type: 'action.transform', position: { x: 200, y: 0 } },
      ],
      edges: [{ id: 'edge_1', sourceNode: 'n1', targetNode: 'n2', sourceHandle: 'onSuccess', targetHandle: 'default' }],
    });

    store.getState().removeEdge('edge_1');
    expect(store.getState().canvas.edges).toHaveLength(0);
  });
});

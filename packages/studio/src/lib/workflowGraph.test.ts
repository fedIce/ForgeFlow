import { describe, expect, it } from 'vitest';
import { createEmptyCanvas } from '@flowforge/canvas-core';
import { canAddPluginToCanvas, canvasHasTrigger, isTriggerPluginType } from './workflowGraph';

describe('workflowGraph', () => {
  it('detects trigger plugins', () => {
    expect(isTriggerPluginType('trigger.webhook')).toBe(true);
    expect(isTriggerPluginType('action.transform')).toBe(false);
  });

  it('requires a trigger before non-trigger nodes', () => {
    const empty = createEmptyCanvas('wf-1', 'Test');
    expect(canvasHasTrigger(empty)).toBe(false);
    expect(canAddPluginToCanvas(empty, 'action.transform')).toBe(false);
    expect(canAddPluginToCanvas(empty, 'trigger.webhook')).toBe(true);

    const withTrigger = {
      ...empty,
      nodes: [{ id: 't1', type: 'trigger.webhook', position: { x: 0, y: 0 }, isEntrypoint: true }],
    };
    expect(canvasHasTrigger(withTrigger)).toBe(true);
    expect(canAddPluginToCanvas(withTrigger, 'action.transform')).toBe(true);
  });
});

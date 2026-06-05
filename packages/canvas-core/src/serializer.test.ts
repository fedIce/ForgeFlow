import { describe, expect, it } from 'vitest';
import { contractValidator, validateWorkflowGraphIntegrity } from '@flowforge/contracts';
import {
  fromWorkflowScript,
  toWorkflowScript,
  canvasToPersistedPair,
  autoLayout,
  validateConnection,
  hasCycle,
} from './index.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import branchWorkflow from '../../contracts/fixtures/branch-workflow.json' with { type: 'json' };
import fanoutWorkflow from '../../contracts/fixtures/fanout-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

const fixtures = [
  ['linear', linearWorkflow],
  ['branch', branchWorkflow],
  ['fanout', fanoutWorkflow],
] as const;

describe('Canvas serializer round-trip', () => {
  for (const [name, fixture] of fixtures) {
    it(`round-trips ${name} workflow fixture`, () => {
      const script = fixture as WorkflowScript;
      const canvas = fromWorkflowScript(script);
      const { script: reserialized, layout } = canvasToPersistedPair(canvas);

      contractValidator.validateWorkflowScript(reserialized);
      validateWorkflowGraphIntegrity(reserialized);

      expect(reserialized.id).toBe(script.id);
      expect(reserialized.nodes.length).toBe(script.nodes.length);
      expect(reserialized.edges.length).toBe(script.edges.length);
      expect(Object.keys(layout.nodePositions).length).toBe(script.nodes.length);
    });
  }

  it('strips UI fields from workflow script', () => {
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    canvas.nodes[0]!.position = { x: 999, y: 888 };

    const output = toWorkflowScript(canvas);
    const serialized = JSON.stringify(output);

    expect(serialized).not.toContain('"position"');
    expect(serialized).not.toContain('999');
  });
});

describe('Auto-layout', () => {
  it('produces deterministic positions for same graph', () => {
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const laid1 = autoLayout(canvas);
    const laid2 = autoLayout(canvas);

    for (const node of laid1.nodes) {
      const other = laid2.nodes.find((n) => n.id === node.id);
      expect(other?.position.x).toBe(node.position.x);
      expect(other?.position.y).toBe(node.position.y);
    }
  });

  it('does not alter node config or edges', () => {
    const script = branchWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const laid = autoLayout(canvas);
    const reserialized = toWorkflowScript(laid);

    expect(reserialized.nodes[1]?.config).toEqual(script.nodes[1]?.config);
    expect(reserialized.edges.length).toBe(script.edges.length);
  });
});

describe('Cycle detection', () => {
  it('detects cycle-forming connections', () => {
    const script = linearWorkflow as WorkflowScript;
    const canvas = fromWorkflowScript(script);
    const result = validateConnection(canvas, 'node_notify_1', 'node_trigger_1');
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/cycle/i);
  });

  it('reports no cycle on valid DAG', () => {
    const canvas = fromWorkflowScript(linearWorkflow as WorkflowScript);
    expect(hasCycle(canvas)).toBe(false);
  });
});

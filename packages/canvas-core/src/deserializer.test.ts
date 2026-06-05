import { describe, expect, it } from 'vitest';
import {
  createEmptyCanvas,
  createNodeFromPlugin,
  fromWorkflowScript,
  generateNodeId,
  addEdge,
  removeNode,
  updateNode,
  mergeLayout,
  applyWorkflowPatch,
} from './index.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import agentWorkflow from '../../contracts/fixtures/agent-maintenance-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

describe('Deserializer helpers', () => {
  it('hydrates canvas from workflow script with grid positions', () => {
    const canvas = fromWorkflowScript(linearWorkflow as WorkflowScript);
    expect(canvas.workflowId).toBe(linearWorkflow.id);
    expect(canvas.nodes.length).toBe(linearWorkflow.nodes.length);
    expect(canvas.nodes[0]?.position).toBeDefined();
  });

  it('preserves attachment edge metadata from workflow script', () => {
    const canvas = fromWorkflowScript(agentWorkflow as WorkflowScript);
    const attachment = canvas.edges.find((e) => e.edgeKind === 'attachment');
    expect(attachment).toBeDefined();
    expect(attachment?.attachmentType).toBe('chatModel');
    expect(attachment?.targetHandle).toBe('chatModel');
  });

  it('creates node from plugin with stable id', () => {
    const empty = createEmptyCanvas('wf-1', 'Test');
    const { doc, nodeId } = createNodeFromPlugin(empty, 'trigger.webhook', { x: 10, y: 20 });
    expect(nodeId).toBe('node_trigger_1');
    expect(doc.nodes).toHaveLength(1);
    expect(doc.nodes[0]?.isEntrypoint).toBe(true);
  });

  it('increments node ids for same plugin prefix', () => {
    let doc = createEmptyCanvas('wf-1', 'Test');
    ({ doc } = createNodeFromPlugin(doc, 'action.http', { x: 0, y: 0 }));
    ({ doc } = createNodeFromPlugin(doc, 'action.http', { x: 100, y: 0 }));
    expect(doc.nodes.map((n) => n.id)).toEqual(['node_action_1', 'node_action_2']);
  });

  it('generateNodeId respects existing nodes', () => {
    const doc = fromWorkflowScript(linearWorkflow as WorkflowScript);
    const id = generateNodeId(doc, 'action.http');
    expect(id).toMatch(/^node_action_\d+$/);
    expect(doc.nodes.some((n) => n.id === id)).toBe(false);
  });

  it('addEdge appends edge with default handle', () => {
    const doc = fromWorkflowScript(linearWorkflow as WorkflowScript);
    const next = addEdge(doc, 'node_trigger_1', 'node_notify_1');
    expect(next.edges.length).toBe(doc.edges.length + 1);
    expect(next.edges.at(-1)?.sourceHandle).toBe('onSuccess');
  });

  it('removeNode cascades connected edges', () => {
    const doc = fromWorkflowScript(linearWorkflow as WorkflowScript);
    const nodeId = doc.nodes[0]!.id;
    const next = removeNode(doc, nodeId);
    expect(next.nodes.some((n) => n.id === nodeId)).toBe(false);
    expect(next.edges.every((e) => e.sourceNode !== nodeId && e.targetNode !== nodeId)).toBe(true);
  });

  it('updateNode merges partial updates', () => {
    const doc = fromWorkflowScript(linearWorkflow as WorkflowScript);
    const nodeId = doc.nodes[0]!.id;
    const next = updateNode(doc, nodeId, { config: { foo: 'bar' } });
    expect(next.nodes.find((n) => n.id === nodeId)?.config).toEqual({ foo: 'bar' });
  });

  it('mergeLayout preserves positions from snapshot', () => {
    const doc = fromWorkflowScript(linearWorkflow as WorkflowScript);
    const nodeId = doc.nodes[0]!.id;
    const merged = mergeLayout(doc, {
      nodePositions: { [nodeId]: { x: 42, y: 84 } },
    });
    expect(merged.nodes.find((n) => n.id === nodeId)?.position).toEqual({ x: 42, y: 84 });
  });

  it('fromWorkflowScript tolerates layout without nodePositions', () => {
    const canvas = fromWorkflowScript(linearWorkflow as WorkflowScript, {
      viewport: { x: 0, y: 0, zoom: 1 },
    });
    expect(canvas.nodes[0]?.position).toEqual({ x: 0, y: 0 });
    expect(canvas.viewport).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('applyWorkflowPatch merges nodes and auto-layouts', () => {
    const doc = createEmptyCanvas('wf-1', 'Test');
    const trigger = createNodeFromPlugin(doc, 'trigger.webhook', { x: 0, y: 0 });
    const action = createNodeFromPlugin(trigger.doc, 'action.http', { x: 0, y: 0 });
    const patched = applyWorkflowPatch(action.doc, {
      edges: [
        {
          id: 'edge_1',
          sourceNode: 'node_trigger_1',
          targetNode: 'node_action_1',
          sourceHandle: 'onSuccess',
        },
      ],
    });
    expect(patched.edges).toHaveLength(1);
    expect(patched.nodes[0]?.position.x).not.toBe(patched.nodes[1]?.position.x);
  });
});

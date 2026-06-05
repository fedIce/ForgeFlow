import { describe, expect, it } from 'vitest';
import { InMemoryWorkflowStore } from './postgres.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

const TENANT = '660e8400-e29b-41d4-a716-446655440000';
const script = linearWorkflow as WorkflowScript;
const layout = {
  viewport: { x: 0, y: 0, zoom: 1 },
  nodePositions: Object.fromEntries(script.nodes.map((n, i) => [n.id, { x: i * 100, y: i * 50 }])),
};

describe('InMemoryWorkflowStore layout persistence', () => {
  it('creates workflow metadata', async () => {
    const store = new InMemoryWorkflowStore();
    await store.createWorkflow(TENANT, script.id, script.name, script.description);
    const meta = await store.getWorkflowMeta(TENANT, script.id);
    expect(meta?.name).toBe(script.name);
    expect(meta?.status).toBe('draft');
  });

  it('saves and loads draft script + layout pair', async () => {
    const store = new InMemoryWorkflowStore();
    await store.saveDraft(TENANT, script.id, script, layout);
    const draft = await store.getDraft(TENANT, script.id);
    expect(draft?.script.id).toBe(script.id);
    expect(draft?.layout.nodePositions).toBeDefined();
  });

  it('publishWorkflow stores layout with active version', async () => {
    const store = new InMemoryWorkflowStore();
    await store.createWorkflow(TENANT, script.id, script.name);
    const versionId = await store.publishWorkflow(TENANT, script.id, script, layout);
    expect(versionId).toBeDefined();

    const active = await store.getActiveWithLayout(TENANT, script.id);
    expect(active?.script.id).toBe(script.id);
    expect(active?.layout).toEqual(layout);
  });

  it('clears draft after publish', async () => {
    const store = new InMemoryWorkflowStore();
    await store.saveDraft(TENANT, script.id, script, layout);
    await store.publishWorkflow(TENANT, script.id, script, layout);
    const draft = await store.getDraft(TENANT, script.id);
    expect(draft).toBeNull();
  });

  it('getActiveVersion returns script without layout column', async () => {
    const store = new InMemoryWorkflowStore();
    await store.publishWorkflow(TENANT, script.id, script, layout);
    const active = await store.getActiveVersion(TENANT, script.id);
    expect(active?.script.id).toBe(script.id);
  });
});

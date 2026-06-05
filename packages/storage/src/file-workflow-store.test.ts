import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { FileBackedWorkflowStore } from './file-workflow-store.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

const TENANT = '660e8400-e29b-41d4-a716-446655440000';

describe('FileBackedWorkflowStore', () => {
  it('persists drafts across init cycles', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'flowforge-wf-'));
    const filePath = join(dir, 'workflows.json');
    const script = linearWorkflow as WorkflowScript;

    const writer = new FileBackedWorkflowStore(filePath);
    await writer.init();
    await writer.createWorkflow(TENANT, script.id, script.name, script.description);
    await writer.saveDraft(TENANT, script.id, script, { viewport: { x: 0, y: 0, zoom: 1 } });

    const raw = await readFile(filePath, 'utf-8');
    expect(raw).toContain(script.id);

    const reader = new FileBackedWorkflowStore(filePath);
    await reader.init();
    const draft = await reader.getDraft(TENANT, script.id);
    expect(draft?.script.id).toBe(script.id);
    expect(await reader.listWorkflows(TENANT)).toHaveLength(1);

    const deleted = await writer.deleteWorkflow(TENANT, script.id);
    expect(deleted).toBe(true);
    expect(await writer.listWorkflows(TENANT)).toHaveLength(0);
  });
});

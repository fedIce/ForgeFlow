import { describe, expect, it } from 'vitest';
import { createPool, PostgresWorkflowStore } from './postgres.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';

const TENANT_ID = '660e8400-e29b-41d4-a716-446655440000';
const canUsePostgres = process.env.SKIP_POSTGRES_TESTS !== '1';

describe.skipIf(!canUsePostgres)('PostgresWorkflowStore', () => {
  async function storeWithTables(): Promise<PostgresWorkflowStore | null> {
    try {
      const pool = createPool();
      await pool.query('SELECT 1');
      await pool.query('SELECT 1 FROM workflows LIMIT 1');
      return new PostgresWorkflowStore(pool);
    } catch {
      return null;
    }
  }

  it('upserts drafts without a prior createWorkflow call', async () => {
    const store = await storeWithTables();
    if (!store) return;

    const script = {
      ...(linearWorkflow as WorkflowScript),
      id: crypto.randomUUID(),
      name: `Persist ${Date.now()}`,
    };

    await store.saveDraft(TENANT_ID, script.id, script, { viewport: { x: 0, y: 0, zoom: 1 } });

    const draft = await store.getDraft(TENANT_ID, script.id);
    expect(draft?.script.name).toBe(script.name);

    const listed = await store.listWorkflows(TENANT_ID);
    expect(listed.some((wf) => wf.id === script.id)).toBe(true);
  });
});

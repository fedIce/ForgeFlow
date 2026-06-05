import pg from 'pg';
import type {
  ErrorEnvelope,
  RunRecord,
  RunStepRecord,
  RunStatus,
  StepStatus,
  WorkflowScript,
  WorkflowStore,
  RunHistoryStore,
} from '@flowforge/contracts';

export interface PostgresConfig {
  connectionString?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
}

export function createPool(config: PostgresConfig = {}): pg.Pool {
  const connectionString =
    config.connectionString ??
    process.env.DATABASE_URL ??
    'postgresql://flowforge:flowforge@localhost:5432/flowforge';

  return new pg.Pool({ connectionString, ...config });
}

export class PostgresWorkflowStore implements WorkflowStore {
  constructor(private readonly pool: pg.Pool) {}

  async getActiveVersion(
    tenantId: string,
    workflowId: string
  ): Promise<{ versionId: string; script: WorkflowScript } | null> {
    const result = await this.pool.query<{
      version_id: string;
      script: WorkflowScript;
    }>(
      `SELECT wv.id AS version_id, wv.script
       FROM workflows w
       JOIN workflow_versions wv ON w.active_version_id = wv.id
       WHERE w.tenant_id = $1 AND w.id = $2 AND w.status = 'active'`,
      [tenantId, workflowId]
    );

    const row = result.rows[0];
    if (!row) return null;
    return { versionId: row.version_id, script: row.script };
  }

  async getVersion(
    tenantId: string,
    workflowVersionId: string
  ): Promise<{ versionId: string; script: WorkflowScript } | null> {
    const result = await this.pool.query<{
      version_id: string;
      script: WorkflowScript;
    }>(
      `SELECT id AS version_id, script
       FROM workflow_versions
       WHERE tenant_id = $1 AND id = $2`,
      [tenantId, workflowVersionId]
    );

    const row = result.rows[0];
    if (!row) return null;
    return { versionId: row.version_id, script: row.script };
  }

  async publishWorkflow(
    tenantId: string,
    workflowId: string,
    script: WorkflowScript,
    layout?: Record<string, unknown>
  ): Promise<string> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const versionResult = await client.query<{ version_number: number }>(
        `SELECT COALESCE(MAX(version_number), 0) + 1 AS version_number
         FROM workflow_versions WHERE workflow_id = $1`,
        [workflowId]
      );
      const versionNumber = versionResult.rows[0]?.version_number ?? 1;

      const insertResult = await client.query<{ id: string }>(
        `INSERT INTO workflow_versions (workflow_id, tenant_id, version_number, script, layout, schema_version, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         RETURNING id`,
        [
          workflowId,
          tenantId,
          versionNumber,
          JSON.stringify(script),
          layout ? JSON.stringify(layout) : null,
          script.schemaVersion,
        ]
      );

      const versionId = insertResult.rows[0]!.id;

      await client.query(
        `UPDATE workflows SET active_version_id = $1, status = 'active', draft_script = NULL, draft_layout = NULL, updated_at = NOW()
         WHERE id = $2 AND tenant_id = $3`,
        [versionId, workflowId, tenantId]
      );

      await client.query('COMMIT');
      return versionId;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async saveDraft(
    tenantId: string,
    workflowId: string,
    script: WorkflowScript,
    layout: Record<string, unknown>
  ): Promise<void> {
    const result = await this.pool.query(
      `INSERT INTO workflows (id, tenant_id, name, description, status, draft_script, draft_layout, updated_at)
       VALUES ($1, $2, $3, $4, 'draft', $5, $6, NOW())
       ON CONFLICT (id) DO UPDATE SET
         draft_script = EXCLUDED.draft_script,
         draft_layout = EXCLUDED.draft_layout,
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         updated_at = NOW()
       WHERE workflows.tenant_id = EXCLUDED.tenant_id`,
      [
        workflowId,
        tenantId,
        script.name,
        script.description ?? null,
        JSON.stringify(script),
        JSON.stringify(layout),
      ]
    );

    if ((result.rowCount ?? 0) === 0) {
      throw new Error(
        `Failed to save draft for workflow ${workflowId}. The workflow may belong to another account.`
      );
    }
  }

  async getDraft(
    tenantId: string,
    workflowId: string
  ): Promise<{ script: WorkflowScript; layout: Record<string, unknown> } | null> {
    const result = await this.pool.query<{
      draft_script: WorkflowScript | null;
      draft_layout: Record<string, unknown> | null;
    }>(
      `SELECT draft_script, draft_layout FROM workflows WHERE id = $1 AND tenant_id = $2`,
      [workflowId, tenantId]
    );
    const row = result.rows[0];
    if (!row?.draft_script) return null;
    return {
      script: row.draft_script,
      layout: row.draft_layout ?? {},
    };
  }

  async getActiveWithLayout(
    tenantId: string,
    workflowId: string
  ): Promise<{ versionId: string; script: WorkflowScript; layout: Record<string, unknown> | null } | null> {
    const result = await this.pool.query<{
      version_id: string;
      script: WorkflowScript;
      layout: Record<string, unknown> | null;
    }>(
      `SELECT wv.id AS version_id, wv.script, wv.layout
       FROM workflows w
       JOIN workflow_versions wv ON w.active_version_id = wv.id
       WHERE w.tenant_id = $1 AND w.id = $2`,
      [tenantId, workflowId]
    );
    const row = result.rows[0];
    if (!row) return null;
    return { versionId: row.version_id, script: row.script, layout: row.layout };
  }

  async createWorkflow(
    tenantId: string,
    workflowId: string,
    name: string,
    description?: string
  ): Promise<void> {
    const result = await this.pool.query(
      `INSERT INTO workflows (id, tenant_id, name, description, status)
       VALUES ($1, $2, $3, $4, 'draft')
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         updated_at = NOW()
       WHERE workflows.tenant_id = EXCLUDED.tenant_id`,
      [workflowId, tenantId, name, description ?? null]
    );

    if ((result.rowCount ?? 0) === 0) {
      throw new Error(
        `Failed to create workflow ${workflowId}. This workflow id is already owned by another account.`
      );
    }
  }

  async getWorkflowMeta(
    tenantId: string,
    workflowId: string
  ): Promise<{ id: string; name: string; description?: string; status: string } | null> {
    const result = await this.pool.query<{
      id: string;
      name: string;
      description: string | null;
      status: string;
    }>(`SELECT id, name, description, status FROM workflows WHERE id = $1 AND tenant_id = $2`, [
      workflowId,
      tenantId,
    ]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      description: row.description ?? undefined,
      status: row.status,
    };
  }

  async getTenantIdForWorkflow(workflowId: string): Promise<string | null> {
    const result = await this.pool.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM workflows WHERE id = $1 LIMIT 1`,
      [workflowId]
    );
    return result.rows[0]?.tenant_id ?? null;
  }

  async createNewWorkflow(tenantId: string, name: string): Promise<{ id: string }> {
    const { randomUUID } = await import('node:crypto');
    const id = randomUUID();
    await this.createWorkflow(tenantId, id, name);
    return { id };
  }

  async listWorkflows(
    tenantId: string
  ): Promise<
    Array<{
      id: string;
      name: string;
      description?: string;
      status: string;
      updatedAt?: string;
      hasDraft?: boolean;
      published?: boolean;
    }>
  > {
    const result = await this.pool.query<{
      id: string;
      name: string;
      description: string | null;
      status: string;
      updated_at: Date;
      has_draft: boolean;
      published: boolean;
    }>(
      `SELECT id, name, description, status, updated_at,
              (draft_script IS NOT NULL) AS has_draft,
              (active_version_id IS NOT NULL) AS published
       FROM workflows
       WHERE tenant_id = $1
       ORDER BY updated_at DESC`,
      [tenantId]
    );

    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description ?? undefined,
      status: row.status,
      updatedAt: row.updated_at.toISOString(),
      hasDraft: row.has_draft,
      published: row.published,
    }));
  }

  async deleteWorkflow(tenantId: string, workflowId: string): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `DELETE FROM run_steps
         WHERE run_id IN (
           SELECT id FROM runs WHERE workflow_id = $1 AND tenant_id = $2
         )`,
        [workflowId, tenantId]
      );
      await client.query(`DELETE FROM runs WHERE workflow_id = $1 AND tenant_id = $2`, [
        workflowId,
        tenantId,
      ]);
      const result = await client.query(`DELETE FROM workflows WHERE id = $1 AND tenant_id = $2`, [
        workflowId,
        tenantId,
      ]);
      await client.query('COMMIT');
      return (result.rowCount ?? 0) > 0;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

export class PostgresRunHistoryStore implements RunHistoryStore {
  constructor(private readonly pool: pg.Pool) {}

  async createRun(record: RunRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO runs (id, tenant_id, workflow_id, workflow_version_id, entrypoint_node_id,
                         status, idempotency_key, event_id, started_at, completed_at, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        record.runId,
        record.tenantId,
        record.workflowId,
        record.workflowVersionId,
        record.entrypointNodeId,
        record.status,
        record.idempotencyKey,
        record.eventId,
        record.startedAt,
        record.completedAt ?? null,
        record.error ? JSON.stringify(record.error) : null,
      ]
    );
  }

  async updateRun(runId: string, updates: Partial<RunRecord>): Promise<void> {
    const sets: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (updates.status !== undefined) {
      sets.push(`status = $${idx++}`);
      values.push(updates.status);
    }
    if (updates.completedAt !== undefined) {
      sets.push(`completed_at = $${idx++}`);
      values.push(updates.completedAt);
    }
    if (updates.error !== undefined) {
      sets.push(`error = $${idx++}`);
      values.push(updates.error ? JSON.stringify(updates.error) : null);
    }

    if (sets.length === 0) return;

    values.push(runId);
    await this.pool.query(
      `UPDATE runs SET ${sets.join(', ')} WHERE id = $${idx}`,
      values
    );
  }

  async appendStep(step: RunStepRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO run_steps (id, run_id, tenant_id, node_id, node_type, attempt, status,
                              input_context, output, error, started_at, completed_at, duration_ms)
       VALUES ($1, $2, (SELECT tenant_id FROM runs WHERE id = $2), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        step.stepId,
        step.runId,
        step.nodeId,
        step.nodeType,
        step.attempt,
        step.status,
        step.inputContext ? JSON.stringify(step.inputContext) : null,
        step.output ? JSON.stringify(step.output) : null,
        step.error ? JSON.stringify(step.error) : null,
        step.startedAt,
        step.completedAt ?? null,
        step.durationMs ?? null,
      ]
    );
  }

  async checkIdempotency(tenantId: string, idempotencyKey: string): Promise<string | null> {
    const result = await this.pool.query<{ run_id: string }>(
      `SELECT run_id FROM idempotency_keys WHERE tenant_id = $1 AND idempotency_key = $2`,
      [tenantId, idempotencyKey]
    );
    return result.rows[0]?.run_id ?? null;
  }

  async registerIdempotency(
    tenantId: string,
    idempotencyKey: string,
    runId: string
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO idempotency_keys (tenant_id, idempotency_key, run_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
      [tenantId, idempotencyKey, runId]
    );
  }

  async getRun(runId: string): Promise<RunRecord | null> {
    const result = await this.pool.query<{
      id: string;
      tenant_id: string;
      workflow_id: string;
      workflow_version_id: string;
      entrypoint_node_id: string;
      status: RunStatus;
      idempotency_key: string;
      event_id: string;
      started_at: Date;
      completed_at: Date | null;
      error: ErrorEnvelope | null;
    }>(`SELECT * FROM runs WHERE id = $1`, [runId]);

    const row = result.rows[0];
    if (!row) return null;

    return {
      runId: row.id,
      tenantId: row.tenant_id,
      workflowId: row.workflow_id,
      workflowVersionId: row.workflow_version_id,
      entrypointNodeId: row.entrypoint_node_id,
      status: row.status,
      idempotencyKey: row.idempotency_key,
      eventId: row.event_id,
      startedAt: row.started_at.toISOString(),
      completedAt: row.completed_at?.toISOString(),
      error: row.error ?? undefined,
    };
  }

  async getSteps(runId: string): Promise<RunStepRecord[]> {
    const result = await this.pool.query<{
      id: string;
      run_id: string;
      node_id: string;
      node_type: string;
      attempt: number;
      status: StepStatus;
      input_context: Record<string, unknown> | null;
      output: Record<string, unknown> | null;
      error: ErrorEnvelope | null;
      started_at: Date;
      completed_at: Date | null;
      duration_ms: number | null;
    }>(
      `SELECT * FROM run_steps WHERE run_id = $1 ORDER BY started_at ASC`,
      [runId]
    );

    return result.rows.map((row) => ({
      stepId: row.id,
      runId: row.run_id,
      nodeId: row.node_id,
      nodeType: row.node_type,
      attempt: row.attempt,
      status: row.status,
      inputContext: row.input_context ?? undefined,
      output: row.output ?? undefined,
      error: row.error ?? undefined,
      startedAt: row.started_at.toISOString(),
      completedAt: row.completed_at?.toISOString(),
      durationMs: row.duration_ms ?? undefined,
    }));
  }

  async appendUsageEvent(
    tenantId: string,
    eventType: string,
    payload: Record<string, unknown>,
    runId?: string
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO usage_events (tenant_id, run_id, event_type, payload)
       VALUES ($1, $2, $3, $4)`,
      [tenantId, runId ?? null, eventType, JSON.stringify(payload)]
    );
  }
}

export class InMemoryWorkflowStore implements WorkflowStore {
  protected readonly versions = new Map<
    string,
    { versionId: string; script: WorkflowScript; layout?: Record<string, unknown> }
  >();
  protected readonly active = new Map<string, string>();
  protected readonly drafts = new Map<
    string,
    { script: WorkflowScript; layout: Record<string, unknown> }
  >();
  readonly meta = new Map<
    string,
    { id: string; name: string; description?: string; status: string; updatedAt?: string }
  >();

  exportSnapshot(): {
    versions: Record<string, { versionId: string; script: WorkflowScript; layout?: Record<string, unknown> }>;
    active: Record<string, string>;
    drafts: Record<string, { script: WorkflowScript; layout: Record<string, unknown> }>;
    meta: Record<
      string,
      { id: string; name: string; description?: string; status: string; updatedAt?: string }
    >;
  } {
    return {
      versions: Object.fromEntries(this.versions),
      active: Object.fromEntries(this.active),
      drafts: Object.fromEntries(this.drafts),
      meta: Object.fromEntries(this.meta),
    };
  }

  importSnapshot(snapshot: {
    versions?: Record<string, { versionId: string; script: WorkflowScript; layout?: Record<string, unknown> }>;
    active?: Record<string, string>;
    drafts?: Record<string, { script: WorkflowScript; layout: Record<string, unknown> }>;
    meta?: Record<
      string,
      { id: string; name: string; description?: string; status: string; updatedAt?: string }
    >;
  }): void {
    this.versions.clear();
    this.active.clear();
    this.drafts.clear();
    this.meta.clear();
    for (const [key, value] of Object.entries(snapshot.versions ?? {})) {
      this.versions.set(key, value);
    }
    for (const [key, value] of Object.entries(snapshot.active ?? {})) {
      this.active.set(key, value);
    }
    for (const [key, value] of Object.entries(snapshot.drafts ?? {})) {
      this.drafts.set(key, value);
    }
    for (const [key, value] of Object.entries(snapshot.meta ?? {})) {
      this.meta.set(key, value);
    }
  }

  register(tenantId: string, workflowId: string, versionId: string, script: WorkflowScript, layout?: Record<string, unknown>): void {
    const key = `${tenantId}:${versionId}`;
    this.versions.set(key, { versionId, script, layout });
    this.active.set(`${tenantId}:${workflowId}`, versionId);
    if (!this.meta.has(`${tenantId}:${workflowId}`)) {
      this.meta.set(`${tenantId}:${workflowId}`, { id: workflowId, name: script.name, status: 'active' });
    }
  }

  async getActiveVersion(
    tenantId: string,
    workflowId: string
  ): Promise<{ versionId: string; script: WorkflowScript } | null> {
    const versionId = this.active.get(`${tenantId}:${workflowId}`);
    if (!versionId) return null;
    const v = this.versions.get(`${tenantId}:${versionId}`);
    if (!v) return null;
    return { versionId: v.versionId, script: v.script };
  }

  async getVersion(
    tenantId: string,
    workflowVersionId: string
  ): Promise<{ versionId: string; script: WorkflowScript } | null> {
    const v = this.versions.get(`${tenantId}:${workflowVersionId}`);
    if (!v) return null;
    return { versionId: v.versionId, script: v.script };
  }

  async publishWorkflow(
    tenantId: string,
    workflowId: string,
    script: WorkflowScript,
    layout?: Record<string, unknown>
  ): Promise<string> {
    const versionId = `version-${Date.now()}`;
    this.register(tenantId, workflowId, versionId, script, layout);
    this.drafts.delete(`${tenantId}:${workflowId}`);
    const meta = this.meta.get(`${tenantId}:${workflowId}`);
    if (meta) meta.status = 'active';
    return versionId;
  }

  async saveDraft(
    tenantId: string,
    workflowId: string,
    script: WorkflowScript,
    layout: Record<string, unknown>
  ): Promise<void> {
    this.drafts.set(`${tenantId}:${workflowId}`, { script, layout });
    const meta = this.meta.get(`${tenantId}:${workflowId}`);
    if (meta) {
      meta.updatedAt = new Date().toISOString();
      if (meta.name !== script.name) meta.name = script.name;
    }
  }

  async getDraft(
    tenantId: string,
    workflowId: string
  ): Promise<{ script: WorkflowScript; layout: Record<string, unknown> } | null> {
    return this.drafts.get(`${tenantId}:${workflowId}`) ?? null;
  }

  async getActiveWithLayout(
    tenantId: string,
    workflowId: string
  ): Promise<{ versionId: string; script: WorkflowScript; layout: Record<string, unknown> | null } | null> {
    const versionId = this.active.get(`${tenantId}:${workflowId}`);
    if (!versionId) return null;
    const v = this.versions.get(`${tenantId}:${versionId}`);
    if (!v) return null;
    return { versionId: v.versionId, script: v.script, layout: v.layout ?? null };
  }

  async createWorkflow(
    tenantId: string,
    workflowId: string,
    name: string,
    description?: string
  ): Promise<void> {
    this.meta.set(`${tenantId}:${workflowId}`, {
      id: workflowId,
      name,
      description,
      status: 'draft',
      updatedAt: new Date().toISOString(),
    });
  }

  async createNewWorkflow(tenantId: string, name: string): Promise<{ id: string }> {
    const { randomUUID } = await import('node:crypto');
    const id = randomUUID();
    await this.createWorkflow(tenantId, id, name);
    return { id };
  }

  async listWorkflows(
    tenantId: string
  ): Promise<
    Array<{
      id: string;
      name: string;
      description?: string;
      status: string;
      updatedAt?: string;
      hasDraft?: boolean;
      published?: boolean;
    }>
  > {
    const results: Array<{
      id: string;
      name: string;
      description?: string;
      status: string;
      updatedAt?: string;
      hasDraft?: boolean;
      published?: boolean;
    }> = [];

    for (const [key, meta] of this.meta.entries()) {
      if (!key.startsWith(`${tenantId}:`)) continue;
      const workflowId = meta.id;
      results.push({
        id: workflowId,
        name: meta.name,
        description: meta.description,
        status: meta.status,
        updatedAt: meta.updatedAt,
        hasDraft: this.drafts.has(key),
        published: this.active.has(key),
      });
    }

    return results.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  async deleteWorkflow(tenantId: string, workflowId: string): Promise<boolean> {
    const key = `${tenantId}:${workflowId}`;
    if (!this.meta.has(key)) {
      return false;
    }

    for (const [versionKey, version] of [...this.versions.entries()]) {
      if (versionKey.startsWith(`${tenantId}:`) && version.script.id === workflowId) {
        this.versions.delete(versionKey);
      }
    }

    this.meta.delete(key);
    this.drafts.delete(key);
    this.active.delete(key);
    return true;
  }

  async getWorkflowMeta(
    tenantId: string,
    workflowId: string
  ): Promise<{ id: string; name: string; description?: string; status: string } | null> {
    return this.meta.get(`${tenantId}:${workflowId}`) ?? null;
  }

  async getTenantIdForWorkflow(workflowId: string): Promise<string | null> {
    for (const key of this.meta.keys()) {
      const separator = key.indexOf(':');
      if (separator === -1) continue;
      const wfId = key.slice(separator + 1);
      if (wfId === workflowId) return key.slice(0, separator);
    }
    return null;
  }
}

export class InMemoryRunHistoryStore implements RunHistoryStore {
  readonly runs = new Map<string, RunRecord>();
  readonly steps: RunStepRecord[] = [];
  readonly idempotency = new Map<string, string>();

  async createRun(record: RunRecord): Promise<void> {
    this.runs.set(record.runId, record);
  }

  async updateRun(runId: string, updates: Partial<RunRecord>): Promise<void> {
    const existing = this.runs.get(runId);
    if (existing) {
      this.runs.set(runId, { ...existing, ...updates });
    }
  }

  async appendStep(step: RunStepRecord): Promise<void> {
    this.steps.push(step);
  }

  async checkIdempotency(tenantId: string, idempotencyKey: string): Promise<string | null> {
    return this.idempotency.get(`${tenantId}:${idempotencyKey}`) ?? null;
  }

  async registerIdempotency(
    tenantId: string,
    idempotencyKey: string,
    runId: string
  ): Promise<void> {
    this.idempotency.set(`${tenantId}:${idempotencyKey}`, runId);
  }
}

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { WorkflowScript } from '@flowforge/contracts';
import { InMemoryWorkflowStore } from './postgres.js';

export class FileBackedWorkflowStore extends InMemoryWorkflowStore {
  private persistQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    super();
  }

  async init(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, 'utf-8');
      this.importSnapshot(JSON.parse(raw) as ReturnType<InMemoryWorkflowStore['exportSnapshot']>);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        throw err;
      }
    }
  }

  private schedulePersist(): Promise<void> {
    this.persistQueue = this.persistQueue
      .then(() => this.persist())
      .catch((err) => {
        console.error('[FileBackedWorkflowStore] persist failed:', err);
      });
    return this.persistQueue;
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const payload = JSON.stringify(this.exportSnapshot(), null, 2);
    await writeFile(this.filePath, payload, 'utf-8');
  }

  override register(
    tenantId: string,
    workflowId: string,
    versionId: string,
    script: WorkflowScript,
    layout?: Record<string, unknown>
  ): void {
    super.register(tenantId, workflowId, versionId, script, layout);
    void this.schedulePersist();
  }

  override async publishWorkflow(
    tenantId: string,
    workflowId: string,
    script: WorkflowScript,
    layout?: Record<string, unknown>
  ): Promise<string> {
    const versionId = await super.publishWorkflow(tenantId, workflowId, script, layout);
    await this.schedulePersist();
    return versionId;
  }

  override async saveDraft(
    tenantId: string,
    workflowId: string,
    script: WorkflowScript,
    layout: Record<string, unknown>
  ): Promise<void> {
    await super.saveDraft(tenantId, workflowId, script, layout);
    await this.schedulePersist();
  }

  override async createWorkflow(
    tenantId: string,
    workflowId: string,
    name: string,
    description?: string
  ): Promise<void> {
    await super.createWorkflow(tenantId, workflowId, name, description);
    await this.schedulePersist();
  }

  override async createNewWorkflow(tenantId: string, name: string): Promise<{ id: string }> {
    const created = await super.createNewWorkflow(tenantId, name);
    await this.schedulePersist();
    return created;
  }

  override async deleteWorkflow(tenantId: string, workflowId: string): Promise<boolean> {
    const deleted = await super.deleteWorkflow(tenantId, workflowId);
    if (deleted) {
      await this.schedulePersist();
    }
    return deleted;
  }
}

export interface TriggerListenSession {
  workflowId: string;
  nodeId: string;
  published: boolean;
  startedAt: string;
}

function sessionKey(workflowId: string, nodeId: string): string {
  return `${workflowId}:${nodeId}`;
}

export class TriggerListenStore {
  private readonly sessions = new Map<string, TriggerListenSession>();

  list(workflowId: string): TriggerListenSession[] {
    return [...this.sessions.values()]
      .filter((session) => session.workflowId === workflowId)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  /** @deprecated Use list() — returns first session if any */
  get(workflowId: string): TriggerListenSession | null {
    return this.list(workflowId)[0] ?? null;
  }

  start(workflowId: string, nodeId: string, published: boolean): TriggerListenSession {
    const existing = this.sessions.get(sessionKey(workflowId, nodeId));
    const session: TriggerListenSession = {
      workflowId,
      nodeId,
      published,
      startedAt: existing?.startedAt ?? new Date().toISOString(),
    };
    this.sessions.set(sessionKey(workflowId, nodeId), session);
    return session;
  }

  stopNode(workflowId: string, nodeId: string): boolean {
    return this.sessions.delete(sessionKey(workflowId, nodeId));
  }

  stop(workflowId: string): number {
    const sessions = this.list(workflowId);
    for (const session of sessions) {
      this.sessions.delete(sessionKey(workflowId, session.nodeId));
    }
    return sessions.length;
  }

  setPublishedAll(workflowId: string, published: boolean): TriggerListenSession[] {
    const updated: TriggerListenSession[] = [];
    for (const session of this.list(workflowId)) {
      const next = { ...session, published };
      this.sessions.set(sessionKey(workflowId, session.nodeId), next);
      updated.push(next);
    }
    return updated;
  }

  /** @deprecated Use setPublishedAll */
  setPublished(workflowId: string, published: boolean): TriggerListenSession | null {
    const updated = this.setPublishedAll(workflowId, published);
    return updated[0] ?? null;
  }
}

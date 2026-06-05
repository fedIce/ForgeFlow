export interface GooglePollCursor {
  gmailMessageIds?: string[];
  sheetRowCount?: number;
}

export class GooglePollCursorStore {
  private readonly cursors = new Map<string, GooglePollCursor>();

  private key(workflowId: string, nodeId: string): string {
    return `${workflowId}:${nodeId}`;
  }

  get(workflowId: string, nodeId: string): GooglePollCursor {
    return this.cursors.get(this.key(workflowId, nodeId)) ?? {};
  }

  set(workflowId: string, nodeId: string, cursor: GooglePollCursor): void {
    this.cursors.set(this.key(workflowId, nodeId), cursor);
  }

  clearWorkflow(workflowId: string): void {
    for (const key of this.cursors.keys()) {
      if (key.startsWith(`${workflowId}:`)) {
        this.cursors.delete(key);
      }
    }
  }
}

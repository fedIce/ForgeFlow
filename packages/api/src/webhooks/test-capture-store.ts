export interface WebhookCaptureEvent {
  workflowId: string;
  nodeId: string;
  pathSuffix: string;
  method: string;
  payload: Record<string, unknown>;
  output: Record<string, unknown>;
  receivedAt: string;
}

type Waiter = {
  resolve: (event: WebhookCaptureEvent) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class WebhookTestCaptureStore {
  private readonly waiters = new Map<string, Waiter>();
  private readonly lastEvents = new Map<string, WebhookCaptureEvent>();

  private key(workflowId: string, nodeId: string): string {
    return `${workflowId}:${nodeId}`;
  }

  capture(event: WebhookCaptureEvent): void {
    const captureKey = this.key(event.workflowId, event.nodeId);
    this.lastEvents.set(captureKey, event);

    const pending = this.waiters.get(captureKey);
    if (!pending) return;

    this.waiters.delete(captureKey);
    this.lastEvents.delete(captureKey);
    clearTimeout(pending.timer);
    pending.resolve(event);
  }

  waitForEvent(workflowId: string, nodeId: string, timeoutMs: number): Promise<WebhookCaptureEvent | null> {
    const captureKey = this.key(workflowId, nodeId);
    const last = this.lastEvents.get(captureKey);
    if (last) {
      this.lastEvents.delete(captureKey);
      return Promise.resolve(last);
    }

    const existing = this.waiters.get(captureKey);
    if (existing) {
      clearTimeout(existing.timer);
      existing.resolve(null as unknown as WebhookCaptureEvent);
    }

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.waiters.get(captureKey)?.resolve === resolve) {
          this.waiters.delete(captureKey);
        }
        resolve(null);
      }, timeoutMs);

      const waiter: Waiter = {
        resolve: (event) => {
          clearTimeout(timer);
          resolve(event);
        },
        timer,
      };

      this.waiters.set(captureKey, waiter);
    });
  }

  clearWaiters(workflowId: string, nodeId: string): void {
    const captureKey = this.key(workflowId, nodeId);
    const pending = this.waiters.get(captureKey);
    if (!pending) return;

    this.waiters.delete(captureKey);
    clearTimeout(pending.timer);
    pending.resolve(null as unknown as WebhookCaptureEvent);
  }
}

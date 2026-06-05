export function webhookPathSuffix(config: Record<string, unknown> | undefined, nodeId: string): string {
  const raw = String(config?.path ?? '').trim();
  const segment = raw || nodeId;
  return segment.replace(/^\/+/, '');
}

export function normalizeHookPathSuffix(pathSuffix: string): string {
  return pathSuffix.replace(/^\/+/, '').replace(/\/+$/, '');
}

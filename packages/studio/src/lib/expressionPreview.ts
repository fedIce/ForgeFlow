export const TOKEN_PATTERN = /\{\{([^}]+)\}\}/g;

export function previewExpression(
  expression: string,
  context: Record<string, unknown>
): string {
  if (!expression.trim()) return '';

  const matches = [...expression.matchAll(TOKEN_PATTERN)];
  if (matches.length === 0) return expression;

  if (matches.length === 1 && matches[0]![0] === expression) {
    const resolved = resolvePath(matches[0]![1]!.trim(), context);
    return formatPreviewValue(resolved);
  }

  return expression.replace(TOKEN_PATTERN, (_, path: string) => {
    const resolved = resolvePath(path.trim(), context);
    if (resolved === null || resolved === undefined) return '[Execute previous nodes for preview]';
    return formatPreviewValue(resolved);
  });
}

function resolvePath(path: string, context: Record<string, unknown>): unknown {
  const segments = path.split('.');
  let current: unknown = context;
  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function formatPreviewValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

export function buildPreviewContext(
  upstream: Array<{ nodeId: string; sample: Record<string, unknown> }>
): Record<string, unknown> {
  const context: Record<string, unknown> = {};
  for (const { nodeId, sample } of upstream) {
    context[nodeId] = { output: sample };
  }
  return context;
}

export function extractWidgetToken(
  headers: Record<string, string | string[] | undefined>,
  body: Record<string, unknown> | undefined
): string | null {
  const headerToken = headers['x-flowforge-widget-token'] ?? headers['x-widget-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  if (Array.isArray(headerToken) && headerToken[0]?.trim()) {
    return headerToken[0].trim();
  }

  const bodyToken = body?.token;
  if (typeof bodyToken === 'string' && bodyToken.trim()) {
    return bodyToken.trim();
  }

  return null;
}

export function isOriginAllowed(origin: string | undefined, allowedOrigins: string[]): boolean {
  const normalized = origin === 'null' ? undefined : origin;
  if (!normalized) return true;
  if (allowedOrigins.length === 0 || allowedOrigins.includes('*')) return true;
  return allowedOrigins.includes(normalized);
}

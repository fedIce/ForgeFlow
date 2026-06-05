import type { Request } from 'express';

export function buildInboundPayload(req: Request): Record<string, unknown> {
  const headers: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) {
      headers[key] = value;
    }
  }

  const query = { ...(req.query as Record<string, unknown>) };

  let body: unknown = req.body;
  if (body === undefined || body === null) {
    body = {};
  } else if (typeof body === 'string' && body.trim()) {
    try {
      body = JSON.parse(body);
    } catch {
      /* keep raw string body */
    }
  }

  return { headers, query, body: body as unknown };
}

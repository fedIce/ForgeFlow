interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailBodyPart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailBodyPart[];
}

interface GmailMessagePayload extends GmailBodyPart {
  headers?: GmailHeader[];
}

function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function headerValue(headers: GmailHeader[] | undefined, name: string): string {
  const match = headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase());
  return match?.value ?? '';
}

function extractBodyText(payload: GmailMessagePayload | undefined): string {
  if (!payload) return '';
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  for (const part of payload.parts ?? []) {
    if (part.mimeType === 'text/plain' && part.body?.data) {
      return decodeBase64Url(part.body.data);
    }
  }
  for (const part of payload.parts ?? []) {
    if (part.mimeType === 'text/html' && part.body?.data) {
      return decodeBase64Url(part.body.data);
    }
  }
  return '';
}

export function normalizeGmailMessage(messageId: string, payload: GmailMessagePayload): Record<string, unknown> {
  const from = headerValue(payload.headers, 'From');
  const to = headerValue(payload.headers, 'To');
  const subject = headerValue(payload.headers, 'Subject');
  const bodyText = extractBodyText(payload).trim();

  return {
    from,
    to,
    subject,
    body_text: bodyText,
    provider_event_id: messageId,
    body: {
      from,
      to,
      subject,
      body: bodyText,
      provider_event_id: messageId,
      channel: 'email',
      provider: 'gmail',
    },
    headers: {},
    query: {},
    _ingress: { channel: 'email', provider: 'gmail' },
  };
}

export async function listGmailMessageIds(input: {
  accessToken: string;
  query?: string;
  maxResults?: number;
  fetchImpl?: typeof fetch;
}): Promise<string[]> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const params = new URLSearchParams();
  if (input.query) params.set('q', input.query);
  params.set('maxResults', String(input.maxResults ?? 10));

  const res = await fetchImpl(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
    { headers: { Authorization: `Bearer ${input.accessToken}` } }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail list failed: ${err}`);
  }

  const body = (await res.json()) as { messages?: Array<{ id?: string }> };
  return (body.messages ?? [])
    .map((message) => message.id)
    .filter((id): id is string => Boolean(id));
}

export async function getGmailMessage(input: {
  accessToken: string;
  messageId: string;
  fetchImpl?: typeof fetch;
}): Promise<Record<string, unknown>> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const res = await fetchImpl(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(input.messageId)}?format=full`,
    { headers: { Authorization: `Bearer ${input.accessToken}` } }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail get message failed: ${err}`);
  }

  const body = (await res.json()) as { id?: string; payload?: GmailMessagePayload };
  return normalizeGmailMessage(body.id ?? input.messageId, body.payload ?? {});
}

export async function pollGmailInboundMessages(input: {
  accessToken: string;
  query?: string;
  seenMessageIds?: Set<string>;
  maxResults?: number;
  fetchImpl?: typeof fetch;
}): Promise<Array<Record<string, unknown>>> {
  const ids = await listGmailMessageIds({
    accessToken: input.accessToken,
    query: input.query ?? 'is:unread',
    maxResults: input.maxResults ?? 10,
    fetchImpl: input.fetchImpl,
  });

  const unseenIds = ids.filter((id) => !input.seenMessageIds?.has(id));
  const messages: Array<Record<string, unknown>> = [];
  for (const messageId of unseenIds) {
    messages.push(
      await getGmailMessage({
        accessToken: input.accessToken,
        messageId,
        fetchImpl: input.fetchImpl,
      })
    );
  }
  return messages;
}

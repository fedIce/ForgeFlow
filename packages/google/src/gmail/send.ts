function encodeBase64Url(value: string): string {
  return Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function buildRawEmail(input: {
  to: string;
  subject: string;
  body: string;
  htmlBody?: string;
}): string {
  const lines = [
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    'MIME-Version: 1.0',
  ];

  if (input.htmlBody) {
    lines.push('Content-Type: text/html; charset=UTF-8');
    lines.push('');
    lines.push(input.htmlBody);
  } else {
    lines.push('Content-Type: text/plain; charset=UTF-8');
    lines.push('');
    lines.push(input.body);
  }

  return lines.join('\r\n');
}

export async function sendGmailMessage(input: {
  accessToken: string;
  to: string;
  subject: string;
  body: string;
  htmlBody?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ messageId: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const raw = buildRawEmail(input);
  const res = await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encodeBase64Url(raw) }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail send failed: ${err}`);
  }

  const body = (await res.json()) as { id?: string };
  return { messageId: body.id ?? 'unknown' };
}

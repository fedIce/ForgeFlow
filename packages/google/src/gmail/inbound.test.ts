import { describe, expect, it } from 'vitest';
import { normalizeGmailMessage } from './inbound.js';

describe('normalizeGmailMessage', () => {
  it('extracts headers and body text', () => {
    const output = normalizeGmailMessage('msg-1', {
      headers: [
        { name: 'From', value: 'Alice <alice@example.com>' },
        { name: 'To', value: 'you@example.com' },
        { name: 'Subject', value: 'Hello' },
      ],
      body: { data: Buffer.from('Hi there', 'utf8').toString('base64') },
    });

    expect(output.subject).toBe('Hello');
    expect(output.from).toBe('Alice <alice@example.com>');
    expect(output.body_text).toBe('Hi there');
    expect(output.provider_event_id).toBe('msg-1');
  });
});

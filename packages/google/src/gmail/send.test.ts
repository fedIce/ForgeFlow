import { describe, expect, it, vi } from 'vitest';
import { sendGmailMessage } from './send.js';

describe('sendGmailMessage', () => {
  it('posts to Gmail API with encoded raw message', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ id: 'msg-123' }),
    })) as unknown as typeof fetch;

    const result = await sendGmailMessage({
      accessToken: 'token',
      to: 'guest@example.com',
      subject: 'Hello',
      body: 'Test body',
      fetchImpl,
    });

    expect(result.messageId).toBe('msg-123');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      expect.objectContaining({ method: 'POST' })
    );
  });
});

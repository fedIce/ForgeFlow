import { describe, expect, it } from 'vitest';
import { resolveWhatsAppChannelReply } from './extract-whatsapp-reply.js';

describe('resolveWhatsAppChannelReply', () => {
  it('reads whatsapp reply from agent tool calls', () => {
    const reply = resolveWhatsAppChannelReply(
      {
        agent_1: {
          status: 'success',
          output: {
            toolCalls: [
              {
                toolNodeId: 'wa_reply_1',
                output: { messageText: 'Hello there', channel: 'whatsapp' },
              },
            ],
          },
        },
      },
      {
        id: 'wf',
        name: 'wf',
        schemaVersion: '1.0.0',
        entrypoints: ['trigger_1'],
        nodes: [{ id: 'wa_reply_1', type: 'action.whatsapp.reply' }],
        edges: [],
      },
      {
        manifestLookup: {
          getChannelDelivery(nodeType: string) {
            return nodeType === 'action.whatsapp.reply' ? 'whatsapp' : undefined;
          },
        },
      }
    );

    expect(reply?.messageText).toBe('Hello there');
  });
});

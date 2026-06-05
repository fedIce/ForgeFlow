import { describe, expect, it } from 'vitest';
import { normalizeWhatsAppWebInbound, jidToPhone } from './normalize-message.js';
import {
  buildWhatsAppWebSessionKey,
  parseWhatsAppWebSessionKey,
  sanitizeAuthDirSegment,
} from './session-key.js';
import { extractWhatsAppWebTargetsFromScript } from './session-manager.js';

describe('session-key', () => {
  it('builds and parses session keys', () => {
    const key = buildWhatsAppWebSessionKey({
      tenantId: 'tenant-1',
      workflowId: 'wf-1',
      nodeId: 'node-1',
    });
    expect(key).toBe('tenant-1:wf-1:node-1');
    expect(parseWhatsAppWebSessionKey(key)).toEqual({
      tenantId: 'tenant-1',
      workflowId: 'wf-1',
      nodeId: 'node-1',
    });
  });

  it('sanitizes auth dir segments', () => {
    expect(sanitizeAuthDirSegment('tenant:wf/node')).toBe('tenant_wf_node');
  });
});

describe('normalizeWhatsAppWebInbound', () => {
  it('normalizes JIDs and message fields', () => {
    const normalized = normalizeWhatsAppWebInbound({
      fromJid: '15551234567@s.whatsapp.net',
      toJid: '15559876543:12@s.whatsapp.net',
      body: 'Hello',
      messageId: 'msg-1',
      raw: { pushName: 'Alice' },
    });

    expect(jidToPhone('15551234567@s.whatsapp.net')).toBe('15551234567');
    expect(normalized.from).toBe('15551234567');
    expect(normalized.to).toBe('15559876543');
    expect(normalized.body).toBe('Hello');
    expect(normalized.provider).toBe('whatsapp-web');
    expect(normalized.provider_event_id).toBe('msg-1');
  });
});

describe('extractWhatsAppWebTargetsFromScript', () => {
  it('returns only web-mode whatsapp triggers', () => {
    const targets = extractWhatsAppWebTargetsFromScript(
      'tenant-1',
      {
        id: 'wf-1',
        nodes: [
          { id: 'wa-meta', type: 'trigger.whatsapp', config: { connectionMode: 'meta', phoneNumberId: '1' } },
          { id: 'wa-web', type: 'trigger.whatsapp', config: { connectionMode: 'web' } },
          { id: 'other', type: 'trigger.webhook', config: {} },
        ],
      },
      true
    );

    expect(targets).toEqual([
      {
        tenantId: 'tenant-1',
        workflowId: 'wf-1',
        nodeId: 'wa-web',
        published: true,
      },
    ]);
  });
});

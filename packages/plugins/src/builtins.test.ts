import { describe, expect, it } from 'vitest';
import { manifestValidator } from '@flowforge/plugin-sdk';
import {
  actionTransformHandler,
  actionWhatsappReplyHandler,
  buildTransformOutput,
  buildWebhookTriggerOutput,
  builtinPlugins,
  createBuiltinRegistry,
} from '../src/index.js';

describe('Built-in plugins', () => {
  it('registers all built-in plugins', () => {
    const registry = createBuiltinRegistry();
    expect(registry.list()).toHaveLength(25);
  });

  it('validates all built-in manifests', () => {
    for (const plugin of builtinPlugins) {
      expect(() => manifestValidator.validateManifest(plugin.manifest)).not.toThrow();
    }
  });

  it('covers all fixture node types', () => {
    const registry = createBuiltinRegistry();
    const types = [
      'trigger.webhook',
      'trigger.sms.twilio',
      'trigger.voice.twilio',
      'trigger.whatsapp',
      'trigger.email.inbound',
      'trigger.gmail.inbound',
      'trigger.google.sheets',
      'trigger.chat',
      'action.transform',
      'action.notify',
      'action.validate',
      'action.validate.booking',
      'action.booking.confirm',
      'action.restaurant.notify',
      'action.call.log',
      'action.voice.respond',
      'action.voice.speak',
      'action.whatsapp.reply',
      'action.log',
      'action.gmail.send',
      'action.google.sheets',
      'action.aggregate',
    ];
    for (const type of types) {
      expect(registry.has(type)).toBe(true);
    }
  });
  it('whatsapp reply returns messageText for channel delivery', async () => {
    const result = await actionWhatsappReplyHandler({
      runId: 'r',
      nodeId: 'n',
      nodeType: 'action.whatsapp.reply',
      tenantId: 't',
      inputContext: { message: 'Thanks for your message!' },
    });
    expect(result.status).toBe('success');
    expect(result.output).toMatchObject({
      messageText: 'Thanks for your message!',
      channel: 'whatsapp',
    });
  });
});

describe('action.transform output', () => {
  it('passes through and normalizes arbitrary fields', () => {
    expect(
      buildTransformOutput({
        first_name: '  alice  ',
        count: '4',
        active: true,
      })
    ).toEqual({
      first_name: 'alice',
      count: 4,
      active: true,
    });
  });

  it('applies uppercase aliases from config', () => {
    expect(
      buildTransformOutput(
        { customer_name: '  alice  ', party_size: 4 },
        { uppercaseAliases: { customer_name: 'formatted_name' } }
      )
    ).toEqual({
      customer_name: 'alice',
      formatted_name: 'ALICE',
      party_size: 4,
    });
  });

  it('coerces numeric strings through the handler', async () => {
    const result = await actionTransformHandler({
      runId: 'r',
      nodeId: 'n',
      nodeType: 'action.transform',
      tenantId: 't',
      attempt: 1,
      config: { uppercaseAliases: { customer_name: 'formatted_name' } },
      inputContext: { customer_name: 'Bob', party_size: '2' },
      upstreamOutputs: {},
    });
    expect(result.output).toEqual({
      customer_name: 'Bob',
      formatted_name: 'BOB',
      party_size: 2,
    });
  });

  it('keeps invalid numeric strings as strings', () => {
    expect(
      buildTransformOutput(
        { customer_name: 'Eve', party_size: 'n/a' },
        { uppercaseAliases: { customer_name: 'formatted_name' } }
      )
    ).toEqual({
      customer_name: 'Eve',
      formatted_name: 'EVE',
      party_size: 'n/a',
    });
  });
});

describe('trigger.webhook output', () => {
  it('flattens nested body fields for downstream token resolution', () => {
    const output = buildWebhookTriggerOutput(
      { body: { customer_name: 'Carol', party_size: 3 } },
      { _webhook: { method: 'POST', path: '/x' } }
    );
    expect(output.customer_name).toBe('Carol');
    expect(output.party_size).toBe(3);
    expect(output.body).toEqual({ customer_name: 'Carol', party_size: 3 });
  });

  it('normalizes provider voice fields with body_text and nested body.body', () => {
    const output = buildWebhookTriggerOutput(
      {
        from: '+15017122661',
        to: '+15558675310',
        body_text: 'Table for two',
        provider_event_id: 'CA-1',
      },
      { _ingress: { channel: 'voice' } }
    );

    expect(output.body_text).toBe('Table for two');
    expect(output.provider_event_id).toBe('CA-1');
  });
});

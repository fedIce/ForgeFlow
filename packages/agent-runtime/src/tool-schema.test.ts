import { describe, expect, it } from 'vitest';
import { buildToolSchema, mergeToolInvocation, isAutofillEnabled } from './tool-schema.js';
import type { PluginManifest } from '@flowforge/plugin-sdk';

const manifest: PluginManifest = {
  id: 'action.notify',
  name: 'Notify',
  version: '1.0.0',
  category: 'action',
  compatibleWorkflowSchema: ['1.0.0'],
  entry: './handler.js',
  ai_hints: { natural_language_keywords: ['notify'], purpose_description: 'notify' },
  inputs: {
    properties: { message: { type: 'string' } },
    required: ['message'],
  },
  outputs: { properties: { sent: { type: 'boolean' } } },
  configSchema: {
    type: 'object',
    properties: {
      credentialRef: { type: 'string' },
      channel: { type: 'string', title: 'Channel' },
    },
  },
  agentCapabilities: { toolCapable: true },
};

describe('tool schema autofill', () => {
  it('includes auto config fields when autofill enabled', () => {
    const schema = buildToolSchema({
      node: { id: 'node_action_1', type: 'action.notify', config: {} },
      manifest,
      autofillEnabled: true,
    });
    expect(schema.parameters.properties).toHaveProperty('message');
    expect(schema.parameters.properties).toHaveProperty('config.channel');
    expect(schema.parameters.properties).not.toHaveProperty('config.credentialRef');
  });

  it('merges llm config args when autofill enabled', () => {
    const merged = mergeToolInvocation({
      node: { id: 'n1', type: 'action.notify', config: { channel: 'email' } },
      manifest,
      llmArgs: { message: 'hello', 'config.channel': 'sms' },
      autofillEnabled: true,
    });
    expect(merged.inputContext.message).toBe('hello');
    expect(merged.config.channel).toBe('sms');
    expect(merged.autofilledFields).toContain('channel');
  });

  it('respects per-tool autofill disable', () => {
    expect(
      isAutofillEnabled(true, {
        id: 'n1',
        type: 'action.notify',
        config: { allowAgentAutofill: false },
      })
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  extractVoiceRespondOutput,
  resolveVoiceChannelReply,
  type ManifestLookup,
} from './extract-voice-respond.js';

const manifestLookup: ManifestLookup = {
  getChannelDelivery(nodeType: string) {
    if (nodeType === 'action.voice.speak') return 'voice';
    return undefined;
  },
};

describe('resolveVoiceChannelReply', () => {
  it('reads action.voice.respond output by node id', () => {
    const result = resolveVoiceChannelReply(
      {
        node_respond: {
          status: 'success',
          output: { speakText: 'Hello caller', endCall: false },
        },
      },
      {
        schemaVersion: '1.0.0',
        id: 'wf',
        name: 'Test',
        entrypoints: ['node_trigger_1'],
        nodes: [{ id: 'node_respond', type: 'action.voice.respond', config: {} }],
        edges: [],
      },
      { respondNodeId: 'node_respond' }
    );

    expect(result).toEqual({ speakText: 'Hello caller', endCall: false });
  });

  it('reads voice speak tool from agent toolCalls via manifest lookup', () => {
    const script = {
      schemaVersion: '1.0.0' as const,
      id: 'wf',
      name: 'Test',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: {} },
        { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
        { id: 'node_validate_1', type: 'action.validate.booking', config: {} },
      ],
      edges: [],
    };

    const result = resolveVoiceChannelReply(
      {
        node_ai_1: {
          status: 'success',
          output: {
            text: 'Internal reasoning',
            toolCalls: [
              {
                toolNodeId: 'node_validate_1',
                output: { valid: true },
              },
              {
                toolNodeId: 'node_voice_speak_1',
                output: { speakText: 'Your table for two is reserved.', endCall: false },
              },
            ],
          },
        },
      },
      script,
      { manifestLookup }
    );

    expect(result).toEqual({ speakText: 'Your table for two is reserved.', endCall: false });
  });

  it('prefers execution-chain speakText over agent toolCalls', () => {
    const result = resolveVoiceChannelReply(
      {
        node_respond: {
          status: 'success',
          output: { speakText: 'From execution chain', endCall: true },
        },
        node_ai_1: {
          status: 'success',
          output: {
            toolCalls: [
              {
                toolNodeId: 'node_voice_speak_1',
                output: { speakText: 'From tool', endCall: false },
              },
            ],
          },
        },
      },
      {
        schemaVersion: '1.0.0',
        id: 'wf',
        name: 'Test',
        entrypoints: ['node_trigger_1'],
        nodes: [
          { id: 'node_respond', type: 'action.voice.respond', config: {} },
          { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
        ],
        edges: [],
      },
      { manifestLookup }
    );

    expect(result?.speakText).toBe('From execution chain');
  });

  it('falls back to agent text when no speak tool was called', () => {
    const result = resolveVoiceChannelReply(
      {
        node_ai_1: {
          status: 'success',
          output: { text: 'Fallback reply', toolCalls: [] },
        },
      },
      undefined
    );

    expect(result).toEqual({ speakText: 'Fallback reply', endCall: false });
  });
});

describe('extractVoiceRespondOutput', () => {
  it('remains compatible as alias for resolveVoiceChannelReply', () => {
    const result = extractVoiceRespondOutput(
      {
        node_respond: {
          status: 'success',
          output: { speakText: 'Nested', endCall: true },
        },
      },
      undefined,
      'node_respond'
    );

    expect(result).toEqual({ speakText: 'Nested', endCall: true });
  });
});

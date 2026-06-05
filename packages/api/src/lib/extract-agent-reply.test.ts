import { describe, expect, it } from 'vitest';
import type { WorkflowScript } from '@flowforge/contracts';
import { extractAgentReplyFromRunSteps } from './extract-agent-reply.js';

const script: WorkflowScript = {
  id: 'wf-1',
  version: 1,
  entrypoints: ['node_trigger_2', 'node_trigger_1'],
  nodes: [
    { id: 'node_trigger_1', type: 'trigger.voice.twilio', config: {} },
    { id: 'node_trigger_2', type: 'trigger.chat', config: {} },
    { id: 'node_ai_1', type: 'ai_agent.tools', config: {} },
    { id: 'node_action_1', type: 'action.voice.respond', config: {} },
    { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
  ],
  edges: [
    {
      id: 'e1',
      sourceNode: 'node_trigger_2',
      targetNode: 'node_ai_1',
      sourceHandle: 'onSuccess',
    },
    {
      id: 'e2',
      sourceNode: 'node_ai_1',
      targetNode: 'node_action_1',
      sourceHandle: 'onSuccess',
    },
  ],
};

describe('extractAgentReplyFromRunSteps', () => {
  it('returns agent text scoped to chat entrypoint', () => {
    const reply = extractAgentReplyFromRunSteps(
      script,
      {
        node_ai_1: { status: 'success', output: { text: 'Hello from chat.' } },
      },
      'node_trigger_2'
    );
    expect(reply).toBe('Hello from chat.');
  });

  it('returns speakText from voice respond when agent text is empty', () => {
    const reply = extractAgentReplyFromRunSteps(
      script,
      {
        node_ai_1: { status: 'success', output: { text: '' } },
        node_action_1: {
          status: 'success',
          output: { speakText: 'How can I help with your reservation?' },
        },
      },
      'node_trigger_2'
    );
    expect(reply).toBe('How can I help with your reservation?');
  });

  it('returns speakText from voice speak toolCalls when agent text is empty', () => {
    const reply = extractAgentReplyFromRunSteps(
      script,
      {
        node_ai_1: {
          status: 'success',
          output: {
            text: '',
            toolCalls: [
              {
                toolNodeId: 'node_voice_speak_1',
                output: { speakText: 'Table for two at seven works.' },
              },
            ],
          },
        },
      },
      'node_trigger_2'
    );
    expect(reply).toBe('Table for two at seven works.');
  });
});

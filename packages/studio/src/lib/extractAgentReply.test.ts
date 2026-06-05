import { describe, expect, it } from 'vitest';
import type { CanvasDocument } from '@flowforge/canvas-core';
import {
  chainHasSuccessfulAgent,
  extractAgentReplyFromChain,
} from './extractAgentReply';

const multiTriggerCanvas: CanvasDocument = {
  workflowId: 'wf-1',
  nodes: [
    { id: 'node_trigger_1', type: 'trigger.voice.twilio', position: { x: 0, y: 0 } },
    { id: 'node_trigger_2', type: 'trigger.chat', position: { x: 0, y: 120 } },
    { id: 'node_ai_1', type: 'ai_agent.tools', position: { x: 240, y: 60 } },
    { id: 'node_action_1', type: 'action.voice.respond', position: { x: 480, y: 60 } },
    { id: 'node_voice_speak_1', type: 'action.voice.speak', position: { x: 480, y: 160 } },
  ],
  edges: [
    { id: 'e1', sourceNode: 'node_trigger_2', targetNode: 'node_ai_1', sourceHandle: 'onSuccess' },
    { id: 'e2', sourceNode: 'node_ai_1', targetNode: 'node_action_1', sourceHandle: 'onSuccess' },
  ],
};

describe('extractAgentReplyFromChain', () => {
  it('returns agent text from chain output', () => {
    const reply = extractAgentReplyFromChain(
      {
        node_ai_1: {
          status: 'success',
          output: { text: 'Your table is booked for 7pm.' },
        },
      },
      [{ id: 'node_ai_1', type: 'ai_agent.tools' }]
    );
    expect(reply).toBe('Your table is booked for 7pm.');
  });

  it('returns speakText from agent toolCalls when text is empty', () => {
    const reply = extractAgentReplyFromChain(
      {
        node_ai_1: {
          status: 'success',
          output: {
            text: '',
            toolCalls: [
              {
                toolNodeId: 'node_voice_speak_1',
                name: 'voice_speak',
                output: { speakText: 'Table for two at seven works.' },
              },
            ],
          },
        },
      },
      [
        { id: 'node_ai_1', type: 'ai_agent.tools' },
        { id: 'node_voice_speak_1', type: 'action.voice.speak' },
      ]
    );
    expect(reply).toBe('Table for two at seven works.');
  });

  it('returns speakText from downstream voice respond node', () => {
    const reply = extractAgentReplyFromChain(
      {
        node_ai_1: { status: 'success', output: { text: '' } },
        node_action_1: {
          status: 'success',
          output: { speakText: 'Great, may I have a name for the reservation?' },
        },
      },
      [
        { id: 'node_ai_1', type: 'ai_agent.tools' },
        { id: 'node_action_1', type: 'action.voice.respond' },
      ],
      { triggerNodeId: 'node_trigger_2', canvas: multiTriggerCanvas }
    );
    expect(reply).toBe('Great, may I have a name for the reservation?');
  });

  it('prefers agent text over downstream voice respond', () => {
    const reply = extractAgentReplyFromChain(
      {
        node_ai_1: { status: 'success', output: { text: 'Agent reply.' } },
        node_action_1: { status: 'success', output: { speakText: 'Voice reply.' } },
      },
      [
        { id: 'node_ai_1', type: 'ai_agent.tools' },
        { id: 'node_action_1', type: 'action.voice.respond' },
      ],
      { triggerNodeId: 'node_trigger_2', canvas: multiTriggerCanvas }
    );
    expect(reply).toBe('Agent reply.');
  });

  it('finds agent output even when chat path order misses the agent node', () => {
    const disconnectedCanvas: CanvasDocument = {
      workflowId: 'wf-1',
      nodes: multiTriggerCanvas.nodes,
      edges: [],
    };
    const reply = extractAgentReplyFromChain(
      {
        node_ai_1: { status: 'success', output: { text: 'Reply from cached agent run.' } },
      },
      disconnectedCanvas.nodes,
      { triggerNodeId: 'node_trigger_2', canvas: disconnectedCanvas }
    );
    expect(reply).toBe('Reply from cached agent run.');
  });
});

describe('chainHasSuccessfulAgent', () => {
  it('returns true when an agent node succeeded in the chain', () => {
    expect(
      chainHasSuccessfulAgent(
        { node_ai_1: { status: 'success', output: { text: 'Hi' } } },
        [{ id: 'node_ai_1', type: 'ai_agent.tools' }]
      )
    ).toBe(true);
  });

  it('returns false when only the chat trigger ran', () => {
    expect(
      chainHasSuccessfulAgent(
        { node_trigger_2: { status: 'success', output: { body_text: 'Hello' } } },
        [
          { id: 'node_trigger_2', type: 'trigger.chat' },
          { id: 'node_ai_1', type: 'ai_agent.tools' },
        ]
      )
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildGeminiContents,
  sanitizeConversationHistory,
  type AgentMessage,
} from './model.js';

describe('buildGeminiContents', () => {
  it('maps user and assistant text messages', () => {
    const contents = buildGeminiContents([
      { role: 'system', content: 'You are helpful.' },
      { role: 'user', content: 'Table for two' },
      { role: 'assistant', content: 'Sure.' },
    ]);

    expect(contents).toEqual([
      { role: 'user', parts: [{ text: 'Table for two' }] },
      { role: 'model', parts: [{ text: 'Sure.' }] },
    ]);
  });

  it('maps assistant tool calls and tool results for Gemini function calling', () => {
    const messages: AgentMessage[] = [
      { role: 'user', content: 'My name is John Smith' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call_1', name: 'action_call_log', arguments: { operation: 'append', note: 'Name John' } }],
      },
      {
        role: 'tool',
        content: '{"operation":"append","saved":true}',
        toolCallId: 'call_1',
        name: 'action_call_log',
      },
    ];

    const contents = buildGeminiContents(messages);
    expect(contents).toHaveLength(3);
    expect(contents[1]).toEqual({
      role: 'model',
      parts: [{ functionCall: { name: 'action_call_log', args: { operation: 'append', note: 'Name John' } } }],
    });
    expect(contents[2]).toEqual({
      role: 'user',
      parts: [
        {
          functionResponse: {
            name: 'action_call_log',
            response: { content: '{"operation":"append","saved":true}' },
          },
        },
      ],
    });
  });

  it('drops orphan tool messages from legacy memory history', () => {
    const legacyHistory: AgentMessage[] = [
      { role: 'user', content: 'I want a reservation' },
      { role: 'assistant', content: 'Calling 1 tool(s)' },
      {
        role: 'tool',
        content: '{"saved":true}',
        name: 'action_call_log',
      },
      { role: 'assistant', content: 'How many people will be dining?' },
    ];

    const contents = buildGeminiContents(legacyHistory);
    expect(contents).toEqual([
      { role: 'user', parts: [{ text: 'I want a reservation' }] },
      { role: 'model', parts: [{ text: 'How many people will be dining?' }] },
    ]);
  });

  it('pairs multiple tool calls and responses in one model turn', () => {
    const messages: AgentMessage[] = [
      { role: 'user', content: 'Book for 2 at 7pm' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: 'call_1', name: 'action_call_log', arguments: { operation: 'append' } },
          { id: 'call_2', name: 'action_voice_speak', arguments: { message: 'Got it.' } },
        ],
      },
      { role: 'tool', content: 'saved', name: 'action_call_log' },
      { role: 'tool', content: 'spoken', name: 'action_voice_speak' },
    ];

    const contents = buildGeminiContents(messages);
    expect(contents[1]?.parts).toHaveLength(2);
    expect(contents[2]?.parts).toHaveLength(2);
  });
});

describe('sanitizeConversationHistory', () => {
  it('removes orphan tool messages without preceding toolCalls', () => {
    const sanitized = sanitizeConversationHistory([
      { role: 'assistant', content: 'Calling 1 tool(s)' },
      { role: 'tool', content: 'ok', name: 'action_call_log' },
    ]);

    expect(sanitized).toEqual([]);
  });
});

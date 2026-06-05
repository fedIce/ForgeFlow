import { describe, expect, it, vi } from 'vitest';
import type { NodeExecutionInput } from '@flowforge/contracts';
import { runToolsAgent } from './loop.js';
import { InMemoryCallLogStore } from './call-log-store.js';
import { StubChatModel, InMemoryWindowMemoryStore, type ChatModelRequest } from './model.js';
import type { PluginRegistry } from '@flowforge/plugin-sdk';
import type { PluginHandler } from '@flowforge/plugin-sdk';

const notifyHandler: PluginHandler = async (input) => ({
  status: 'success',
  output: { sent: true, message: String(input.inputContext.message ?? 'ok') },
});

describe('runToolsAgent', () => {
  it('returns final text from stub model', async () => {
    const registry = {
      get: (id: string) => {
        if (id === 'action.notify') {
          return {
            manifest: {
              id: 'action.notify',
              name: 'Notify',
              version: '1.0.0',
              category: 'action',
              compatibleWorkflowSchema: ['1.0.0'],
              entry: './handler.js',
              ai_hints: { natural_language_keywords: ['notify'], purpose_description: 'notify' },
              inputs: { properties: { message: { type: 'string' } }, required: ['message'] },
              outputs: { properties: {} },
              agentCapabilities: { toolCapable: true },
            },
            handler: notifyHandler,
          };
        }
        return undefined;
      },
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Test',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { promptSource: 'define', prompt: 'Hello' } },
        { id: 'node_model_1', type: 'ai_model.gemini' },
        { id: 'node_tool_1', type: 'action.notify', config: {} },
      ],
      edges: [
        {
          id: 'e1',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
      ],
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-1',
      config: { promptSource: 'define', prompt: 'Hello', autofillToolConfig: true },
      inputContext: {},
      deps: {
        registry,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: { execute: vi.fn() },
        resolveChatModel: async () => new StubChatModel([{ text: 'Agent done.' }]),
      },
    });

    expect(result.text).toBe('Agent done.');
  });

  it('uses body_text from inputContext when promptSource is fromInput', async () => {
    const registry = {
      get: () => undefined,
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000002',
      name: 'Voice Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { promptSource: 'fromInput' } },
        { id: 'node_model_1', type: 'ai_model.gemini' },
      ],
      edges: [
        {
          id: 'e1',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
      ],
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-2',
      config: { promptSource: 'fromInput' },
      inputContext: { body_text: 'Table for two at seven' },
      deps: {
        registry,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: { execute: vi.fn() },
        resolveChatModel: async () => new StubChatModel([{ text: 'Got it.' }]),
      },
    });

    expect(result.text).toBe('Got it.');
  });

  it('uses define prompt when fromInput fields are empty', async () => {
    const registry = {
      get: () => undefined,
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000004',
      name: 'Voice Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { promptSource: 'fromInput' } },
        { id: 'node_model_1', type: 'ai_model.gemini' },
      ],
      edges: [
        {
          id: 'e1',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
      ],
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-4',
      config: { promptSource: 'fromInput', prompt: 'Handle this test call.' },
      inputContext: {},
      deps: {
        registry,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: { execute: vi.fn() },
        resolveChatModel: async () => new StubChatModel([{ text: 'Fallback ok.' }]),
      },
    });

    expect(result.text).toBe('Fallback ok.');
  });

  it('throws when define-mode prompt still contains unresolved tokens', async () => {
    const registry = {
      get: () => undefined,
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Voice Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { promptSource: 'define' } },
        { id: 'node_model_1', type: 'ai_model.gemini' },
      ],
      edges: [
        {
          id: 'e1',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
      ],
    };

    await expect(
      runToolsAgent({
        script,
        agentNodeId: 'node_ai_1',
        tenantId: 'tenant',
        runId: 'run-3',
        config: { promptSource: 'define', prompt: '{{node_trigger_1.output.body.body}}' },
        inputContext: {},
        deps: {
          registry,
          memoryStore: new InMemoryWindowMemoryStore(),
          toolExecutor: { execute: vi.fn() },
          resolveChatModel: async () => new StubChatModel([{ text: 'Should not run.' }]),
        },
      })
    ).rejects.toThrow(/unresolved/);
  });

  it('uses script prompt template when executed config prompt was cleared and resolves via upstreamOutputs', async () => {
    const registry = {
      get: () => undefined,
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000004',
      name: 'Voice Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: {
            promptSource: 'define',
            prompt: 'Reply to: {{node_trigger_1.output.body_text}}',
          },
        },
        { id: 'node_model_1', type: 'ai_model.gemini' },
      ],
      edges: [
        {
          id: 'e1',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
      ],
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-4',
      config: { promptSource: 'define', prompt: '' },
      inputContext: {},
      upstreamOutputs: {
        node_trigger_1: {
          body_text: "Hello. I'd like to book a table for 2. 7:00 p.m. today.",
        },
      },
      deps: {
        registry,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: { execute: vi.fn() },
        resolveChatModel: async () =>
          new StubChatModel([{ text: 'Great, I can help with that booking.' }]),
      },
    });

    expect(result.text).toBe('Great, I can help with that booking.');
  });

  it('uses fromInput body_text with optional fallback prompt template', async () => {
    const registry = {
      get: () => undefined,
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000005',
      name: 'Voice Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: {
            promptSource: 'fromInput',
            prompt: 'Reply to: {{node_trigger_1.output.body_text}}',
          },
        },
        { id: 'node_model_1', type: 'ai_model.gemini' },
      ],
      edges: [
        {
          id: 'e1',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
      ],
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-5',
      config: { promptSource: 'define', prompt: '' },
      inputContext: {},
      upstreamOutputs: {
        node_trigger_1: { body_text: 'Table for two at seven' },
      },
      deps: {
        registry,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: { execute: vi.fn() },
        resolveChatModel: async () =>
          new StubChatModel([{ text: 'Sure, table for two at seven.' }]),
      },
    });

    expect(result.text).toBe('Sure, table for two at seven.');
  });

  it('traces voice speak and booking tools independently in toolCalls', async () => {
    const speakExecute = vi.fn(async (_input: unknown) => ({
      status: 'success' as const,
      output: {
        speakText: 'Your table for two is booked.',
        endCall: true,
        channel: 'voice',
        delivered: true,
      },
    }));
    const validateExecute = vi.fn(async (_input: unknown) => ({
      status: 'success' as const,
      output: { valid: true, bookingDraft: { party_size: 2 } },
    }));

    const registry = {
      get: (id: string) => {
        if (id === 'action.voice.speak') {
          return {
            manifest: {
              id: 'action.voice.speak',
              agentCapabilities: { toolCapable: true, channelDelivery: 'voice' },
              inputs: { properties: { message: { type: 'string' } }, required: ['message'] },
              outputs: { properties: { speakText: { type: 'string' } } },
            },
          };
        }
        if (id === 'action.validate.booking') {
          return {
            manifest: {
              id: 'action.validate.booking',
              agentCapabilities: { toolCapable: true },
              inputs: { properties: { party_size: { type: 'number' } } },
              outputs: { properties: { valid: { type: 'boolean' } } },
            },
          };
        }
        return undefined;
      },
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000006',
      name: 'Voice Speak Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { promptSource: 'fromInput' } },
        { id: 'node_model_1', type: 'ai_model.gemini' },
        { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
        { id: 'node_validate_1', type: 'action.validate.booking', config: {} },
      ],
      edges: [
        {
          id: 'e_model',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
        {
          id: 'e_speak',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_voice_speak_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
        {
          id: 'e_validate',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_validate_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-speak',
      config: { promptSource: 'fromInput' },
      inputContext: { body_text: 'Table for two at seven' },
      deps: {
        registry,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: {
          execute: async (input) => {
            if (input.nodeType === 'action.voice.speak') return speakExecute(input);
            if (input.nodeType === 'action.validate.booking') return validateExecute(input);
            return { status: 'error', error: { code: 'UNKNOWN', message: 'unknown', retryable: false } };
          },
        },
        resolveChatModel: async () =>
          new StubChatModel([
            {
              toolCalls: [
                {
                  id: 'call_validate',
                  name: 'action_validate_booking_node_validate_1',
                  arguments: { party_size: 2 },
                },
              ],
            },
            {
              toolCalls: [
                {
                  id: 'call_speak',
                  name: 'action_voice_speak_node_voice_speak_1',
                  arguments: { message: 'Your table for two is booked.', endCall: true },
                },
              ],
            },
            { text: 'Done.' },
          ]),
      },
    });

    expect(validateExecute).toHaveBeenCalled();
    expect(speakExecute).toHaveBeenCalled();
    expect(result.toolCalls.some((call) => call.toolNodeId === 'node_voice_speak_1')).toBe(true);
    expect(result.toolCalls.some((call) => call.toolNodeId === 'node_validate_1')).toBe(true);
  });

  it('injects session key into tool calls and prepends call log summary to system message', async () => {
    const callLogStore = new InMemoryCallLogStore();
    await callLogStore.append('tenant:00000000-0000-4000-8000-000000000006:CA-99', 'Party of 2');

    const callLogExecute = vi.fn(async (_input: unknown) => ({
      status: 'success' as const,
      output: { operation: 'list', summary: '1. Party of 2', count: 1, notes: [] },
    }));

    const registry = {
      get: (id: string) => {
        if (id === 'action.call.log') {
          return {
            manifest: {
              id: 'action.call.log',
              agentCapabilities: { toolCapable: true },
              inputs: { properties: { operation: { type: 'string' } }, required: ['operation'] },
              outputs: { properties: { summary: { type: 'string' } } },
            },
          };
        }
        return undefined;
      },
    } as unknown as PluginRegistry;

    const chatSpy = vi.fn(async (_request: ChatModelRequest) => ({ text: 'Thanks.' }));
    const stubModel = { chat: chatSpy };

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000006',
      name: 'Call Log Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: {
            promptSource: 'fromInput',
            systemMessage: 'You are a receptionist.',
            sessionId: 'CA-99',
          },
        },
        { id: 'node_model_1', type: 'ai_model.gemini' },
        { id: 'node_call_log_1', type: 'action.call.log', config: {} },
      ],
      edges: [
        {
          id: 'e_model',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
        {
          id: 'e_call_log',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_call_log_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-call-log',
      config: {
        promptSource: 'fromInput',
        systemMessage: 'You are a receptionist.',
        sessionId: 'CA-99',
      },
      inputContext: { body_text: 'Table for two' },
      deps: {
        registry,
        callLogStore,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: {
          execute: async (input) => {
            expect(input.inputContext._sessionKey).toBe(
              'tenant:00000000-0000-4000-8000-000000000006:CA-99'
            );
            expect(input.inputContext._sessionId).toBe('CA-99');
            return callLogExecute(input);
          },
        },
        resolveChatModel: async () => stubModel,
      },
    });

    const firstRequest = chatSpy.mock.calls[0]?.[0];
    expect(String(firstRequest?.messages?.[0]?.content)).toContain('Party of 2');
    expect(String(firstRequest?.messages?.[0]?.content)).toContain('do not repeat');
  });

  it('auto-appends multiple booking facts from one caller utterance', async () => {
    const callLogStore = new InMemoryCallLogStore();
    const speakExecute = vi.fn(async (_input: NodeExecutionInput) => ({
      status: 'success' as const,
      output: { speakText: 'Great, may I have a name for the reservation?' },
    }));

    const registry = {
      get: (id: string) => {
        if (id === 'action.call.log') {
          return {
            manifest: {
              id: 'action.call.log',
              agentCapabilities: { toolCapable: true },
              inputs: { properties: { operation: { type: 'string' }, note: { type: 'string' } }, required: ['operation'] },
              outputs: { properties: { summary: { type: 'string' } } },
            },
          };
        }
        if (id === 'action.validate.booking') {
          return {
            manifest: {
              id: 'action.validate.booking',
              agentCapabilities: { toolCapable: true },
              inputs: { properties: {}, required: [] },
              outputs: { properties: { valid: { type: 'boolean' } } },
            },
          };
        }
        if (id === 'action.voice.speak') {
          return {
            manifest: {
              id: 'action.voice.speak',
              agentCapabilities: { toolCapable: true, channelDelivery: 'voice' },
              inputs: { properties: { message: { type: 'string' } }, required: ['message'] },
              outputs: { properties: { speakText: { type: 'string' } } },
            },
          };
        }
        return undefined;
      },
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000009',
      name: 'Auto Booking Notes Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: { promptSource: 'fromInput', sessionId: 'CA-55', maxIterations: 3 },
        },
        { id: 'node_model_1', type: 'ai_model.gemini' },
        { id: 'node_call_log_1', type: 'action.call.log', config: {} },
        { id: 'node_validate_1', type: 'action.validate.booking', config: {} },
        { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
      ],
      edges: [
        {
          id: 'e_model',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
        {
          id: 'e_call_log',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_call_log_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
        {
          id: 'e_validate',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_validate_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
        {
          id: 'e_voice',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_voice_speak_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-auto-notes',
      config: { promptSource: 'fromInput', sessionId: 'CA-55', maxIterations: 3 },
      inputContext: {
        body_text: 'I want to book a reservation for 5 people at 10 pm today',
      },
      deps: {
        registry,
        callLogStore,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: {
          execute: async (input) => {
            if (input.nodeType === 'action.voice.speak') return speakExecute(input);
            return { status: 'success', output: { ok: true } };
          },
        },
        resolveChatModel: async () =>
          new StubChatModel([
            {
              toolCalls: [
                {
                  id: 'call_speak',
                  name: 'action_voice_speak_node_voice_speak_1',
                  arguments: { message: 'May I have a name?' },
                },
              ],
            },
          ]),
      },
    });

    const notes = await callLogStore.list('tenant:00000000-0000-4000-8000-000000000009:CA-55');
    expect(notes.map((note) => note.text)).toEqual([
      'Party size: 5',
      'Date/time: 10 pm today',
    ]);
  });

  it('does not inject call log summary when call log tool is not attached', async () => {
    const callLogStore = new InMemoryCallLogStore();
    await callLogStore.append('tenant:00000000-0000-4000-8000-000000000007:CA-99', 'Party of 2');

    const chatSpy = vi.fn(async (_request: ChatModelRequest) => ({ text: 'Thanks.' }));
    const stubModel = { chat: chatSpy };

    const registry = { get: () => undefined } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000007',
      name: 'No Call Log Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: { promptSource: 'fromInput', systemMessage: 'You are a receptionist.', sessionId: 'CA-99' },
        },
        { id: 'node_model_1', type: 'ai_model.gemini' },
      ],
      edges: [
        {
          id: 'e_model',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
      ],
    };

    await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-no-call-log',
      config: { promptSource: 'fromInput', systemMessage: 'You are a receptionist.', sessionId: 'CA-99' },
      inputContext: { body_text: 'Table for two' },
      deps: {
        registry,
        callLogStore,
        memoryStore: new InMemoryWindowMemoryStore(),
        toolExecutor: { execute: vi.fn() },
        resolveChatModel: async () => stubModel,
      },
    });

    const firstRequest = chatSpy.mock.calls[0]?.[0];
    expect(String(firstRequest?.messages?.[0]?.content)).not.toContain('Party of 2');
  });

  it('ends the loop after a successful voice delivery tool instead of hitting max iterations', async () => {
    const speakExecute = vi.fn(async (_input: unknown) => ({
      status: 'success' as const,
      output: { speakText: 'Table for two at seven works.', endCall: false },
    }));

    const registry = {
      get: (id: string) => {
        if (id === 'action.voice.speak') {
          return {
            manifest: {
              id: 'action.voice.speak',
              agentCapabilities: { toolCapable: true, channelDelivery: 'voice' },
              inputs: { properties: { message: { type: 'string' } }, required: ['message'] },
              outputs: { properties: { speakText: { type: 'string' } } },
            },
          };
        }
        return undefined;
      },
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000008',
      name: 'Voice Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: { promptSource: 'fromInput', maxIterations: 3 },
        },
        { id: 'node_model_1', type: 'ai_model.gemini' },
        { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
      ],
      edges: [
        {
          id: 'e_model',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
        {
          id: 'e_voice',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_voice_speak_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    const stubModel = {
      chat: vi.fn(async () => ({
        toolCalls: [
          {
            id: 'call_speak',
            name: 'action_voice_speak_node_voice_speak_1',
            arguments: { message: 'Table for two at seven works.' },
          },
        ],
      })),
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-voice-break',
      config: { promptSource: 'fromInput', maxIterations: 3 },
      inputContext: { body_text: 'Table for two at seven' },
      deps: {
        registry,
        toolExecutor: { execute: speakExecute },
        resolveChatModel: async () => stubModel,
      },
    });

    expect(result.text).toBe('Table for two at seven works.');
    expect(result.iterations).toBe(1);
    expect(String(result.text)).not.toContain('maximum iterations');
  });

  it('stops call-log-only spirals when voice speak is attached', async () => {
    const callLogExecute = vi.fn(async (_input: unknown) => ({
      status: 'success' as const,
      output: {
        operation: 'append',
        saved: true,
        notes: [{ id: 'note_1', text: 'Customer Name: John Smith' }],
        summary: '1. Customer Name: John Smith',
        count: 1,
      },
    }));

    const registry = {
      get: (id: string) => {
        if (id === 'action.call.log') {
          return {
            manifest: {
              id: 'action.call.log',
              agentCapabilities: { toolCapable: true },
              inputs: { properties: { operation: { type: 'string' } }, required: ['operation'] },
              outputs: { properties: { summary: { type: 'string' } } },
            },
          };
        }
        if (id === 'action.voice.speak') {
          return {
            manifest: {
              id: 'action.voice.speak',
              agentCapabilities: { toolCapable: true, channelDelivery: 'voice' },
              inputs: { properties: { message: { type: 'string' } }, required: ['message'] },
              outputs: { properties: { speakText: { type: 'string' } } },
            },
          };
        }
        return undefined;
      },
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-000000000009',
      name: 'Call Log Spiral Agent',
      entrypoints: ['node_trigger_1'],
      nodes: [
        {
          id: 'node_ai_1',
          type: 'ai_agent.tools',
          config: { promptSource: 'fromInput', maxIterations: 30 },
        },
        { id: 'node_model_1', type: 'ai_model.gemini' },
        { id: 'node_call_log_1', type: 'action.call.log', config: {} },
        { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
      ],
      edges: [
        {
          id: 'e_model',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
        {
          id: 'e_call_log',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_call_log_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
        {
          id: 'e_voice',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_voice_speak_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    const stubModel = {
      chat: vi.fn(async () => ({
        toolCalls: [
          {
            id: 'call_log',
            name: 'action_call_log_node_call_log_1',
            arguments: { operation: 'append', note: 'Customer Name: John Smith' },
          },
        ],
      })),
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-spiral',
      config: { promptSource: 'fromInput', maxIterations: 30 },
      inputContext: { body_text: 'My name is John Smith' },
      deps: {
        registry,
        toolExecutor: { execute: callLogExecute },
        resolveChatModel: async () => stubModel,
      },
    });

    expect(result.iterations).toBe(2);
    expect(String(result.text)).not.toContain('maximum iterations');
    expect(callLogExecute).toHaveBeenCalledTimes(2);
  });

  it('forces endCall on voice speak after booking confirm in the same tool batch', async () => {
    const speakExecute = vi.fn(async (input: NodeExecutionInput) => ({
      status: 'success' as const,
      output: {
        speakText: String(input.inputContext.message ?? ''),
        endCall: Boolean(input.inputContext.endCall),
      },
    }));
    const confirmExecute = vi.fn(async () => ({
      status: 'success' as const,
      output: { confirmed: true, confirmationId: 'BK-1', endCall: true },
    }));

    const registry = {
      get: (id: string) => {
        if (id === 'action.booking.confirm') {
          return {
            manifest: {
              id: 'action.booking.confirm',
              agentCapabilities: { toolCapable: true },
              inputs: { properties: { valid: { type: 'boolean' } } },
              outputs: { properties: { confirmed: { type: 'boolean' } } },
            },
          };
        }
        if (id === 'action.voice.speak') {
          return {
            manifest: {
              id: 'action.voice.speak',
              agentCapabilities: { toolCapable: true, channelDelivery: 'voice' },
              inputs: { properties: { message: { type: 'string' } }, required: ['message'] },
              outputs: { properties: { speakText: { type: 'string' }, endCall: { type: 'boolean' } } },
            },
          };
        }
        if (id === 'action.validate.booking') {
          return {
            manifest: {
              id: 'action.validate.booking',
              agentCapabilities: { toolCapable: true },
              inputs: { properties: {} },
              outputs: { properties: { valid: { type: 'boolean' } } },
            },
          };
        }
        return undefined;
      },
    } as unknown as PluginRegistry;

    const script = {
      schemaVersion: '1.0.0' as const,
      id: '00000000-0000-4000-8000-00000000000a',
      name: 'Confirm End Call',
      entrypoints: ['node_trigger_1'],
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { promptSource: 'fromInput' } },
        { id: 'node_model_1', type: 'ai_model.gemini' },
        { id: 'node_confirm_1', type: 'action.booking.confirm', config: {} },
        { id: 'node_voice_speak_1', type: 'action.voice.speak', config: {} },
        { id: 'node_validate_1', type: 'action.validate.booking', config: {} },
      ],
      edges: [
        {
          id: 'e_model',
          edgeKind: 'attachment' as const,
          attachmentType: 'chatModel' as const,
          sourceNode: 'node_model_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'chatModel',
        },
        {
          id: 'e_confirm',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_confirm_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
        {
          id: 'e_voice',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_voice_speak_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
        {
          id: 'e_validate',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_validate_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    const toolExecutor = {
      execute: vi.fn(async (input: NodeExecutionInput) => {
        if (input.nodeType === 'action.booking.confirm') return confirmExecute();
        if (input.nodeType === 'action.voice.speak') return speakExecute(input);
        return { status: 'success' as const, output: { valid: true } };
      }),
    };

    const stubModel = {
      chat: vi.fn(async () => ({
        toolCalls: [
          {
            id: 'call_confirm',
            name: 'action_booking_confirm_node_confirm_1',
            arguments: { valid: true },
          },
          {
            id: 'call_speak',
            name: 'action_voice_speak_node_voice_speak_1',
            arguments: { message: 'Your table is booked. Goodbye!' },
          },
        ],
      })),
    };

    const result = await runToolsAgent({
      script,
      agentNodeId: 'node_ai_1',
      tenantId: 'tenant',
      runId: 'run-end-call',
      config: { promptSource: 'fromInput' },
      inputContext: { body_text: 'That works for me' },
      deps: {
        registry,
        toolExecutor,
        resolveChatModel: async () => stubModel,
      },
    });

    const speakCall = result.toolCalls.find((call) => call.toolNodeId === 'node_voice_speak_1');
    expect(speakCall?.output?.endCall).toBe(true);
  });
});

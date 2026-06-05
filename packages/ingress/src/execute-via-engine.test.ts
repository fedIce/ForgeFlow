import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { executeViaEngine } from './execute-via-engine.js';

describe('executeViaEngine', () => {
  it('reads node outputs from flat runtime context keys', async () => {
    const executor = vi.fn(async () => ({ runId: 'run-1', status: 'completed' as const }));
    const runtimeReader = {
      getContext: vi.fn(async () => ({
        trigger: { body_text: 'hello' },
        node_trigger_1: { output: { body_text: 'hello' }, status: 'success' },
        node_respond_1: {
          output: { speakText: 'I heard hello', endCall: false },
          status: 'success',
        },
      })),
    };

    const result = await executeViaEngine(
      executor,
      {
        tenantId: '660e8400-e29b-41d4-a716-446655440000',
        workflowId: randomUUID(),
        entrypointNodeId: 'node_trigger_1',
        payload: { body_text: 'hello' },
      },
      runtimeReader
    );

    expect(result.nodeOutputs?.node_respond_1).toEqual({
      output: { speakText: 'I heard hello', endCall: false },
      status: 'success',
    });
  });

  it('prefers nested nodeOutputs when present', async () => {
    const executor = vi.fn(async () => ({ runId: 'run-2', status: 'completed' as const }));
    const runtimeReader = {
      getContext: vi.fn(async () => ({
        nodeOutputs: {
          node_respond_1: {
            output: { speakText: 'Nested', endCall: true },
            status: 'success',
          },
        },
      })),
    };

    const result = await executeViaEngine(
      executor,
      {
        tenantId: '660e8400-e29b-41d4-a716-446655440000',
        workflowId: randomUUID(),
        entrypointNodeId: 'node_trigger_1',
        payload: { body_text: 'nested' },
      },
      runtimeReader
    );

    expect(result.nodeOutputs?.node_respond_1).toEqual({
      output: { speakText: 'Nested', endCall: true },
      status: 'success',
    });
  });

  it('merges nested and flat node outputs', async () => {
    const executor = vi.fn(async () => ({ runId: 'run-3', status: 'failed' as const }));
    const runtimeReader = {
      getContext: vi.fn(async () => ({
        nodeOutputs: {
          node_trigger_1: {
            output: { body_text: 'hello' },
            status: 'success',
          },
        },
        node_ai_1: {
          status: 'error',
          error: {
            message: 'Gemini API key not configured. Add it in Credentials or set GEMINI_API_KEY.',
          },
        },
      })),
    };

    const result = await executeViaEngine(
      executor,
      {
        tenantId: '660e8400-e29b-41d4-a716-446655440000',
        workflowId: randomUUID(),
        entrypointNodeId: 'node_trigger_1',
        payload: { body_text: 'hello' },
      },
      runtimeReader
    );

    expect(result.nodeOutputs?.node_ai_1).toEqual({
      status: 'error',
      error: {
        message: 'Gemini API key not configured. Add it in Credentials or set GEMINI_API_KEY.',
      },
    });
  });
});

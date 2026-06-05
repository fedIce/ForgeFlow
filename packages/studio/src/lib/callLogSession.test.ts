import { describe, expect, it } from 'vitest';
import { resolveCallLogSessionId, extractCallLogNotesFromCache } from './callLogSession';

describe('callLogSession', () => {
  it('resolves session id from attached agent config', () => {
    const canvas = {
      workflowId: 'wf-1',
      name: 'Test',
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { sessionId: '{{node_trigger_1.output.provider_event_id}}' } },
        { id: 'node_call_log_1', type: 'action.call.log', config: {} },
      ],
      edges: [
        {
          id: 'edge_1',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_call_log_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    const result = resolveCallLogSessionId(canvas, 'node_call_log_1', {
      node_trigger_1: { provider_event_id: 'CA-live-1' },
    });

    expect(result.connected).toBe(true);
    expect(result.agentNodeId).toBe('node_ai_1');
    expect(result.sessionId).toBe('CA-live-1');
  });

  it('prefers trigger CallSid over ephemeral agent run session id', () => {
    const canvas = {
      workflowId: 'wf-1',
      name: 'Test',
      nodes: [
        { id: 'node_trigger_1', type: 'trigger.voice.twilio', config: {} },
        { id: 'node_ai_1', type: 'ai_agent.tools', config: { sessionId: '{{node_trigger_1.output.provider_event_id}}' } },
        { id: 'node_call_log_1', type: 'action.call.log', config: {} },
      ],
      edges: [
        {
          id: 'edge_exec',
          sourceNode: 'node_trigger_1',
          targetNode: 'node_ai_1',
        },
        {
          id: 'edge_1',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_call_log_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    const result = resolveCallLogSessionId(canvas, 'node_call_log_1', {
      node_trigger_1: { provider_event_id: 'CA-live-1' },
      node_ai_1: { sessionId: 'd87e2208-46c5-4220-aa02-fae44e4b294a' },
    });

    expect(result.sessionId).toBe('CA-live-1');
    expect(result.ephemeral).toBe(false);
    expect(result.triggerNodeId).toBe('node_trigger_1');
  });

  it('marks ephemeral session when only agent run id is available', () => {
    const canvas = {
      workflowId: 'wf-1',
      name: 'Test',
      nodes: [
        { id: 'node_ai_1', type: 'ai_agent.tools', config: {} },
        { id: 'node_call_log_1', type: 'action.call.log', config: {} },
      ],
      edges: [
        {
          id: 'edge_1',
          edgeKind: 'attachment' as const,
          attachmentType: 'tool' as const,
          sourceNode: 'node_call_log_1',
          sourceHandle: 'attachment' as const,
          targetNode: 'node_ai_1',
          targetHandle: 'tool',
        },
      ],
    };

    const result = resolveCallLogSessionId(canvas, 'node_call_log_1', {
      node_ai_1: { sessionId: 'd87e2208-46c5-4220-aa02-fae44e4b294a' },
    });

    expect(result.sessionId).toBe('d87e2208-46c5-4220-aa02-fae44e4b294a');
    expect(result.ephemeral).toBe(true);
  });

  it('extracts call log notes from agent toolCalls in execution cache', () => {
    const notes = extractCallLogNotesFromCache(
      {
        node_ai_1: {
          status: 'success',
          output: {
            toolCalls: [
              {
                toolNodeId: 'node_call_log_1',
                name: 'action_call_log_node_call_log_1',
                output: {
                  operation: 'append',
                  notes: [
                    {
                      id: 'note_1',
                      text: 'Party of 2',
                      createdAt: '2026-05-20T12:00:00.000Z',
                      updatedAt: '2026-05-20T12:00:00.000Z',
                    },
                  ],
                },
              },
            ],
          },
        },
      },
      'node_ai_1',
      'node_call_log_1'
    );

    expect(notes).toHaveLength(1);
    expect(notes[0]?.text).toBe('Party of 2');
  });
});

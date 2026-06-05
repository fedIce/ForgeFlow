import { describe, expect, it } from 'vitest';
import { contractValidator, validateWorkflowGraphIntegrity } from '../src/validator.js';
import type { NormalizedEventEnvelope, WorkflowScript } from '../src/types.js';
import linearWorkflow from '../fixtures/linear-workflow.json' with { type: 'json' };
import branchWorkflow from '../fixtures/branch-workflow.json' with { type: 'json' };
import fanoutWorkflow from '../fixtures/fanout-workflow.json' with { type: 'json' };
import agentWorkflow from '../fixtures/agent-maintenance-workflow.json' with { type: 'json' };

describe('ContractValidator', () => {
  it('validates linear workflow fixture', () => {
    expect(() =>
      contractValidator.validateWorkflowScript(linearWorkflow)
    ).not.toThrow();
    expect(() =>
      validateWorkflowGraphIntegrity(linearWorkflow as WorkflowScript)
    ).not.toThrow();
  });

  it('validates branch workflow fixture', () => {
    expect(() =>
      contractValidator.validateWorkflowScript(branchWorkflow)
    ).not.toThrow();
    validateWorkflowGraphIntegrity(branchWorkflow as WorkflowScript);
  });

  it('validates fanout workflow fixture', () => {
    expect(() =>
      contractValidator.validateWorkflowScript(fanoutWorkflow)
    ).not.toThrow();
    validateWorkflowGraphIntegrity(fanoutWorkflow as WorkflowScript);
  });

  it('validates agent maintenance workflow with ai_* plugin types', () => {
    expect(() =>
      contractValidator.validateWorkflowScript(agentWorkflow)
    ).not.toThrow();
    validateWorkflowGraphIntegrity(agentWorkflow as WorkflowScript);
  });

  it('rejects invalid workflow missing required fields', () => {
    expect(contractValidator.isValidWorkflow({ id: 'bad' })).toBe(false);
  });

  it('validates ingress envelope', () => {
    const envelope: NormalizedEventEnvelope = {
      schemaVersion: '1.0.0',
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      idempotencyKey: 'evt-001',
      tenantId: '660e8400-e29b-41d4-a716-446655440000',
      workflowId: '770e8400-e29b-41d4-a716-446655440000',
      entrypointNodeId: 'node_trigger_1',
      channel: 'webhook',
      payload: { customer_name: 'Alice' },
      receivedAt: new Date().toISOString(),
    };
    expect(() => contractValidator.validateIngressEnvelope(envelope)).not.toThrow();
  });

  it('rejects cyclic workflow graph', () => {
    const cyclic: WorkflowScript = {
      schemaVersion: '1.0.0',
      id: '880e8400-e29b-41d4-a716-446655440000',
      name: 'Cyclic',
      entrypoints: ['a'],
      nodes: [
        { id: 'a', type: 'action.test' },
        { id: 'b', type: 'action.test' },
      ],
      edges: [
        { id: 'e1', sourceNode: 'a', targetNode: 'b' },
        { id: 'e2', sourceNode: 'b', targetNode: 'a' },
      ],
    };
    expect(() => contractValidator.validateWorkflowScript(cyclic)).not.toThrow();
    expect(() => validateWorkflowGraphIntegrity(cyclic)).toThrow(/cycles/);
  });
});

import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '@flowforge/plugins';
import { contractValidator, validateWorkflowGraphIntegrity } from '@flowforge/contracts';
import { StubWorkflowCompiler } from './stub-compiler.js';

const WF_ID = '11111111-1111-1111-1111-111111111111';
const WF_ID_2 = '22222222-2222-2222-2222-222222222222';
const WF_ID_3 = '33333333-3333-3333-3333-333333333333';
const WF_ID_4 = '44444444-4444-4444-4444-444444444444';
const WF_ID_5 = '55555555-5555-5555-5555-555555555555';

function manifests() {
  return createBuiltinRegistry().list().map((p) => p.manifest);
}

describe('StubWorkflowCompiler', () => {
  const compiler = new StubWorkflowCompiler();

  it('maps booking + notify prompt to linear flow', async () => {
    const result = await compiler.compile({
      prompt: 'When someone books a table, notify me',
      workflowId: WF_ID,
      workflowName: 'Booking Flow',
      manifests: manifests(),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.matchedPlugins).toContain('trigger.webhook');
    expect(result.matchedPlugins).toContain('action.notify');
    expect(result.script.nodes.some((n) => n.type === 'trigger.webhook')).toBe(true);
    expect(result.script.nodes.some((n) => n.type === 'action.notify')).toBe(true);
    expect(result.script.entrypoints).toHaveLength(1);

    contractValidator.validateWorkflowScript(result.script);
    validateWorkflowGraphIntegrity(result.script);
  });

  it('maps validate + notify prompt', async () => {
    const result = await compiler.compile({
      prompt: 'Validate amount then notify',
      workflowId: WF_ID_2,
      manifests: manifests(),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.matchedPlugins).toEqual(
      expect.arrayContaining(['trigger.webhook', 'action.validate', 'action.notify'])
    );
  });

  it('rejects empty prompt', async () => {
    const result = await compiler.compile({
      prompt: '   ',
      workflowId: WF_ID_3,
      manifests: manifests(),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('Prompt is required');
  });

  it('rejects unmapped prompt with suggestions', async () => {
    const result = await compiler.compile({
      prompt: 'xyzzy plugh completely unknown gibberish',
      workflowId: WF_ID_4,
      manifests: manifests(),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('Could not map prompt');
    expect(result.suggestions?.length).toBeGreaterThan(0);
  });

  it('patch mode merges into existing script', async () => {
    const base = await compiler.compile({
      prompt: 'When someone books, notify me',
      workflowId: WF_ID_5,
      manifests: manifests(),
    });
    expect(base.ok).toBe(true);
    if (!base.ok) return;

    const patched = await compiler.compile({
      prompt: 'also log the result',
      workflowId: WF_ID_5,
      mode: 'patch',
      currentScript: base.script,
      manifests: manifests(),
    });

    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    expect(patched.script.nodes.length).toBeGreaterThan(base.script.nodes.length);
    contractValidator.validateWorkflowScript(patched.script);
  });
});

describe('createCompiler', () => {
  it('defaults to stub backend', async () => {
    const { createCompiler } = await import('./compiler.js');
    const compiler = createCompiler('stub');
    const result = await compiler.compile({
      prompt: 'booking notify',
      workflowId: WF_ID,
      manifests: manifests(),
    });
    expect(result.ok).toBe(true);
  });
});

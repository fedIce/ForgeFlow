import type { CompileRequest, CompileResult, WorkflowCompiler } from './types.js';
import {
  pickActions,
  pickTrigger,
  rankManifests,
  tokenizePrompt,
} from './manifest-index.js';
import { buildLinearWorkflow, mergeScriptPatch } from './script-builder.js';
import { validateCompiledScript } from './validate-output.js';

const BOOKING_KEYWORDS = ['book', 'booking', 'reservation', 'table', 'party'];

function resolveActionChain(prompt: string, ranked: ReturnType<typeof rankManifests>): string[] {
  const lower = prompt.toLowerCase();
  const tokens = tokenizePrompt(prompt);
  const has = (word: string) => lower.includes(word) || tokens.includes(word);

  if (BOOKING_KEYWORDS.some((k) => has(k)) && (has('gmail') || has('email') || has('send'))) {
    return ['action.transform', 'action.gmail.send'];
  }
  if (
    BOOKING_KEYWORDS.some((k) => has(k)) &&
    (has('sheet') || has('spreadsheet') || has('google'))
  ) {
    return ['action.transform', 'action.google.sheets'];
  }
  if (BOOKING_KEYWORDS.some((k) => has(k)) && (has('notify') || has('message') || has('alert'))) {
    return ['action.transform', 'action.notify'];
  }
  if (has('gmail') || (has('send') && has('email'))) {
    return ['action.gmail.send'];
  }
  if (has('sheet') || has('spreadsheet') || has('google')) {
    return ['action.google.sheets'];
  }
  if (has('validate') && (has('notify') || has('message'))) {
    return ['action.validate', 'action.notify'];
  }
  if (has('log') && !has('notify')) {
    return ['action.log'];
  }
  if (has('log') && has('notify')) {
    return ['action.notify', 'action.log'];
  }
  if (has('aggregate')) {
    return ['action.notify', 'action.log', 'action.aggregate'];
  }

  const fromRank = ranked
    .filter((r) => r.manifest.category === 'action' && r.score > 0)
    .map((r) => r.manifest.id);
  if (fromRank.length > 0) return fromRank.slice(0, 3);

  return [];
}

export class StubWorkflowCompiler implements WorkflowCompiler {
  async compile(request: CompileRequest): Promise<CompileResult> {
    const prompt = request.prompt.trim();
    if (!prompt) {
      return { ok: false, error: 'Prompt is required' };
    }

    const trigger = pickTrigger(request.manifests, prompt);
    if (!trigger) {
      return { ok: false, error: 'No trigger plugins available in catalog' };
    }

    const ranked = rankManifests(request.manifests, prompt);
    const actionTypes = resolveActionChain(prompt, ranked);

    if (actionTypes.length === 0) {
      const suggestions = request.manifests
        .filter((m) => m.category === 'action')
        .slice(0, 5)
        .map((m) => m.name);
      return {
        ok: false,
        error: 'Could not map prompt to available plugins. Try mentioning actions like notify, validate, or log.',
        suggestions,
      };
    }

    const matchedPlugins = [trigger.id, ...actionTypes];
    const isPatch = request.mode === 'patch' && request.currentScript;

    const partial = buildLinearWorkflow({
      workflowId: request.workflowId,
      name: request.workflowName ?? request.currentScript?.name ?? 'AI Workflow',
      description: `Generated from: ${prompt.slice(0, 120)}`,
      tenantId: request.tenantId,
      triggerType: trigger.id,
      actionTypes,
    });

    let script = partial;
    if (isPatch && request.currentScript) {
      const patchNodes = partial.nodes.filter((n) => !n.type.startsWith('trigger.'));
      const patchEdges = partial.edges.filter(
        (e) => !partial.nodes.find((n) => n.id === e.sourceNode)?.type.startsWith('trigger.')
      );
      script = mergeScriptPatch(request.currentScript, patchNodes, patchEdges);
      matchedPlugins.splice(0, matchedPlugins.length, ...actionTypes);
    }

    const validation = validateCompiledScript(script);
    if (!validation.valid) {
      return { ok: false, error: validation.errors.join('; ') };
    }

    const actionNames = actionTypes
      .map((id) => request.manifests.find((m) => m.id === id)?.name ?? id)
      .join(' → ');

    return {
      ok: true,
      script,
      explanation: `Built a workflow starting with ${trigger.name}, then ${actionNames}. Review the canvas and Save when ready.`,
      matchedPlugins,
    };
  }
}

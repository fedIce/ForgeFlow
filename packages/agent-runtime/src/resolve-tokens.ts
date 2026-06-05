import type { AgentRunConfig } from './loop.js';

const TOKEN_PATTERN = /\{\{([^}]+)\}\}/g;

export function buildAgentTokenContext(
  inputContext: Record<string, unknown>,
  upstreamOutputs: Record<string, unknown> | undefined,
  triggerNodeId?: string
): Record<string, unknown> {
  const context: Record<string, unknown> = {
    trigger: inputContext,
  };

  for (const [nodeId, output] of Object.entries(upstreamOutputs ?? {})) {
    context[nodeId] = { output };
  }

  if (triggerNodeId && !context[triggerNodeId]) {
    context[triggerNodeId] = { output: inputContext };
  }

  return context;
}

function resolvePath(path: string, context: Record<string, unknown>): unknown {
  const segments = path.split('.');
  let current: unknown = context;

  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }

  return current;
}

/** Resolve prompt/system strings without nulling the whole field when one token is missing. */
function resolvePromptTemplate(template: string, context: Record<string, unknown>): string {
  const matches = [...template.matchAll(TOKEN_PATTERN)];
  if (matches.length === 0) return template;

  if (matches.length === 1 && matches[0]![0] === template) {
    const resolved = resolvePath(matches[0]![1]!.trim(), context);
    if (resolved === undefined || resolved === null) return template;
    return String(resolved);
  }

  return template.replace(TOKEN_PATTERN, (_, path: string) => {
    const resolved = resolvePath(path.trim(), context);
    if (resolved === null || resolved === undefined) return '';
    if (typeof resolved === 'object') return JSON.stringify(resolved);
    return String(resolved);
  });
}

export function resolveTokensInValue(value: unknown, context: Record<string, unknown>): unknown {
  if (typeof value === 'string') {
    const matches = [...value.matchAll(TOKEN_PATTERN)];
    if (matches.length === 0) return value;

    if (matches.length === 1 && matches[0]![0] === value) {
      const resolved = resolvePath(matches[0]![1]!.trim(), context);
      if (resolved === undefined || resolved === null) return value;
      return resolved;
    }

    return value.replace(TOKEN_PATTERN, (_, path: string) => {
      const resolved = resolvePath(path.trim(), context);
      if (resolved === null || resolved === undefined) return '';
      if (typeof resolved === 'object') return JSON.stringify(resolved);
      return String(resolved);
    });
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveTokensInValue(item, context));
  }

  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      result[key] = resolveTokensInValue(val, context);
    }
    return result;
  }

  return value;
}

export function resolveAgentConfigTokens(
  config: AgentRunConfig,
  inputContext: Record<string, unknown>,
  upstreamOutputs: Record<string, unknown> | undefined,
  triggerNodeId?: string
): AgentRunConfig {
  const context = buildAgentTokenContext(inputContext, upstreamOutputs, triggerNodeId);
  const resolved = resolveTokensInValue(config, context) as AgentRunConfig;

  if (typeof config.prompt === 'string') {
    resolved.prompt = resolvePromptTemplate(config.prompt, context);
  }
  if (typeof config.systemMessage === 'string') {
    resolved.systemMessage = resolvePromptTemplate(config.systemMessage, context);
  }

  return resolved;
}

export function containsUnresolvedTokens(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

import type { MissingKeyMode, TokenResolverOptions, WorkflowNode } from '@flowforge/contracts';
import type { GraphIndex } from './scheduler.js';
import { getUpstreamDependencies } from './scheduler.js';

const TOKEN_PATTERN = /\{\{([^}]+)\}\}/g;

export interface PreparedNodeExecutionFields {
  config: Record<string, unknown> | undefined;
  inputContext: Record<string, unknown>;
}

export function prepareNodeExecutionFields(
  node: Pick<WorkflowNode, 'type' | 'config' | 'inputBindings'>,
  context: Record<string, unknown>,
  triggerPayload: Record<string, unknown>,
  resolver: TokenHydrationResolver
): PreparedNodeExecutionFields {
  const resolvedConfig = node.config
    ? (resolver.resolveValue(node.config, context) as Record<string, unknown>)
    : undefined;

  if (node.type.startsWith('trigger.')) {
    return { config: resolvedConfig, inputContext: triggerPayload };
  }

  const hydratedInput =
    (resolver.resolveBindings(node.inputBindings, context) as Record<string, unknown>) ?? {};

  let inputContext = hydratedInput;
  if (node.type === 'action.transform' && Object.keys(hydratedInput).length === 0) {
    inputContext = {};
    for (const [key, value] of Object.entries(context)) {
      if (key === 'trigger') continue;
      if (value && typeof value === 'object' && 'output' in (value as object)) {
        const output = (value as { output: unknown }).output;
        if (output && typeof output === 'object' && !Array.isArray(output)) {
          Object.assign(inputContext, output as Record<string, unknown>);
        }
      }
    }
  }
  if (node.type === 'ai_agent.tools') {
    inputContext = { ...triggerPayload, ...hydratedInput };
    for (const [key, value] of Object.entries(context)) {
      if (key === 'trigger') continue;
      if (value && typeof value === 'object' && 'output' in (value as object)) {
        const output = (value as { output: unknown }).output;
        if (output && typeof output === 'object' && !Array.isArray(output)) {
          inputContext = { ...inputContext, ...(output as Record<string, unknown>) };
        }
      }
    }
  }

  return { config: resolvedConfig, inputContext };
}

export class TokenResolutionError extends Error {
  constructor(
    message: string,
    public readonly token: string
  ) {
    super(message);
    this.name = 'TokenResolutionError';
  }
}

export class TokenHydrationResolver {
  constructor(private readonly options: TokenResolverOptions) {}

  resolveValue(value: unknown, context: Record<string, unknown>): unknown {
    if (typeof value === 'string') {
      return this.resolveString(value, context);
    }

    if (Array.isArray(value)) {
      return value.map((item) => this.resolveValue(item, context));
    }

    if (value !== null && typeof value === 'object') {
      const result: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        result[key] = this.resolveValue(val, context);
      }
      return result;
    }

    return value;
  }

  resolveBindings(
    bindings: Record<string, unknown> | undefined,
    context: Record<string, unknown>
  ): Record<string, unknown> {
    if (!bindings) return {};
    const resolved = this.resolveValue(bindings, context);
    return resolved as Record<string, unknown>;
  }

  private resolveString(template: string, context: Record<string, unknown>): unknown {
    const matches = [...template.matchAll(TOKEN_PATTERN)];

    if (matches.length === 0) {
      return template;
    }

    if (matches.length === 1 && matches[0]![0] === template) {
      const path = matches[0]![1]!.trim();
      return this.resolvePath(path, context);
    }

    return template.replace(TOKEN_PATTERN, (_, path: string) => {
      const resolved = this.resolvePath(path.trim(), context);
      if (resolved === null || resolved === undefined) {
        return '';
      }
      if (typeof resolved === 'object') {
        return JSON.stringify(resolved);
      }
      return String(resolved);
    });
  }

  private resolvePath(path: string, context: Record<string, unknown>): unknown {
    if (!path || path.includes('__proto__') || path.includes('constructor')) {
      throw new TokenResolutionError(`Invalid token path: ${path}`, path);
    }

    const segments = path.split('.');
    let current: unknown = context;

    for (const segment of segments) {
      if (current === null || current === undefined) {
        return this.handleMissing(path);
      }

      if (typeof current !== 'object') {
        return this.handleMissing(path);
      }

      const record = current as Record<string, unknown>;

      if (!(segment in record)) {
        return this.handleMissing(path);
      }

      current = record[segment];
    }

    return current ?? this.handleMissing(path);
  }

  private handleMissing(path: string): unknown {
    switch (this.options.missingKeyMode) {
      case 'null':
        return null;
      case 'default':
        return this.options.defaultValue ?? null;
      case 'fail':
      default:
        throw new TokenResolutionError(`Token path not found: ${path}`, path);
    }
  }
}

export function getAncestorNodeIds(graph: GraphIndex, nodeId: string): Set<string> {
  const ancestors = new Set<string>();
  const stack = [...getUpstreamDependencies(graph, nodeId)];

  while (stack.length > 0) {
    const dep = stack.pop()!;
    if (ancestors.has(dep)) continue;
    ancestors.add(dep);
    stack.push(...getUpstreamDependencies(graph, dep));
  }

  return ancestors;
}

export function getExecutionOrderToTarget(graph: GraphIndex, targetNodeId: string): string[] {
  const order: string[] = [];
  const visited = new Set<string>();

  function visit(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    for (const dep of getUpstreamDependencies(graph, id)) {
      visit(dep);
    }
    order.push(id);
  }

  visit(targetNodeId);
  return order;
}

export function buildExecutionContextForNode(
  nodeId: string,
  triggerNodeId: string,
  triggerPayload: Record<string, unknown>,
  nodeOutputs: Record<string, { output?: Record<string, unknown>; error?: Record<string, unknown>; status: string }>,
  graph: GraphIndex
): Record<string, unknown> {
  const allowed = getAncestorNodeIds(graph, nodeId);
  allowed.add(triggerNodeId);

  const context: Record<string, unknown> = {
    trigger: triggerPayload,
  };

  context[triggerNodeId] = { output: triggerPayload };

  for (const [id, result] of Object.entries(nodeOutputs)) {
    if (allowed.has(id)) {
      context[id] = result;
    }
  }

  return context;
}

export function buildExecutionContext(
  triggerNodeId: string,
  triggerPayload: Record<string, unknown>,
  nodeOutputs: Record<string, { output?: Record<string, unknown>; error?: Record<string, unknown>; status: string }>
): Record<string, unknown> {
  const context: Record<string, unknown> = {
    trigger: triggerPayload,
  };

  context[triggerNodeId] = { output: triggerPayload };

  for (const [nodeId, result] of Object.entries(nodeOutputs)) {
    context[nodeId] = result;
  }

  return context;
}

export function extractUpstreamOutputs(
  context: Record<string, unknown>
): Record<string, unknown> {
  const outputs: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (key === 'trigger') continue;
    if (value && typeof value === 'object' && 'output' in (value as object)) {
      outputs[key] = (value as { output: unknown }).output;
    }
  }
  return outputs;
}

import type { ToolFieldPolicy, ToolNodeAgentConfig, WorkflowNode } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';

export interface ToolDefinition {
  nodeId: string;
  nodeType: string;
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  required: string[];
}

export interface ToolInvocationMergeResult {
  config: Record<string, unknown>;
  inputContext: Record<string, unknown>;
  autofilledFields: string[];
  lockedFields: string[];
}

const CREDENTIAL_DENYLIST = new Set(['credentialRef', 'credential', 'apiKey', 'clientSecret']);

export function sanitizeToolName(nodeType: string, nodeId: string): string {
  const base = nodeType.replace(/[^a-zA-Z0-9_]/g, '_');
  return `${base}_${nodeId}`.slice(0, 64);
}

function resolveFieldPolicy(
  field: string,
  node: WorkflowNode,
  manifest?: PluginManifest
): ToolFieldPolicy {
  const agentTool = node.config?.agentTool as ToolNodeAgentConfig | undefined;
  const policies = agentTool?.fieldPolicies ?? (node.config?.fieldPolicies as Record<string, ToolFieldPolicy> | undefined);
  if (policies?.[field]) return policies[field]!;

  const schema = manifest?.configSchema as
    | { properties?: Record<string, Record<string, unknown>> }
    | undefined;
  const prop = schema?.properties?.[field];
  if (prop?.['x-forgeflow-agentFill'] === false) return 'locked';
  if (CREDENTIAL_DENYLIST.has(field)) return 'locked';
  return 'auto';
}

export function isAutofillEnabled(
  agentAutofill: boolean | undefined,
  node: WorkflowNode
): boolean {
  if (agentAutofill === false) return false;
  const agentTool = node.config?.agentTool as ToolNodeAgentConfig | undefined;
  const allow = agentTool?.allowAgentAutofill ?? node.config?.allowAgentAutofill;
  if (allow === false) return false;
  return true;
}

export function buildToolSchema(input: {
  node: WorkflowNode;
  manifest: PluginManifest;
  autofillEnabled: boolean;
}): ToolDefinition {
  const { node, manifest, autofillEnabled } = input;
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  for (const [key, schema] of Object.entries(manifest.inputs.properties ?? {})) {
    properties[key] = schema;
  }
  for (const key of manifest.inputs.required ?? []) {
    required.push(key);
  }

  if (autofillEnabled) {
    const configSchema = manifest.configSchema as
      | { properties?: Record<string, Record<string, unknown>>; required?: string[] }
      | undefined;
    for (const [field, schema] of Object.entries(configSchema?.properties ?? {})) {
      const policy = resolveFieldPolicy(field, node, manifest);
      if (policy !== 'auto') continue;
      properties[`config.${field}`] = {
        ...schema,
        description: `Config: ${schema.title ?? field}`,
      };
    }
  }

  return {
    nodeId: node.id,
    nodeType: node.type,
    name: sanitizeToolName(node.type, node.id),
    description: manifest.description ?? manifest.name,
    parameters: { type: 'object', properties, ...(required.length ? { required } : {}) },
    required,
  };
}

export function mergeToolInvocation(input: {
  node: WorkflowNode;
  manifest: PluginManifest;
  llmArgs: Record<string, unknown>;
  autofillEnabled: boolean;
}): ToolInvocationMergeResult {
  const { node, manifest, llmArgs, autofillEnabled } = input;
  const config: Record<string, unknown> = { ...(node.config ?? {}) };
  const inputContext: Record<string, unknown> = {};
  const autofilledFields: string[] = [];
  const lockedFields: string[] = [];

  for (const [key, value] of Object.entries(llmArgs)) {
    if (key.startsWith('config.')) {
      const field = key.slice('config.'.length);
      const policy = resolveFieldPolicy(field, node, manifest);
      if (policy === 'locked' || !autofillEnabled) {
        lockedFields.push(field);
        continue;
      }
      config[field] = value;
      autofilledFields.push(field);
      continue;
    }
    inputContext[key] = value;
  }

  for (const field of Object.keys((manifest.configSchema as { properties?: Record<string, unknown> })?.properties ?? {})) {
    const policy = resolveFieldPolicy(field, node, manifest);
    if (policy === 'locked' || policy === 'required-user' || CREDENTIAL_DENYLIST.has(field)) {
      lockedFields.push(field);
    }
  }

  return { config, inputContext, autofilledFields, lockedFields };
}

export function validateRequiredConfig(
  node: WorkflowNode,
  manifest: PluginManifest,
  config: Record<string, unknown>
): string | null {
  const schema = manifest.configSchema as
    | { required?: string[]; properties?: Record<string, unknown> }
    | undefined;
  for (const field of schema?.required ?? []) {
    const policy = resolveFieldPolicy(field, node, manifest);
    if (policy === 'auto' && (config[field] === undefined || config[field] === '')) {
      return `Missing required config field "${field}"`;
    }
    if (policy === 'required-user' && (config[field] === undefined || config[field] === '')) {
      return `User must configure "${field}" before publish/run`;
    }
  }
  return null;
}

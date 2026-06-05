import type { WorkflowScript } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';

export type CompilerMode = 'replace' | 'patch';

export interface CompileRequest {
  prompt: string;
  workflowId: string;
  workflowName?: string;
  tenantId?: string;
  mode?: CompilerMode;
  manifests: PluginManifest[];
  currentScript?: WorkflowScript | null;
}

export interface CompileSuccess {
  ok: true;
  script: WorkflowScript;
  explanation: string;
  matchedPlugins: string[];
}

export interface CompileFailure {
  ok: false;
  error: string;
  suggestions?: string[];
}

export type CompileResult = CompileSuccess | CompileFailure;

export interface WorkflowCompiler {
  compile(request: CompileRequest): Promise<CompileResult>;
}

export type CompilerBackend = 'stub' | 'openai';

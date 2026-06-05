import type { CompilerBackend, WorkflowCompiler } from './types.js';
import { StubWorkflowCompiler } from './stub-compiler.js';

export function createCompiler(backend?: CompilerBackend | string): WorkflowCompiler {
  const selected = (backend ?? process.env.AI_COMPILER ?? 'stub').toLowerCase();
  if (selected === 'stub') {
    return new StubWorkflowCompiler();
  }
  if (selected === 'openai') {
    throw new Error('OpenAI compiler is not implemented yet (Phase 4b). Set AI_COMPILER=stub.');
  }
  throw new Error(`Unknown AI_COMPILER backend: ${selected}`);
}

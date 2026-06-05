import {
  contractValidator,
  validateWorkflowGraphIntegrity,
  type WorkflowScript,
} from '@flowforge/contracts';

export function validateCompiledScript(script: WorkflowScript): { valid: true } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  try {
    contractValidator.validateWorkflowScript(script);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    validateWorkflowGraphIntegrity(script);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return { valid: true };
}

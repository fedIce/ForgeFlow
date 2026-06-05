import _Ajv from 'ajv';
import type { ErrorObject, ValidateFunction } from 'ajv';
import _addFormats from 'ajv-formats';

const Ajv = _Ajv as unknown as new (options?: object) => {
  compile(schema: object): ValidateFunction;
};
const addFormats = _addFormats as unknown as (ajv: InstanceType<typeof Ajv>) => void;
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NormalizedEventEnvelope, WorkflowScript } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadSchema(relativePath: string): object {
  const schemaPath = join(__dirname, '..', relativePath);
  return JSON.parse(readFileSync(schemaPath, 'utf-8')) as object;
}

export class SchemaValidationError extends Error {
  constructor(
    message: string,
    public readonly errors: ErrorObject[] | null | undefined
  ) {
    super(message);
    this.name = 'SchemaValidationError';
  }
}

export class ContractValidator {
  private readonly ajv: InstanceType<typeof Ajv>;
  private readonly validateWorkflow: ValidateFunction;
  private readonly validateIngress: ValidateFunction;

  constructor() {
    this.ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(this.ajv);

    this.validateWorkflow = this.ajv.compile(loadSchema('schemas/workflow/v1.json'));
    this.validateIngress = this.ajv.compile(loadSchema('schemas/ingress/v1.json'));
  }

  validateWorkflowScript(script: unknown): asserts script is WorkflowScript {
    const valid = this.validateWorkflow(script);
    if (!valid) {
      throw new SchemaValidationError(
        'Workflow script failed schema validation',
        this.validateWorkflow.errors
      );
    }
  }

  validateIngressEnvelope(envelope: unknown): asserts envelope is NormalizedEventEnvelope {
    const valid = this.validateIngress(envelope);
    if (!valid) {
      throw new SchemaValidationError(
        'Ingress envelope failed schema validation',
        this.validateIngress.errors
      );
    }
  }

  isValidWorkflow(script: unknown): script is WorkflowScript {
    return this.validateWorkflow(script) === true;
  }

  isValidIngress(envelope: unknown): envelope is NormalizedEventEnvelope {
    return this.validateIngress(envelope) === true;
  }
}

export function validateWorkflowGraphIntegrity(script: WorkflowScript): void {
  const nodeIds = new Set(script.nodes.map((n) => n.id));

  for (const entry of script.entrypoints) {
    if (!nodeIds.has(entry)) {
      throw new SchemaValidationError(`Entrypoint node "${entry}" not found in nodes`, null);
    }
  }

  for (const edge of script.edges) {
    if (!nodeIds.has(edge.sourceNode)) {
      throw new SchemaValidationError(`Edge source "${edge.sourceNode}" not found`, null);
    }
    if (!nodeIds.has(edge.targetNode)) {
      throw new SchemaValidationError(`Edge target "${edge.targetNode}" not found`, null);
    }
  }

  const adjacency = buildAdjacency(script);
  if (hasCycle(adjacency, nodeIds)) {
    throw new SchemaValidationError('Workflow graph contains cycles; DAG required', null);
  }
}

function buildAdjacency(script: WorkflowScript): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const node of script.nodes) {
    adj.set(node.id, []);
  }
  for (const edge of script.edges) {
    if ((edge.edgeKind ?? 'execution') === 'attachment') continue;
    adj.get(edge.sourceNode)?.push(edge.targetNode);
  }
  return adj;
}

function hasCycle(adjacency: Map<string, string[]>, nodeIds: Set<string>): boolean {
  const visited = new Set<string>();
  const stack = new Set<string>();

  function dfs(nodeId: string): boolean {
    if (stack.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;

    visited.add(nodeId);
    stack.add(nodeId);

    for (const neighbor of adjacency.get(nodeId) ?? []) {
      if (dfs(neighbor)) return true;
    }

    stack.delete(nodeId);
    return false;
  }

  for (const nodeId of nodeIds) {
    if (dfs(nodeId)) return true;
  }
  return false;
}

export const contractValidator = new ContractValidator();

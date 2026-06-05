export const WORKFLOW_SCHEMA_VERSION = '1.0.0' as const;
export const INGRESS_SCHEMA_VERSION = '1.0.0' as const;
export const EXECUTION_SCHEMA_VERSION = '1.0.0' as const;

export type SourceHandle = 'onSuccess' | 'onError' | 'default';

export type EdgeKind = 'execution' | 'attachment';

export type AttachmentType = 'chatModel' | 'memory' | 'tool';

export type AgentPortHandle = AttachmentType;

export type ToolFieldPolicy = 'auto' | 'locked' | 'required-user';

export interface ToolNodeAgentConfig {
  allowAgentAutofill?: boolean;
  fieldPolicies?: Record<string, ToolFieldPolicy>;
}

export interface RetryPolicy {
  maxAttempts?: number;
  backoffMs?: number;
  backoffMultiplier?: number;
}

export interface WorkflowNode {
  id: string;
  type: string;
  config?: Record<string, unknown>;
  inputBindings?: Record<string, unknown>;
  retryPolicy?: RetryPolicy;
}

export interface WorkflowEdge {
  id: string;
  edgeKind?: EdgeKind;
  attachmentType?: AttachmentType;
  sourceNode: string;
  sourceHandle?: SourceHandle | 'attachment';
  targetNode: string;
  targetHandle?: string;
  conditions?: Record<string, unknown>;
}

export interface WorkflowMetadata {
  tenantId?: string;
  createdAt?: string;
  updatedAt?: string;
  tags?: string[];
  [key: string]: unknown;
}

export interface WorkflowScript {
  schemaVersion: typeof WORKFLOW_SCHEMA_VERSION;
  id: string;
  name: string;
  description?: string;
  entrypoints: string[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  metadata?: WorkflowMetadata;
}

export type IngressChannel = 'webhook' | 'api' | 'widget' | 'manual' | 'internal';

export interface NormalizedEventEnvelope {
  schemaVersion: typeof INGRESS_SCHEMA_VERSION;
  eventId: string;
  idempotencyKey: string;
  tenantId: string;
  workflowId: string;
  workflowVersionId?: string;
  entrypointNodeId: string;
  channel: IngressChannel;
  payload: Record<string, unknown>;
  receivedAt: string;
  metadata?: Record<string, unknown>;
}

export interface ErrorEnvelope {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  retryable?: boolean;
  stack?: string;
}

export type NodeExecutionStatus = 'success' | 'error' | 'skipped';
export type RunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
export type StepStatus = 'pending' | 'running' | 'success' | 'error' | 'skipped' | 'retrying';

export interface NodeExecutionInput {
  runId: string;
  nodeId: string;
  nodeType: string;
  tenantId: string;
  attempt: number;
  config?: Record<string, unknown>;
  inputContext: Record<string, unknown>;
  upstreamOutputs?: Record<string, unknown>;
  workflowScript?: WorkflowScript;
}

export interface NodeExecutionOutput {
  status: NodeExecutionStatus;
  output?: Record<string, unknown>;
  error?: ErrorEnvelope;
  metrics?: {
    durationMs?: number;
    retryCount?: number;
  };
}

export interface RunStepRecord {
  stepId: string;
  runId: string;
  nodeId: string;
  nodeType: string;
  attempt: number;
  status: StepStatus;
  inputContext?: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: ErrorEnvelope;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
}

export interface RunRecord {
  runId: string;
  tenantId: string;
  workflowId: string;
  workflowVersionId: string;
  status: RunStatus;
  entrypointNodeId: string;
  idempotencyKey: string;
  eventId: string;
  startedAt: string;
  completedAt?: string;
  error?: ErrorEnvelope;
}

export interface TelemetryEvent {
  eventType: 'run.started' | 'run.completed' | 'run.failed' | 'step.started' | 'step.completed' | 'step.failed' | 'step.retrying';
  runId: string;
  tenantId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

export type MissingKeyMode = 'fail' | 'null' | 'default';

export interface TokenResolverOptions {
  missingKeyMode: MissingKeyMode;
  defaultValue?: unknown;
}

export interface NodeExecutor {
  execute(input: NodeExecutionInput): Promise<NodeExecutionOutput>;
}

export interface WorkflowStore {
  getActiveVersion(tenantId: string, workflowId: string): Promise<{ versionId: string; script: WorkflowScript } | null>;
  getVersion(tenantId: string, workflowVersionId: string): Promise<{ versionId: string; script: WorkflowScript } | null>;
}

export interface RuntimeContextStore {
  getContext(runId: string): Promise<Record<string, unknown>>;
  setContext(runId: string, context: Record<string, unknown>): Promise<void>;
  appendNodeOutput(runId: string, nodeId: string, output: Record<string, unknown>): Promise<void>;
  pushTelemetry(event: TelemetryEvent): Promise<void>;
  getTelemetryBuffer(runId: string): Promise<TelemetryEvent[]>;
  clearTelemetryBuffer(runId: string): Promise<void>;
}

export interface RunHistoryStore {
  createRun(record: RunRecord): Promise<void>;
  updateRun(runId: string, updates: Partial<RunRecord>): Promise<void>;
  appendStep(step: RunStepRecord): Promise<void>;
  checkIdempotency(tenantId: string, idempotencyKey: string): Promise<string | null>;
  registerIdempotency(tenantId: string, idempotencyKey: string, runId: string): Promise<void>;
}

export interface FlushWorker {
  flushRun(runId: string): Promise<void>;
}

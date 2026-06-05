---
name: FlowForge Phase 1
overview: Build Layer 1 (Core Engine & Hybrid Storage Data Foundation) as a standalone, contract-first runtime that can execute workflow JSON graphs independent of UI, plugin internals, and inbound channel specifics.
todos:
  - id: phase1-contracts
    content: Define and version Workflow JSON + execution boundary contracts
    status: completed
  - id: phase1-data-model
    content: Implement PostgreSQL relational+JSONB model and Redis runtime key strategy
    status: completed
  - id: phase1-engine
    content: Build deterministic DAG scheduler with branching/retry semantics
    status: completed
  - id: phase1-resolver
    content: Ship secure token hydration/context resolver with strict modes
    status: completed
  - id: phase1-observability
    content: Add telemetry, error envelopes, and Redis-to-Postgres flush pipeline
    status: completed
  - id: phase1-validation
    content: Deliver contract/simulation/load tests and Layer 2 handoff docs
    status: completed
isProject: false
---

# Phase 1 Plan: Layer 1 Foundation (Core Engine + Data Infrastructure)

## Goal

Deliver a production-ready Layer 1 foundation for FlowForge that can ingest normalized events, load workflow definitions, execute graph steps, and persist runtime history/telemetry through strict JSON contracts.

## Scope Boundaries (What Phase 1 Includes)

- Core multi-tenant data model and storage strategy (PostgreSQL + Redis responsibilities).
- Versioned Workflow Script JSON schema (nodes, edges, handles, configs, metadata).
- Execution Engine v1 for async DAG traversal, branching, and context propagation.
- Token hydration/evaluation (`{{...}}`) in node inputs using isolated resolver logic.
- Runtime observability primitives (run logs, node logs, state snapshots, error ledger).
- Contract tests validating decoupling boundaries and execution correctness.

## Out of Scope (Deferred)

- Plugin SDK/CLI authoring workflows (Layer 2).
- Visual canvas/grid/shelf rendering or auto-layout UX (Layer 3).
- Natural-language compiler, AI agent orchestration UX, or phone channel features (Layers 4-5).
- Restaurant vertical pack and monetization rollout (Layer 6).

## Decoupling Contracts to Lock Early

- **Workflow Definition Contract**: Engine accepts only canonical workflow JSON (no UI-coupled fields required to run).
- **Execution Contract**: Every node execution receives `inputContext` and returns structured `output` + `status`.
- **Ingress Contract**: Any inbound channel must provide a normalized event envelope before entering the engine.
- **Persistence Contract**: Runtime state written to Redis is ephemeral; durable history is persisted in PostgreSQL.
- **Schema Governance**: JSON schemas are versioned; engine supports explicit schema-version validation at load time.

## Workstreams

### 1) Data Foundation (PostgreSQL + Redis)

- Design core relational tables for tenants, users, workflows, workflow_versions, runs, run_steps, and usage_events.
- Store workflow graph documents as JSONB with indexes optimized for workflow lookup/version retrieval.
- Define Redis key model for active run context, queue state, and short-lived telemetry buffers.
- Implement asynchronous flush pipeline from Redis runtime buffers to PostgreSQL durable logs.

### 2) Workflow Script Representation (Schema v1)

- Author JSON Schema for workflow graph:
  - `nodes[]` with `id`, `type`, `config`, `inputBindings`, `retryPolicy`.
  - `edges[]` with `sourceNode`, `sourceHandle`, `targetNode`, `targetHandle`, `conditions`.
  - `entrypoints[]`, `metadata`, and `schemaVersion`.
- Add schema validation at workflow publish/activate time.
- Produce example fixtures for representative flows: linear, branch-on-success/error, multi-branch fan-out.

### 3) Execution Engine v1

- Build run bootstrap flow: validate ingress envelope, resolve tenant/workflow version, initialize run context.
- Implement DAG traversal scheduler with ready-queue semantics and deterministic step ordering.
- Support branch routing on `onSuccess` / `onError` handles.
- Add retry and terminal failure behavior with clear error propagation semantics.

### 4) Token Hydration + Context Resolver

- Implement isolated resolver for placeholders like `{{node_trigger_1.output.customer_name}}`.
- Support JSONPath-style extraction and strict missing-key behavior modes (`fail`, `null`, `default`).
- Enforce safe evaluation (no arbitrary code execution, no plugin-side runtime mutation of global context).

### 5) Observability + Reliability

- Emit run-level and step-level telemetry events.
- Persist run timelines and structured error envelopes for replay/debugging.
- Add idempotency keys and duplicate-event protections at ingress.
- Define SLO-oriented metrics: run success rate, p95 step latency, queue depth, retry rate.

### 6) Test & Validation Harness

- Contract tests for schema compatibility and node execution interface.
- Simulation tests for complex graph topologies (branching, retries, partial failures).
- Load sanity tests for concurrent runs and Redis flush durability.
- Golden tests for token hydration edge cases.

## Suggested Sequence (8 Weeks)

- **Week 1-2**: Data model + schema v1 + validation pipeline.
- **Week 3-4**: Core scheduler/execution loop + branch handling.
- **Week 5**: Token hydration/context resolver hardening.
- **Week 6**: Telemetry, persistence flush, error model.
- **Week 7**: Contract, simulation, and load tests.
- **Week 8**: Stabilization, docs, and Layer 2 handoff package.

## Handoff Artifacts Required for Phase 2

- Workflow JSON Schema v1 and compatibility policy.
- Engine execution contract docs (input/output/error envelopes).
- Redis/PostgreSQL data dictionaries + retention rules.
- Test fixtures and replayable execution traces.
- “Layer 2 Integration Guide” defining exactly how Plugin SDK must conform.

## Risk Controls

- **Schema churn risk**: enforce versioned schema with deprecation window.
- **Runtime coupling drift**: reject non-canonical fields at engine boundary.
- **Telemetry overhead**: batch Redis flush and cap payload size per step.
- **Execution nondeterminism**: deterministic scheduler ordering + reproducible run IDs.

## Definition of Done (Phase 1)

- Engine executes canonical workflow JSON with deterministic branching and retry behavior.
- Multi-tenant workflow/run persistence is production-safe and queryable.
- Redis-backed runtime context and durable PostgreSQL history are both operational.
- Contract + integration tests pass for representative graph patterns.
- Layer 2 team can implement plugin runtime against published contracts without engine changes.

## Architecture View (Phase 1)

```mermaid
flowchart TD
  ingressAdapter[IngressAdapter] --> eventEnvelope[NormalizedEventEnvelope]
  eventEnvelope --> engineController[ExecutionEngineController]
  engineController --> workflowStore[WorkflowStorePostgresJSONB]
  engineController --> contextState[RuntimeContextRedis]
  engineController --> tokenResolver[TokenHydrationResolver]
  tokenResolver --> nodeExecutor[NodeExecutionInterface]
  nodeExecutor --> contextState
  contextState --> telemetryBuffer[TelemetryBufferRedis]
  telemetryBuffer --> flushWorker[FlushWorker]
  flushWorker --> runHistory[RunHistoryPostgres]
```




---
name: FlowForge Layer 2
overview: "Build Layer 2 (Plugin SDK & Developer Framework) on top of the completed Layer 1 engine: manifest-driven plugins, isolated runtime execution, auth/webhook abstractions, a local CLI, and reference built-in plugins ready for Layer 3 shelf rendering."
todos:
  - id: layer2-manifest
    content: Define plugin-manifest.schema.json, types, and AJV validator in @flowforge/plugin-sdk
    status: completed
  - id: layer2-sdk-core
    content: Build PluginRegistry, CompositeNodeExecutor, PluginContext, and IsolatedPluginRuntime
    status: completed
  - id: layer2-builtin-plugins
    content: Implement reference built-in plugins matching Layer 1 workflow fixtures
    status: completed
  - id: layer2-auth-webhooks
    content: Add Postgres migration + CredentialStore and WebhookRegistry abstractions
    status: completed
  - id: layer2-cli
    content: Ship @flowforge/cli with validate, test, run, pack, and publish commands
    status: completed
  - id: layer2-validation
    content: Add integration tests, PLUGIN_ARCHITECTURE.md, and Layer 3 handoff guide
    status: completed
isProject: false
---

# Phase 2 Plan: Layer 2 — Plugin SDK & Developer Framework

## Goal

Deliver a decoupled plugin developer platform that lets third-party and internal developers build, validate, test, and register workflow nodes against the Layer 1 engine — without modifying engine internals.

Layer 2 sits directly on the contracts defined in [docs/LAYER2_INTEGRATION_GUIDE.md](docs/LAYER2_INTEGRATION_GUIDE.md), schema policy in [docs/SCHEMA_COMPATIBILITY.md](docs/SCHEMA_COMPATIBILITY.md), and persistence patterns in [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md).

## Current Foundation (Layer 1 — Done)


| Package                                      | Relevant Surface                                                     |
| -------------------------------------------- | -------------------------------------------------------------------- |
| `[@flowforge/contracts](packages/contracts)` | `NodeExecutor`, `NodeExecutionInput/Output`, workflow schema v1      |
| `[@flowforge/engine](packages/engine)`       | `ExecutionEngine`, `MockNodeExecutor`, token resolver, DAG scheduler |
| `[@flowforge/storage](packages/storage)`     | Postgres/Redis stores, telemetry flush, in-memory test adapters      |


Layer 1 explicitly deferred manifest validation and plugin runtime to Layer 2 ([docs/SCHEMA_COMPATIBILITY.md](docs/SCHEMA_COMPATIBILITY.md) line 61). Layer 2 must close that gap.

## Scope Boundaries

### In Scope

- Plugin manifest JSON Schema + TypeScript types (PDF spec)
- `@flowforge/plugin-sdk` — registry, handler contracts, runtime wrapper
- Runtime isolation boundary (structured JSON in/out only; no main-thread plugin code)
- Auth credential + webhook registration abstractions
- Local Developer CLI (`validate`, `test`, `run`, `pack`)
- Reference built-in plugins matching existing workflow fixtures
- PostgreSQL plugin catalog tables + manifest persistence
- `PLUGIN_ARCHITECTURE.md` + Layer 3 handoff docs
- Contract/integration tests proving plugins run through real `ExecutionEngine`

### Out of Scope (Deferred)

- Visual canvas, plugin shelf UI, auto-layout (Layer 3)
- Natural-language compiler consuming `ai_hints` (Layer 4)
- Embeddable widgets, inbound channel adapters (Layer 5)
- Restaurant vertical pack, marketplace billing (Layer 6)

## Decoupling Contracts to Lock

```mermaid
flowchart TD
  pluginPkg[PluginPackage] --> manifest[PluginManifestJSON]
  manifest --> cliValidate[CLIValidate]
  manifest --> catalog[PluginCatalogPostgres]
  catalog --> registry[PluginRegistry]
  registry --> isolatedRuntime[IsolatedPluginRuntime]
  isolatedRuntime --> nodeExecutor[CompositeNodeExecutor]
  nodeExecutor --> engine[ExecutionEngineLayer1]
  authStore[CredentialStore] --> isolatedRuntime
  webhookStore[WebhookRegistry] --> isolatedRuntime
```



- **Manifest Contract**: Self-contained package with `manifest.json`, handler entry, auth config schema, I/O schemas, `ai_hints`, and `compatibleWorkflowSchema: ["1.0.0"]`
- **Handler Contract**: `(input: NodeExecutionInput, ctx: PluginContext) => Promise<NodeExecutionOutput>` — no direct DB/Redis access
- **Runtime Contract**: Engine invokes only `CompositeNodeExecutor`; plugins run in isolated worker/subprocess with JSON serialization boundary
- **Auth Contract**: Plugins request credentials via `ctx.credentials.get(ref)` — never read raw tenant secrets from plugin code paths
- **Catalog Contract**: Published manifests stored in Postgres; runtime resolves `node.type` → handler via registry loaded from catalog + built-ins

## Workstreams

### 1) Plugin Manifest Specification

Author schema aligned with PDF `plugin-manifest.schema.json`:

- **File**: `[packages/plugin-sdk/schemas/plugin-manifest.schema.json](packages/plugin-sdk/schemas/plugin-manifest.schema.json)`
- **Required fields**: `id`, `name`, `version`, `category`, `ai_hints`, `inputs`, `outputs`, `compatibleWorkflowSchema`
- **Extended fields** (Layer 2 additions):
  - `entry`: handler module path
  - `auth`: optional credential schema (type, scopes, refresh rules)
  - `webhooks`: optional inbound registration template
  - `configSchema`: static node config JSON Schema for canvas forms (Layer 3 prep)
  - `runtime`: `{ isolation: "worker" | "subprocess", timeoutMs }`

Add AJV validator mirroring `[packages/contracts/src/validator.ts](packages/contracts/src/validator.ts)` pattern.

### 2) `@flowforge/plugin-sdk` Package

New workspace package with:


| Module                             | Responsibility                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `manifest/`                        | Types, validator, semver + id pattern checks                                                  |
| `registry/PluginRegistry.ts`       | Map `nodeType` → handler; built-in + catalog merge                                            |
| `runtime/CompositeNodeExecutor.ts` | Implements Layer 1 `NodeExecutor`; delegates to registry                                      |
| `runtime/IsolatedPluginRuntime.ts` | Worker/subprocess wrapper; enforces timeout + JSON boundary                                   |
| `runtime/PluginContext.ts`         | Credentials, logging, webhook helpers passed to handlers                                      |
| `auth/CredentialStore.ts`          | Interface + Postgres impl for tenant-scoped encrypted refs                                    |
| `webhooks/WebhookRegistry.ts`      | Interface for registering/listing plugin webhook endpoints                                    |
| `testing/PluginTestHarness.ts`     | Answers PDF open question: simulates upstream context, runs fixture workflows via real engine |


**Replace production use of `MockNodeExecutor`** in integration paths with `CompositeNodeExecutor` + built-in plugins; keep `MockNodeExecutor` for unit tests only.

Key integration point from [docs/LAYER2_INTEGRATION_GUIDE.md](docs/LAYER2_INTEGRATION_GUIDE.md):

```typescript
// CompositeNodeExecutor wraps registry — engine unchanged
const executor = new CompositeNodeExecutor(registry, isolatedRuntime);
const engine = new ExecutionEngine({ ..., nodeExecutor: executor });
```

### 3) Runtime Isolation Strategy

Per PDF: plugins never execute raw code on the application main thread.

**Phase 2 approach** (pragmatic MVP):

- Default: `worker_threads` with structured clone serialization of `NodeExecutionInput`
- Fallback: `child_process.fork` for plugins declaring `runtime.isolation: "subprocess"`
- Hard limits: `timeoutMs` (default 30s), max output payload size (e.g. 256KB), no `eval`/dynamic require in SDK loader
- Errors normalized to Layer 1 `ErrorEnvelope` with `retryable` flag preserved

Worker crash → `{ status: "error", error: { code: "PLUGIN_CRASH", retryable: true } }` — engine `onError` branch handles it.

### 4) Auth & Webhook Runtime Abstraction

Extend Layer 1 data model ([docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md)) with migration `002_plugin_catalog.sql`:


| Table                    | Purpose                                                                      |
| ------------------------ | ---------------------------------------------------------------------------- |
| `plugins`                | Global plugin identity (`id`, publisher, status)                             |
| `plugin_versions`        | Versioned manifest JSONB, `schema_version`, publish timestamp                |
| `tenant_plugin_installs` | Which plugins a tenant has enabled                                           |
| `plugin_credentials`     | Encrypted credential blobs keyed by `(tenant_id, plugin_id, credential_ref)` |
| `plugin_webhooks`        | Registered inbound endpoints per tenant/plugin                               |


Implement:

- `PostgresCredentialStore` — encrypt at rest (AES-256-GCM via env `CREDENTIAL_ENCRYPTION_KEY`)
- `PostgresWebhookRegistry` — CRUD + lookup by path/token for Layer 5 adapters
- `InMemory`* variants for CLI local testing

Plugins access these only through `PluginContext`, not direct SQL.

### 5) Local Developer CLI (`@flowforge/cli`)

Binary: `flowforge` (npm workspace package)


| Command                                                   | Behavior                                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `flowforge plugin validate [path]`                        | Validate manifest against schema; check `compatibleWorkflowSchema`                                            |
| `flowforge plugin test [path]`                            | Run handler unit tests + manifest I/O schema conformance                                                      |
| `flowforge plugin run --fixture <name> --manifest <path>` | Execute plugin against `[packages/contracts/fixtures/](packages/contracts/fixtures/)` via `PluginTestHarness` |
| `flowforge plugin pack [path]`                            | Bundle manifest + handler into publishable tarball with checksum                                              |
| `flowforge plugin publish [path]`                         | Upload to local/dev plugin catalog (Postgres); no marketplace billing yet                                     |


CLI runs fully decoupled from live SaaS — uses in-memory stores by default, optional `--database-url` for catalog publish.

### 6) Reference Built-in Plugins

Ship minimal plugins matching Layer 1 test fixtures under `packages/plugins/`:


| Plugin ID          | Category | Used In         |
| ------------------ | -------- | --------------- |
| `trigger.webhook`  | trigger  | All fixtures    |
| `action.transform` | action   | linear-workflow |
| `action.notify`    | action   | linear, branch  |
| `action.validate`  | action   | branch-workflow |
| `action.log`       | action   | fanout-workflow |
| `action.aggregate` | action   | fanout-workflow |


Each plugin: `manifest.json` + `handler.ts` + co-located tests. Registered as built-ins in `PluginRegistry` at startup.

### 7) Documentation & Layer 3 Handoff


| Artifact                           | Content                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| `docs/PLUGIN_ARCHITECTURE.md`      | Full manifest spec, lifecycle, isolation model, auth/webhook flows                        |
| `docs/LAYER3_INTEGRATION_GUIDE.md` | How shelf reads manifests (`configSchema`, category, icons), form map parser expectations |
| Update `README.md`                 | Add Layer 2 quick start + CLI usage                                                       |


Handoff deliverables for Layer 3:

- Published manifest schema with `configSchema` for dynamic form rendering
- `PluginCatalogStore.listByCategory(tenantId)` API
- Example manifest with all UI-relevant metadata fields

### 8) Test & Validation Harness


| Test Type               | Coverage                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------- |
| Manifest contract tests | Valid/invalid manifests, semver, category enum, ai_hints required                       |
| Registry tests          | Built-in resolution, unknown type → `PLUGIN_NOT_FOUND`                                  |
| Isolation tests         | Timeout, crash recovery, oversized output rejection                                     |
| Integration tests       | Each fixture workflow runs end-to-end through `ExecutionEngine` + real built-in plugins |
| CLI smoke tests         | `validate`, `run --fixture linear-workflow` exit 0                                      |
| Credential tests        | Encrypt/decrypt round-trip, tenant isolation                                            |


Target: **40+ tests** across plugin-sdk, cli, and plugins packages.

## Suggested Sequence (6 Weeks)

- **Week 1**: Manifest schema, types, validator, `PLUGIN_ARCHITECTURE.md`
- **Week 2**: `PluginRegistry`, `CompositeNodeExecutor`, `PluginContext`
- **Week 3**: Isolated runtime (worker/subprocess), built-in reference plugins
- **Week 4**: Postgres catalog migration, credential + webhook stores
- **Week 5**: CLI (`validate`, `test`, `run`, `pack`, `publish`)
- **Week 6**: Integration tests, Layer 3 handoff docs, stabilization

## Risk Controls


| Risk                          | Mitigation                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Plugin code escapes isolation | Strict JSON boundary; no shared mutable state; worker kill on timeout          |
| Manifest drift from engine    | Enforce `compatibleWorkflowSchema`; CI validates all built-ins                 |
| Credential leakage            | Encrypt at rest; plugins receive scoped handles only via `PluginContext`       |
| CLI test fidelity             | `PluginTestHarness` uses real `ExecutionEngine` + fixture workflows, not mocks |
| Layer 3 coupling              | `configSchema` in manifest; no canvas coordinates in plugin packages           |


## Definition of Done

- Plugin manifest schema validated by CLI and SDK
- `CompositeNodeExecutor` runs all three Layer 1 fixture workflows using built-in plugins through isolated runtime
- Developers can scaffold, validate, test, and publish a plugin locally without touching engine code
- Auth credentials and webhook registrations persist in Postgres with tenant isolation
- Layer 3 team can load plugin manifests from catalog and render shelf categories from manifest metadata
- All contract + integration tests pass; Layer 3 handoff guide published

## Architecture View

```mermaid
flowchart TD
  dev[PluginDeveloper] --> cli[FlowForgeCLI]
  cli --> validate[ManifestValidator]
  cli --> harness[PluginTestHarness]
  harness --> engine[ExecutionEngine]
  dev --> publish[PluginPublish]
  publish --> catalogDb[PluginCatalogPostgres]
  catalogDb --> registry[PluginRegistry]
  registry --> composite[CompositeNodeExecutor]
  composite --> isolated[IsolatedPluginRuntime]
  isolated --> handler[PluginHandler]
  handler --> credStore[CredentialStore]
  handler --> webhookReg[WebhookRegistry]
  composite --> engine
  engine --> layer1Store[Layer1PostgresRedis]
```




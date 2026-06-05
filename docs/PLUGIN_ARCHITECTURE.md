# Plugin Architecture — Layer 2

FlowForge plugins are self-contained packages that extend the workflow engine through a strict manifest and handler contract. The engine never executes plugin code directly on the main thread.

## Package Structure

```
my-plugin/
├── manifest.json       # Required: metadata, I/O schemas, ai_hints
├── handler.ts          # Required: execute function
└── tests/              # Optional: handler unit tests
```

## Manifest Specification

Schema: [`packages/plugin-sdk/schemas/plugin-manifest.schema.json`](../packages/plugin-sdk/schemas/plugin-manifest.schema.json)

### Required Fields

| Field | Description |
|-------|-------------|
| `id` | Namespaced identifier, e.g. `action.http` |
| `name` | Human-readable display name |
| `version` | Semver `MAJOR.MINOR.PATCH` |
| `category` | `trigger`, `action`, `ai_agent`, `utility`, `data_store` |
| `compatibleWorkflowSchema` | Must include `"1.0.0"` |
| `entry` | Handler module path relative to package root |
| `ai_hints` | Keywords + purpose for Layer 4 AI compiler |
| `inputs` | JSON Schema properties for dynamic bindings |
| `outputs` | JSON Schema properties for downstream token paths |

### Optional Fields

| Field | Purpose |
|-------|---------|
| `configSchema` | Static node config form schema (Layer 3 canvas) |
| `auth` | Credential type and scopes |
| `webhooks` | Inbound endpoint template |
| `runtime` | Isolation mode, timeout, max output size |
| `icon` | Shelf display icon identifier |

## Handler Contract

```typescript
type PluginHandler = (
  input: NodeExecutionInput,
  ctx: PluginContext
) => Promise<NodeExecutionOutput>;
```

Handlers receive **hydrated** `inputContext` — never parse `{{tokens}}` in plugin code.

### PluginContext

| API | Description |
|-----|-------------|
| `ctx.credentials.get(ref)` | Retrieve tenant-scoped encrypted credentials |
| `ctx.credentials.getForPlugin(pluginId, ref)` | Lookup credentials stored under another plugin id (e.g. shared Google OAuth) |
| `ctx.credentials.setForPlugin(pluginId, ref, credential)` | Persist updated credentials for another plugin id |
| `ctx.webhooks.register(path, methods)` | Register inbound webhook endpoint |
| `ctx.log.info/warn/error` | Structured logging |

## Runtime Isolation

| Mode | Behavior |
|------|----------|
| `inline` | Handler runs in-process (default for built-ins) |
| `worker` | Handler runs in `worker_threads` with JSON boundary |
| `subprocess` | Reserved for heavy isolation (Phase 2 stub) |

Limits:
- Default timeout: 30 seconds
- Max output: 256 KB
- Worker crash → `PLUGIN_CRASH` error with `retryable: true`

## Execution Flow

```mermaid
sequenceDiagram
  participant Engine as ExecutionEngine
  participant Composite as CompositeNodeExecutor
  participant Registry as PluginRegistry
  participant Runtime as IsolatedPluginRuntime
  participant Handler as PluginHandler

  Engine->>Composite: execute(input)
  Composite->>Registry: get(nodeType)
  Registry-->>Composite: RegisteredPlugin
  Composite->>Runtime: execute(plugin, input)
  Runtime->>Handler: handler(input, ctx)
  Handler-->>Runtime: NodeExecutionOutput
  Runtime-->>Composite: normalized output
  Composite-->>Engine: status + output/error
```

## Auth & Credentials

Credentials are stored encrypted in PostgreSQL (`plugin_credentials` table) using AES-256-GCM.

Environment variable: `CREDENTIAL_ENCRYPTION_KEY`

Plugins access credentials only via `ctx.credentials.get(ref)` — never direct database access.

### Google Workspace integration

Gmail and Google Sheets action nodes share a single OAuth credential stored under plugin id `integration.google` (not under each action plugin id).

| Built-in action | Credential lookup |
|-----------------|-------------------|
| `action.gmail.send` | `ctx.credentials.getForPlugin('integration.google', config.credentialRef ?? 'default')` |
| `action.google.sheets` | Same shared ref |

**Connect flow (Studio):**

1. User clicks **Connect Google** on a Gmail or Sheets node.
2. API redirects to Google consent with offline access (`access_type=offline`, `prompt=consent`).
3. Callback stores `{ accessToken, refreshToken, expiresAt, email, scopes }` encrypted in `plugin_credentials`.
4. Handlers refresh expired tokens via `@flowforge/google` and persist updates with `setForPlugin`.

**OAuth routes:**

| Route | Purpose |
|-------|---------|
| `GET /api/oauth/google/workspace/connect?credentialRef=...` | Start per-tenant Google Workspace OAuth (auth required) |
| `GET /api/oauth/google/workspace/callback` | Exchange code and store tokens |

Register redirect URI `{API_BASE}/api/oauth/google/workspace/callback` in Google Cloud Console alongside the login OAuth callback. Enable **Gmail API** and **Google Sheets API** for the project.

See [`packages/google`](../packages/google) for the headless API client (token refresh, Gmail send, Sheets read/append).

## Webhook Registration

Trigger plugins may register inbound endpoints via `ctx.webhooks.register()`.

Registrations persist in `plugin_webhooks` with unique `(path, token)` pairs for Layer 5 channel adapters.

## Plugin Catalog

Published plugins are stored in:
- `plugins` — global identity
- `plugin_versions` — versioned manifest JSONB
- `tenant_plugin_installs` — per-tenant enablement

## Built-in Reference Plugins

| ID | Category |
|----|----------|
| `trigger.webhook` | trigger |
| `action.transform` | action |
| `action.notify` | action |
| `action.validate` | action |
| `action.log` | action |
| `action.gmail.send` | action |
| `action.google.sheets` | action |
| `action.aggregate` | action |

Located in [`packages/plugins`](../packages/plugins).

## Developer CLI

```bash
flowforge plugin validate ./my-plugin
flowforge plugin test ./my-plugin
flowforge plugin run --fixture linear-workflow
flowforge plugin pack ./my-plugin
flowforge plugin publish ./my-plugin --database-url $DATABASE_URL
```

## Compatibility

See [SCHEMA_COMPATIBILITY.md](./SCHEMA_COMPATIBILITY.md). All manifests must declare `compatibleWorkflowSchema: ["1.0.0"]`.

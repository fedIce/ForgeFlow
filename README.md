<img width="800" height="410" alt="ezgif-7290f4990ca6472b" src="https://github.com/user-attachments/assets/b1e3a0a2-3640-4d47-b446-686923a82094" />


# FlowForge — Layer 1–4 Foundation

Core Engine, Plugin SDK, Visual Studio, and NL Workflow Compiler for the FlowForge workflow automation platform.

## Architecture

- **@flowforge/contracts** — JSON schemas, TypeScript types, validation
- **@flowforge/storage** — PostgreSQL + Redis adapters, flush pipeline
- **@flowforge/engine** — DAG scheduler, token resolver, execution engine
- **@flowforge/google** — Google Workspace OAuth token refresh, Gmail send, Sheets read/append
- **@flowforge/plugins** — Built-in reference plugins
- **@flowforge/canvas-core** — Canvas document model, serializer, auto-layout
- **@flowforge/ai** — NL-to-WorkflowScript compiler (stub backend, LLM-ready)
- **@flowforge/api** — REST API for studio and integrations
- **@flowforge/studio** — React Flow visual editor + plugin shelf
- **@flowforge/cli** — Local developer CLI

## Quick Start

```bash
# Install dependencies
npm install

# Start infrastructure
docker compose up -d

# Run migrations
npm run migrate

# Build all packages
npm run build

# Run tests
npm test
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `postgresql://flowforge:flowforge@localhost:5432/flowforge` | PostgreSQL connection |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection |
| `CREDENTIAL_ENCRYPTION_KEY` | (required for credential store) | AES-256-GCM key for plugin credentials |
| `GOOGLE_CLIENT_ID` | — | Google OAuth client id (login and/or Workspace integration) |
| `GOOGLE_CLIENT_SECRET` | — | Google OAuth client secret |
| `GOOGLE_WORKSPACE_CLIENT_ID` | — | Optional separate OAuth client for Workspace connect flow |
| `GOOGLE_WORKSPACE_CLIENT_SECRET` | — | Optional separate OAuth client secret for Workspace |
| `OAUTH_API_BASE` | `http://localhost:3001` | Public API base URL for OAuth redirect URIs |
| `OAUTH_REDIRECT_BASE` | `http://localhost:5173` | Studio base URL for post-OAuth redirect |
| `AI_COMPILER` | `stub` | NL compiler backend (`stub`; `openai` reserved for Phase 4b) |
| `OPENAI_API_KEY` | — | Reserved for Phase 4b LLM compiler |

## Package Overview

### Contracts

- Workflow Script Schema v1: `packages/contracts/schemas/workflow/v1.json`
- Ingress Envelope Schema v1: `packages/contracts/schemas/ingress/v1.json`
- Execution Contract v1: `packages/contracts/schemas/execution/v1.json`

### Storage

- PostgreSQL migrations: `migrations/001_initial_schema.sql`
- Redis key namespace: `packages/storage/src/redis-keys.ts`
- Telemetry flush worker: Redis buffer → PostgreSQL durable logs

### Engine

```typescript
import { ExecutionEngine } from '@flowforge/engine';
import { CompositeNodeExecutor } from '@flowforge/plugin-sdk';
import { createBuiltinRegistry } from '@flowforge/plugins';
import { InMemoryWorkflowStore, InMemoryRunHistoryStore, InMemoryRuntimeContextStore } from '@flowforge/storage';

const registry = createBuiltinRegistry();
const engine = new ExecutionEngine({
  workflowStore,
  historyStore,
  runtimeStore,
  nodeExecutor: new CompositeNodeExecutor({ registry }),
});

const result = await engine.execute(normalizedEventEnvelope);
```

### Plugin CLI

```bash
npx flowforge plugin validate ./packages/plugins/samples/action.http
npx flowforge plugin run --fixture linear-workflow
npx flowforge plugin pack ./packages/plugins/samples/action.http
```

### Studio (Layer 3 + Layer 4 chat)

```bash
npm run dev:api     # API on http://localhost:3001
npm run dev:studio  # Studio on http://localhost:5173
```

**Sign in:** With PostgreSQL running (`docker compose up -d` + `npm run migrate`), accounts persist in the database. The API also seeds a dev account on startup:

| Email | Password |
|-------|----------|
| `dev@flowforge.local` | `password` |

If PostgreSQL is unavailable, auth falls back to in-memory mode — registered accounts are **lost when the API restarts**. Create a new account via Sign up, or use the dev credentials above.

Open a workflow, toggle the chat panel (💬), and try: *"When someone books a table, notify me"*.

### Google Workspace (Gmail & Sheets actions)

In Studio, add **Gmail Send** or **Google Sheets** from the plugin shelf and click **Connect Google** on the node config panel.

**Google Cloud Console setup:**

1. Create or reuse an OAuth 2.0 client (Web application).
2. Enable **Gmail API** and **Google Sheets API** for the project.
3. Add authorized redirect URI: `http://localhost:3001/api/oauth/google/workspace/callback` (adjust host for production via `OAUTH_API_BASE`).
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (or `GOOGLE_WORKSPACE_*` for a dedicated client).

Tokens are stored per tenant under credential plugin id `integration.google`. Gmail send requires scope `https://www.googleapis.com/auth/gmail.send`; Sheets uses `https://www.googleapis.com/auth/spreadsheets`.

## Documentation

- [Canvas Architecture](docs/CANVAS_ARCHITECTURE.md)
- [Plugin Architecture](docs/PLUGIN_ARCHITECTURE.md)
- [Layer 2 Integration Guide](docs/LAYER2_INTEGRATION_GUIDE.md)
- [Layer 3 Integration Guide](docs/LAYER3_INTEGRATION_GUIDE.md)
- [Layer 4 Integration Guide](docs/LAYER4_INTEGRATION_GUIDE.md)
- [Layer 5 Integration Guide](docs/LAYER5_INTEGRATION_GUIDE.md)
- [Layer 6 Integration Guide](docs/LAYER6_INTEGRATION_GUIDE.md)
- [Data Dictionary](docs/DATA_DICTIONARY.md)
- [Schema Compatibility Policy](docs/SCHEMA_COMPATIBILITY.md)

## Phase 1 Definition of Done

- [x] Engine executes canonical workflow JSON with branching and retry
- [x] Multi-tenant workflow/run persistence model
- [x] Redis runtime context + PostgreSQL durable history
- [x] Contract, simulation, and load sanity tests
- [x] Layer 2 handoff documentation

## Phase 2 Definition of Done

- [x] Plugin manifest schema validated by CLI and SDK
- [x] CompositeNodeExecutor runs all fixture workflows with built-in plugins
- [x] Local CLI: validate, test, run, pack, publish
- [x] Credential and webhook abstractions with Postgres migration
- [x] Layer 3 handoff guide published

## Phase 3 Definition of Done

- [x] Canvas document model with serializer/deserializer
- [x] Client-side Dagre auto-layout and cycle detection
- [x] Layout persistence migration + storage extensions
- [x] REST API: shelf, draft, publish, run, auto-layout
- [x] React Flow studio with shelf, canvas, inspector
- [x] Layer 4 handoff guide published

## Phase 4 Definition of Done (Phase 4a)

- [x] `@flowforge/ai` stub compiler maps NL prompts to valid `WorkflowScript` v1 via `ai_hints`
- [x] `POST /api/ai/compile` (authenticated) validates output before returning
- [x] Studio `ChatPanel` mounts in editor; applies `fromWorkflowScript` + `autoLayout`
- [x] User reviews AI-generated graph on canvas before Save/Publish
- [x] Published workflows execute via existing Layer 1 engine
- [x] Layer 5 handoff guide published

## Phase 5 Definition of Done (Phase 5a)

- [x] `@flowforge/ingress` edge adapters normalize payloads to `NormalizedEventEnvelope`
- [x] Channel registry (`ingress_channels`, `widget_configs`) with in-memory + Postgres backends
- [x] Public ingress API: `POST /api/ingress/widget`, `GET /api/widgets/config`, provider stubs
- [x] Existing `/api/hooks/*` webhook routes delegate to ingress; tests green
- [x] Publish syncs webhook trigger paths into `ingress_channels`
- [x] `@flowforge/widget-booking` script-tag embed + Studio embed snippet
- [x] E2E test: widget POST → engine run → completed status
- [x] Layer 6 handoff guide published

## Phase 5 Definition of Done (Phase 5b)

- [x] Provider adapter framework with signature verification (Twilio, WhatsApp, SendGrid)
- [x] `provider_channel_bindings` migration + in-memory/Postgres registries
- [x] Real routes: Twilio SMS, Twilio inbound voice (TwiML + gather), WhatsApp, SendGrid email
- [x] Four trigger plugins on shelf: SMS, voice, WhatsApp, inbound email
- [x] Redis rate limiting on ingress routes (in-memory fallback)
- [x] Encrypted per-tenant credentials via `POST /api/credentials`
- [x] Studio provider panels with webhook URL display and simulate-inbound guidance
- [x] Provider E2E tests pass without live provider accounts

### Environment variables (Phase 5b)

| Variable | Purpose |
|----------|---------|
| `TWILIO_AUTH_TOKEN` | Dev fallback for Twilio signature verify |
| `WHATSAPP_VERIFY_TOKEN` | Meta webhook verify handshake |
| `WHATSAPP_APP_SECRET` | Dev fallback for WhatsApp signature verify |
| `SENDGRID_WEBHOOK_PUBLIC_KEY` | Dev fallback for inbound parse signature |
| `CREDENTIAL_ENCRYPTION_KEY` | Encrypts `plugin_credentials` at rest |
| `INGRESS_SKIP_VERIFY=true` | Local testing only — skip provider signatures |
| `INGRESS_RATE_LIMITER=memory` | Force in-memory rate limiter |
| `REDIS_URL` | Redis-backed ingress rate limiting |

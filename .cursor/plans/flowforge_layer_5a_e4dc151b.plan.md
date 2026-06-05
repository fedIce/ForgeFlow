---
name: FlowForge Layer 5a
overview: "Implement Layer 5 Phase 5a: a decoupled `@flowforge/ingress` edge-adapter package, channel/widget registry, public ingress API with rate limiting, refactor of existing webhook routes, and a script-tag booking widget that normalizes submissions into `NormalizedEventEnvelope` and runs the Layer 1 engine."
todos:
  - id: ingress-package
    content: "Create @flowforge/ingress: envelope builder, normalizers (webhook, widget-booking, provider stub), execute-via-engine helper, unit tests"
    status: completed
  - id: migration-005
    content: Add migrations/005_ingress_channels.sql (ingress_channels + widget_configs) and PostgresChannelRegistry
    status: completed
  - id: ingress-api-routes
    content: "Add packages/api/src/ingress/routes.ts: POST /api/ingress/widget, GET /api/widgets/config, stub /api/ingress/webhook/:provider; wire rate limit + CORS"
    status: completed
  - id: refactor-webhooks
    content: Refactor packages/api/src/webhooks to delegate to @flowforge/ingress; keep /api/hooks/* URLs and existing tests green
    status: completed
  - id: publish-sync
    content: On workflow publish, sync trigger.webhook paths into ingress_channels (+ optional WebhookRegistry)
    status: completed
  - id: widget-booking-embed
    content: Create @flowforge/widget-booking script-tag embed; config fetch + POST to ingress API
    status: completed
  - id: studio-widget-snippet
    content: "Studio: show widget embed token/snippet for published workflows (webhook trigger panel or workflow settings)"
    status: completed
  - id: layer5-tests-docs
    content: E2E ingress tests, update README Phase 5 DoD, LAYER5 checklist, add LAYER6 handoff guide
    status: completed
isProject: false
---

# Layer 5 Phase 5a — Inbound Channels & Booking Widget

## Scope (confirmed)

**In scope:** Core ingress infrastructure, channel registry, booking embed widget, refactor existing `/api/hooks`, rate limits, tests, provider **stubs** only.

**Out of scope (Phase 5b+):** Real Twilio SMS/voice, WhatsApp, Email adapters; chat widget; Layer 6 restaurant pack plugins.

## Architecture

```mermaid
flowchart TB
  subgraph edge [Layer5 Edge - Public]
    BookingWidget[BookingWidgetEmbed]
    HTTPHook[HTTPWebhookClient]
    ProviderStub[ProviderStubRoutes]
  end

  subgraph ingressPkg ["@flowforge/ingress"]
    Normalizer[ChannelNormalizers]
    Envelope[EnvelopeBuilder]
    Registry[ChannelRegistry]
    RateLimit[RateLimiter]
  end

  subgraph api [packages/api]
    IngressRouter["POST /api/ingress/:channel"]
    WidgetConfig["GET /api/widgets/config"]
    HooksCompat["/api/hooks/* compat"]
  end

  subgraph core [Layers 1-3]
    Engine[ExecutionEngine]
    WorkflowStore[WorkflowStore]
  end

  BookingWidget -->|"POST widget + token"| IngressRouter
  HTTPHook --> HooksCompat
  ProviderStub --> IngressRouter
  IngressRouter --> Normalizer
  Normalizer --> Envelope
  Registry --> Envelope
  RateLimit --> IngressRouter
  Envelope --> Engine
  Engine --> WorkflowStore
  HooksCompat --> Normalizer
```



**Decoupling rules (from PDF + [LAYER5_INTEGRATION_GUIDE.md](docs/LAYER5_INTEGRATION_GUIDE.md)):**

- Edge adapters only translate payloads → `[NormalizedEventEnvelope](packages/contracts/schemas/ingress/v1.json)`
- Never execute plugin handlers at the edge; always delegate to `[ExecutionEngine](packages/engine/src/execution-engine.ts)`
- Canvas/layout never stored in ingress layer

## Current foundation to leverage


| Asset                    | Location                                                                                                     | Use in 5a                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| Ingress contract         | `[packages/contracts/schemas/ingress/v1.json](packages/contracts/schemas/ingress/v1.json)`                   | `channel`: `webhook`                      |
| Webhook HTTP routes      | `[packages/api/src/webhooks/routes.ts](packages/api/src/webhooks/routes.ts)`                                 | Refactor to call `@flowforge/ingress`     |
| Trigger output shape     | `[buildWebhookTriggerOutput](packages/plugins/src/builtins.ts)`                                              | Reuse for widget + webhook payloads       |
| WebhookRegistry (unused) | `[packages/plugin-sdk/src/webhooks/WebhookRegistry.ts](packages/plugin-sdk/src/webhooks/WebhookRegistry.ts)` | Sync on publish; optional lookup fallback |
| Studio test capture      | `[packages/api/src/webhooks/test-capture-store.ts](packages/api/src/webhooks/test-capture-store.ts)`         | Keep as-is for editor listen mode         |


## New package: `@flowforge/ingress`

Create `[packages/ingress/](packages/ingress/)` (headless, no UI):

```
packages/ingress/src/
  index.ts
  types.ts                    # ResolvedTarget, IngressContext, ExecuteResult
  envelope/build-envelope.ts  # validate + build NormalizedEventEnvelope
  registry/
    ChannelRegistry.ts        # interface
    InMemoryChannelRegistry.ts
    PostgresChannelRegistry.ts
  normalizers/
    http-request.ts           # move logic from api/webhooks/inbound-payload.ts
    webhook.ts                # req → trigger payload
    widget-booking.ts         # booking form → trigger payload
    provider-stub.ts            # twilio/whatsapp/email → 501 or passthrough stub
  auth/
    widget-token.ts           # verify public widget token
  rate-limit/
    InMemoryRateLimiter.ts    # per-tenant/token sliding window (dev)
  execute-via-engine.ts       # shared: envelope → engine.execute()
```

**Dependencies:** `@flowforge/contracts`, `@flowforge/plugins`, `@flowforge/engine` (types only via callback injection to avoid circular deps — API passes `engine` into execute helper).

## Database: migration `005_ingress_channels.sql`

New tables (tenant-scoped, decoupled from canvas):

`**ingress_channels`** — unified routing registry

- `id`, `tenant_id`, `channel` (`webhook`  `widget`  `api`)
- `workflow_id`, `entrypoint_node_id`
- `path` (webhook path suffix) OR `public_token` (widget)
- `methods` JSONB, `allowed_origins` JSONB (widget CORS)
- `status`, `created_at`
- Unique: `(public_token)` where not null; index `(tenant_id, channel, path)`

`**widget_configs`** — branding + form schema for embed

- `channel_id` FK → `ingress_channels`
- `title`, `submit_label`, `fields` JSONB (dynamic form definition for booking MVP)
- `theme` JSONB (colors, logo URL)

On **publish**, API syncs published `trigger.webhook` nodes into `ingress_channels` rows (and optionally `plugin_webhooks` via existing `[PostgresWebhookRegistry](packages/plugin-sdk/src/webhooks/WebhookRegistry.ts)`).

## API routes (`[packages/api/src/app.ts](packages/api/src/app.ts)`)


| Route                                 | Auth                              | Behavior                                                                                     |
| ------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------- |
| `POST /api/ingress/widget`            | Widget `public_token` header/body | Normalize booking fields → `channel: "widget"` → engine                                      |
| `POST /api/ingress/webhook/:provider` | Stub                              | Return structured 501 + doc link; accept Twilio-shaped body in stub normalizer for future 5b |
| `GET /api/widgets/config`             | Public token query param          | Return branding + fields + allowed origins (CORS)                                            |
| `POST /api/ingress/webhook`           | Optional                          | Generic alias delegating to existing hook normalizer                                         |
| `/api/hooks/test/:workflowId/`*       | Public                            | **Keep** — thin wrapper over ingress webhook normalizer + test capture                       |
| `/api/hooks/:workflowId/`*            | Public                            | **Keep** — thin wrapper over ingress execute path                                            |


**Authenticated studio routes (new):**

- `POST /api/workflows/:id/widget` — create/regenerate widget install for a workflow entrypoint
- `GET /api/workflows/:id/widget` — embed snippet + token for owner

**Cross-cutting:**

- CORS middleware on `/api/ingress/`* and `/api/widgets/`* using `allowed_origins` from registry
- In-memory rate limiter: e.g. 60 req/min per token + IP (configurable via env)
- Tenant isolation: every resolve goes through `ingress_channels` keyed by token/path **and** validates workflow belongs to tenant

## Booking widget embed: `@flowforge/widget-booking`

Create `[packages/widget-booking/](packages/widget-booking/)` — minimal IIFE bundle (Vite library mode):

- **Loader:** single script tag `data-token`, `data-api-origin`
- **UI:** configurable fields from `GET /api/widgets/config?token=...`
- **Submit:** `POST /api/ingress/widget` with JSON body `{ token, fields: { customer_name, party_size, ... } }`
- **No workflow logic** in widget — pure event emitter per PDF decoupling pillar #4

Studio integration (minimal): show embed code snippet on published workflows with a webhook/booking trigger (can live in workflow settings panel or webhook config panel).

## Refactor existing webhooks

Move normalization + envelope construction from `[packages/api/src/webhooks/routes.ts](packages/api/src/webhooks/routes.ts)` into `@flowforge/ingress`. API webhooks module becomes ~30-line routers calling:

```typescript
ingressService.handleWebhook({ mode: 'test' | 'production', req, res, captureStore })
```

Preserves existing URLs and `[packages/api/src/webhooks/routes.test.ts](packages/api/src/webhooks/routes.test.ts)` behavior.

## Publish hook sync

In `[packages/api/src/app.ts](packages/api/src/app.ts)` `POST .../publish`:

1. After `canvasToPersistedPair`, scan `trigger.webhook` nodes
2. Upsert `ingress_channels` rows (path, workflow_id, entrypoint_node_id, tenant_id)
3. Optionally register in `PostgresWebhookRegistry` for Layer 2 parity

## Tests


| Test                                         | Location                                                  |
| -------------------------------------------- | --------------------------------------------------------- |
| Widget normalizer → valid envelope           | `packages/ingress/src/normalizers/widget-booking.test.ts` |
| Channel registry resolve                     | `packages/ingress/src/registry/*.test.ts`                 |
| E2E: widget POST → engine run → history step | `packages/api/src/ingress/ingress.test.ts`                |
| Existing webhook tests still pass            | `packages/api/src/webhooks/routes.test.ts`                |
| Widget embed smoke (jsdom submit mock)       | `packages/widget-booking/src/embed.test.ts`               |


## Docs & build

- Update [LAYER5_INTEGRATION_GUIDE.md](docs/LAYER5_INTEGRATION_GUIDE.md) checklist (mark 5a items done, note 5b deferred)
- Add [LAYER6_INTEGRATION_GUIDE.md](docs/LAYER6_INTEGRATION_GUIDE.md) handoff (restaurant pack consumes ingress + widget contracts)
- Update root `[package.json](package.json)` build order: `contracts` → `plugin-sdk` → `ingress` → `widget-booking` → `api`
- Update [README.md](README.md) Phase 5 DoD section

## Phase 5b preview (not in this delivery)

- Real Twilio voice/SMS signature verification in `normalizers/provider/twilio.ts`
- WhatsApp Business / SendGrid email adapters
- Redis-backed rate limiter
- `trigger.widget.booking` dedicated plugin (optional; Layer 6 native booking plugin)

## Risk notes

- **Duplicate node IDs** from AI patch mode is unrelated to Layer 5 but may block publish/sync — consider fixing in parallel (rename IDs on patch) so widget installs can be tested on AI-generated workflows.
- **Auth store** is now Postgres-backed; ingress routes must not depend on session cookies (public token only).


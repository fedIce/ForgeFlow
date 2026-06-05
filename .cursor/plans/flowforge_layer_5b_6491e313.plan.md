---
name: FlowForge Layer 5b
overview: Phase 5b extends the Layer 5a ingress foundation with real third-party provider adapters (Twilio SMS + inbound voice, WhatsApp, inbound email), signature-verified public webhooks, Redis-backed rate limiting, channel-specific trigger plugins on the shelf, and Studio credential wiring — aligned with the planning PDF's inbound-only voice MVP scope.
todos:
  - id: 5b-adapter-framework
    content: Add ProviderAdapter interface + registry in @flowforge/ingress; migration 006 provider_channel_bindings
    status: completed
  - id: 5b-twilio-sms
    content: "Implement Twilio SMS: signature verify, normalizer, binding resolve, POST /api/ingress/webhook/twilio, trigger.sms.twilio plugin"
    status: completed
  - id: 5b-redis-rate-limit
    content: Replace in-memory rate limiter with RedisRateLimiter on all ingress routes
    status: completed
  - id: 5b-twilio-voice
    content: "Implement Twilio inbound voice MVP: TwiML greeting/gather, async engine on callback, trigger.voice.twilio plugin"
    status: completed
  - id: 5b-whatsapp
    content: "Implement WhatsApp Cloud API: GET verify + POST normalizer + trigger.whatsapp plugin"
    status: completed
  - id: 5b-sendgrid-email
    content: Implement SendGrid inbound parse normalizer + trigger.email.inbound plugin
    status: completed
  - id: 5b-studio-provider-ux
    content: "Studio: provider credential UI, webhook URL display, simulate-inbound for SMS/voice triggers"
    status: completed
  - id: 5b-tests-docs
    content: Provider E2E tests, update LAYER5/DATA_DICTIONARY/README Phase 5b DoD
    status: completed
isProject: false
---

# Layer 5 Phase 5b — Provider Adapters & Inbound Communications

## Prerequisites (Phase 5a must be complete)

Phase 5b builds on the Phase 5a deliverables:

- `[@flowforge/ingress](packages/ingress/)` — envelope builder, `ChannelRegistry`, widget + webhook normalizers, `executeViaEngine`
- `[migrations/005_ingress_channels.sql](migrations/)` — `ingress_channels`, `widget_configs`
- Public routes: `POST /api/ingress/widget`, `POST /api/ingress/webhook/:provider` (stub), `GET /api/widgets/config`
- Refactored `[packages/api/src/webhooks/](packages/api/src/webhooks/)` delegating to ingress
- Publish sync: webhook paths → `ingress_channels`
- `[@flowforge/widget-booking](packages/widget-booking/)` embed

If 5a is not merged yet, implement 5b adapter interfaces against the 5a plan contracts only (no duplicate ingress scaffolding).

## Scope (from planning PDF + [LAYER5_INTEGRATION_GUIDE.md](docs/LAYER5_INTEGRATION_GUIDE.md))

**In scope:**


| Channel  | Provider (MVP)                      | Inbound behavior                                                                        |
| -------- | ----------------------------------- | --------------------------------------------------------------------------------------- |
| SMS      | Twilio                              | Inbound message webhook → workflow trigger                                              |
| Voice    | Twilio                              | **Inbound call handling only** (virtual receptionist entry); no outbound dial campaigns |
| WhatsApp | Meta Cloud API *or* Twilio WhatsApp | Inbound message webhook                                                                 |
| Email    | SendGrid Inbound Parse              | Inbound email → structured payload                                                      |


**Also in scope:**

- Cryptographic signature verification per provider
- Tenant-scoped credentials via existing `[plugin_credentials](migrations/002_plugin_catalog.sql)`
- Redis-backed rate limiting (replace 5a in-memory limiter)
- New **trigger plugins** on the shelf (users don't configure raw webhooks)
- Studio config panels + test/simulate hooks
- E2E tests with fixture payloads and mocked signatures

**Explicitly out of scope (Phase 5c / Layer 6):**

- Outbound voice/SMS/WhatsApp (PDF: "Phase 2 Pipeline")
- AI phone agent streaming / real-time STT-TTS loops (Layer 6 `ai_agent` nodes)
- Chat widget (separate from booking widget)
- Restaurant vertical pack templates
- Vonage as second voice provider (design for pluggable adapters; ship Twilio first)

## Architecture

```mermaid
flowchart TB
  subgraph providers [External Providers]
    TwilioSMS[Twilio SMS]
    TwilioVoice[Twilio Voice]
    WhatsApp[WhatsApp Cloud]
    SendGrid[SendGrid Inbound]
  end

  subgraph edge [Public Edge]
    Route["POST /api/ingress/webhook/:provider"]
  end

  subgraph ingress ["@flowforge/ingress"]
    Verify[SignatureVerifier]
    Adapter[ProviderAdapterRegistry]
    Normalize[ProviderNormalizers]
    Registry[ChannelRegistry]
    RateLimit[RedisRateLimiter]
    Envelope[EnvelopeBuilder]
  end

  subgraph triggers [New Trigger Plugins]
    TriggerSMS[trigger.sms.twilio]
    TriggerVoice[trigger.voice.twilio]
    TriggerWA[trigger.whatsapp]
    TriggerEmail[trigger.email.inbound]
  end

  subgraph core [Layer 1]
    Engine[ExecutionEngine]
  end

  TwilioSMS --> Route
  TwilioVoice --> Route
  WhatsApp --> Route
  SendGrid --> Route
  Route --> Verify
  Verify --> Adapter
  Adapter --> Normalize
  Registry --> Envelope
  RateLimit --> Route
  Normalize --> Envelope
  Envelope --> Engine
  triggers -.->|publish sync| Registry
```



**Decoupling:** Each provider adapter implements a single interface — `verify(req) → boolean`, `normalize(req, binding) → TriggerPayload`, `resolveTarget(req, registry) → { tenantId, workflowId, entrypointNodeId }`. No provider SDK calls inside the engine or canvas.

## 1. Provider adapter framework (`@flowforge/ingress`)

Extend `[packages/ingress/src/](packages/ingress/)` with:

```
providers/
  types.ts                 # ProviderAdapter interface
  registry.ts              # Map provider slug → adapter
  twilio/
    signature.ts           # X-Twilio-Signature HMAC validation
    sms-normalizer.ts      # Body, From, To, MessageSid → flat payload
    voice-normalizer.ts    # CallSid, From, To, CallStatus, SpeechResult stub
    voice-twiml.ts         # Minimal TwiML: greeting + Gather or redirect to workflow
  whatsapp/
    signature.ts           # Meta X-Hub-Signature-256
    normalizer.ts          # messages[].text.body, from, profile
  sendgrid/
    signature.ts           # Optional signed webhook verification
    normalizer.ts          # from, to, subject, text, html, attachments meta
```

**Uniform trigger payload shape** (all providers produce compatible output for downstream tokens):

```typescript
{
  from: string;           // phone / email / wa id
  to: string;             // tenant-owned number / inbox
  body: string;           // message text or transcript snippet
  subject?: string;       // email only
  channel: 'sms' | 'voice' | 'whatsapp' | 'email';
  provider: string;
  provider_event_id: string;
  raw: Record<string, unknown>;  // full provider payload in metadata
}
```

Reuse `[buildWebhookTriggerOutput](packages/plugins/src/builtins.ts)` pattern: flatten `body` fields + attach `_ingress: { channel, provider }` metadata.

**Idempotency:** Derive `idempotencyKey` from provider event ID (`MessageSid`, `CallSid`, `wamid`, SendGrid message id) to satisfy engine duplicate protection (`[runs.idempotency_key](docs/DATA_DICTIONARY.md)`).

## 2. Database: migration `006_provider_channels.sql`

`**provider_channel_bindings`** — maps provider-owned identifiers to ingress routes:


| Column               | Purpose                                                       |
| -------------------- | ------------------------------------------------------------- |
| `tenant_id`          | Tenant isolation                                              |
| `provider`           | `twilio`, `whatsapp`, `sendgrid`                              |
| `resource_id`        | Phone number, WhatsApp phone_number_id, inbound email address |
| `ingress_channel_id` | FK → `ingress_channels`                                       |
| `credential_ref`     | FK into `plugin_credentials` for auth token                   |
| `webhook_secret_ref` | Optional secondary secret for signature verify                |


Unique: `(provider, resource_id)`.

`**ingress_channels` extension (if needed):** add `provider` + `provider_resource_id` columns OR join exclusively through `provider_channel_bindings`.

On **publish**, scan for new trigger types (`trigger.sms.twilio`, etc.) and upsert bindings from node `config.phoneNumber` / `config.inboxAddress`.

## 3. New trigger plugins (`[packages/plugins/src/builtins.ts](packages/plugins/src/builtins.ts)`)

Add four built-in triggers (shelf + AI compiler `ai_hints`):


| Plugin ID               | Config (configSchema)                           | Webhook path suffix                 |
| ----------------------- | ----------------------------------------------- | ----------------------------------- |
| `trigger.sms.twilio`    | `phoneNumber`, `credentialRef`                  | `/ingress/twilio/sms/{phone}`       |
| `trigger.voice.twilio`  | `phoneNumber`, `credentialRef`, `greetingText`  | `/ingress/twilio/voice/{phone}`     |
| `trigger.whatsapp`      | `phoneNumberId`, `credentialRef`, `verifyToken` | `/ingress/whatsapp/{phoneNumberId}` |
| `trigger.email.inbound` | `inboundAddress`, `credentialRef`               | `/ingress/sendgrid/{address}`       |


Handlers are **pass-through** on engine execution (same as webhook trigger): ingress already normalized payload into envelope; handler echoes output for token hydration.

Update `[@flowforge/ai](packages/ai/)` stub compiler keyword map so prompts like *"when I get an SMS"* map to `trigger.sms.twilio`.

## 4. API routes

Extend `[packages/api/src/ingress/routes.ts](packages/api/src/ingress/routes.ts)` (created in 5a):


| Route                                    | Change in 5b                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| `POST /api/ingress/webhook/twilio`       | Real adapter; supports `application/x-www-form-urlencoded` (Twilio default) |
| `POST /api/ingress/webhook/twilio/voice` | Voice-specific; may return `text/xml` TwiML for synchronous call steps      |
| `POST /api/ingress/webhook/whatsapp`     | GET verify challenge + POST messages                                        |
| `POST /api/ingress/webhook/sendgrid`     | Multipart / raw inbound parse                                               |
| `GET /api/ingress/webhook/whatsapp`      | Meta webhook verification handshake                                         |


**Routing logic:**

1. Verify signature using tenant credential from binding
2. Resolve `provider_channel_bindings` by `To` / `phone_number_id` / recipient email
3. Load `ingress_channels` → workflow + entrypoint
4. Normalize → `NormalizedEventEnvelope` with `channel: "webhook"` and `metadata: { provider, providerChannel }`
5. `engine.execute()` (async for SMS/email; voice may need sync TwiML response path — see below)

**Authenticated studio routes:**

- `POST /api/workflows/:id/channels/:provider` — register phone number binding + generate webhook URL for Twilio console
- `GET /api/ingress/webhook-urls/:workflowId` — list public URLs per trigger node for copy/paste into provider dashboards

## 5. Twilio inbound voice MVP (PDF scope lock)

Per PDF page 3–4: **inbound-only virtual receptionist entry point**, not full AI agent.

**Phase 5b voice behavior (minimal reliable path):**

1. Inbound call hits `POST /api/ingress/webhook/twilio/voice`
2. Verify signature; resolve binding; **option A (sync):** return TwiML `<Say>` greeting + `<Gather>` for DTMF/speech
3. On `Gather` callback (second webhook), normalize speech/ digits → fire engine **asynchronously**
4. Engine branch can use existing `action.notify` for owner SMS/WhatsApp alert (escalation path from PDF)

**Deferred to Layer 6:** Live FAQ from menu DB, AI STT/TTS streaming, call transfer (`<Dial>`) — document as extension points in adapter `voice-twiml.ts`.

Env vars: `TWILIO_AUTH_TOKEN` (global dev fallback only); production uses per-tenant `plugin_credentials`.

## 6. Credentials & security

Leverage Layer 2 `[CredentialStore](packages/plugin-sdk/src/types.ts)` + encrypted `[plugin_credentials](migrations/002_plugin_catalog.sql)`:

- Studio: "Connect Twilio" form → store `{ accountSid, authToken }` encrypted
- Signature verify reads auth token by `credential_ref` on binding
- Never log raw tokens; reject requests when binding or credential missing (401/403, not 500)

**Rate limiting:** Implement `[RedisRateLimiter](packages/storage/src/redis.ts)` using existing `REDIS_URL` + key pattern `ff:ingress:rate:{tenantId}:{token}` with sliding window (e.g. 120 req/min default).

## 7. Studio UX


| Surface                          | Work                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| Trigger node panels              | Provider-specific config (phone number picker, greeting text, webhook URL display) |
| Credentials page / node settings | Link to store Twilio/WhatsApp/SendGrid credentials                                 |
| Test panel                       | "Simulate inbound SMS" with fixture payload (like webhook listen mode)             |
| Publish flow                     | Show provider webhook URLs to paste into Twilio/Meta/SendGrid consoles             |


Reuse patterns from `[WebhookConfigPanel.tsx](packages/studio/src/components/WebhookConfigPanel.tsx)` and `[InputDataPanel.tsx](packages/studio/src/components/InputDataPanel.tsx)` listen-for-test flow.

## 8. Tests


| Test                                          | Location                                                  |
| --------------------------------------------- | --------------------------------------------------------- |
| Twilio signature verification (valid/invalid) | `packages/ingress/src/providers/twilio/signature.test.ts` |
| SMS/voice/email/WhatsApp normalizers          | `packages/ingress/src/providers/**/*.test.ts`             |
| Binding resolve by phone number               | `packages/ingress/src/registry/provider-bindings.test.ts` |
| E2E: Twilio SMS fixture → engine run          | `packages/api/src/ingress/provider.test.ts`               |
| WhatsApp GET verify handshake                 | same                                                      |
| Redis rate limiter blocks burst               | `packages/ingress/src/rate-limit/redis.test.ts`           |
| New trigger plugins register on shelf         | `packages/plugins/src/builtins.test.ts`                   |


Use Twilio/SendGrid official webhook fixture examples; no live API calls in CI.

## 9. Documentation

- Update [LAYER5_INTEGRATION_GUIDE.md](docs/LAYER5_INTEGRATION_GUIDE.md) — mark provider items complete; document webhook URL setup per provider
- Update [DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md) — `provider_channel_bindings` table
- Update [README.md](README.md) — Phase 5b DoD + env vars (`TWILIO_`*, `WHATSAPP_`*, `SENDGRID_*`)
- Extend [LAYER6_INTEGRATION_GUIDE.md](docs/LAYER6_INTEGRATION_GUIDE.md) — restaurant pack uses `trigger.voice.twilio` + booking widget from 5a

## 10. Suggested implementation order

```mermaid
flowchart LR
  A[Adapter framework + migration 006] --> B[Twilio SMS]
  B --> C[Redis rate limiter]
  C --> D[Twilio voice inbound MVP]
  D --> E[WhatsApp adapter]
  E --> F[SendGrid email adapter]
  F --> G[Studio panels + docs]
```



Twilio SMS first — simplest form-encoded webhook, validates the full binding → verify → normalize → engine path before voice/XML complexity.

## Phase 5b Definition of Done

- `POST /api/ingress/webhook/twilio` accepts signed inbound SMS and runs a published workflow
- `POST /api/ingress/webhook/twilio/voice` handles inbound call with TwiML greeting + gather callback → engine
- WhatsApp webhook verify + inbound message → engine
- SendGrid inbound email → engine
- Four new trigger plugins on shelf with configSchema + ai_hints
- Provider credentials stored encrypted per tenant
- Redis rate limiting on all public ingress routes
- Studio shows webhook URLs and simulate-inbound for SMS trigger
- Integration tests pass without live provider accounts


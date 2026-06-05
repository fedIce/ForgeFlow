# Layer 5 Integration Guide

This document defines how **Inbound Channels & Widgets** (Layer 5) integrate with the FlowForge platform built in Layers 1–4.

## Prerequisites

Layer 5 depends on:

- Layer 1 `ExecutionEngine` and normalized ingress envelopes
- Layer 2 `WebhookRegistry` and plugin webhook path templates
- Layer 3 published workflows with active trigger entrypoints
- Layer 4 optional — widgets may emit events that AI-assisted workflows consume

## Responsibilities

Layer 5 is the **edge adapter layer**. It must:

1. Accept channel-specific payloads (embed widget, Twilio voice, WhatsApp, SMS, email)
2. Normalize them into the Layer 1 ingress contract (`NormalizedEventEnvelope`)
3. Route to the correct tenant/workflow/trigger without coupling to canvas UI

Layer 5 must **not**:

- Store canvas layout or editor state
- Execute plugin handlers directly (always delegate to `ExecutionEngine`)
- Embed business workflow logic in widget JavaScript

## Architecture (Phase 5a)

```mermaid
flowchart LR
  Widget[BookingWidgetEmbed] --> IngressAPI[PublicIngressAPI]
  HTTPHook[HTTPWebhookClient] --> HooksCompat["/api/hooks compat"]
  ProviderStub[ProviderStubRoutes] --> IngressAPI
  IngressAPI --> Normalize[ChannelNormalizers]
  Normalize --> Envelope[EnvelopeBuilder]
  Envelope --> Engine[ExecutionEngine_L1]
  Registry[ChannelRegistry] --> Envelope
```

## Package layout

| Package | Purpose |
|---------|---------|
| `@flowforge/ingress` | Normalizers, envelope builder, channel registry, rate limiter, webhook handler |
| `@flowforge/widget-booking` | Script-tag booking embed (IIFE) |
| `packages/api/src/ingress` | Public ingress HTTP routes |

## API Surface (Phase 5a)

| Endpoint | Auth | Behavior |
|----------|------|----------|
| `POST /api/ingress/widget` | Widget public token | Normalize booking fields → run published workflow |
| `GET /api/widgets/config?token=` | Public token | Widget branding + form fields |
| `POST /api/ingress/webhook/:provider` | Provider signature | Real adapters for Twilio, WhatsApp, SendGrid |
| `POST /api/workflows/:id/widget` | Studio session | Create/regenerate widget install |
| `GET /api/workflows/:id/widget` | Studio session | Embed snippet + token |
| `/api/hooks/test/:workflowId/*` | Public | Test capture (compat) |
| `/api/hooks/:workflowId/*` | Public | Production webhook → engine (compat) |

## Database

Migration `005_ingress_channels.sql`:

- `ingress_channels` — unified routing registry (webhook path or widget token)
- `widget_configs` — booking form schema + theme

On publish, webhook triggers sync into `ingress_channels`.

## Handoff Checklist (Phase 5a)

- [x] `@flowforge/ingress` package with normalizers and envelope builder
- [x] `@flowforge/widget-booking` script-tag embed SDK
- [x] Ingress normalizer produces valid `NormalizedEventEnvelope`
- [x] Channel registry (in-memory + Postgres)
- [x] Rate limiting and tenant isolation on public ingress routes
- [x] End-to-end test: widget POST → engine run
- [x] Existing `/api/hooks/*` tests remain green
- [x] Layer 6 handoff guide published

## Phase 5b — Provider adapters (complete)

| Endpoint | Auth | Behavior |
|----------|------|----------|
| `POST /api/ingress/webhook/twilio` | Twilio signature | Inbound SMS → engine |
| `POST /api/ingress/webhook/twilio/voice` | Twilio signature | Inbound call TwiML greeting |
| `POST /api/ingress/webhook/twilio/voice/gather` | Twilio signature | Speech/DTMF callback → engine |
| `GET/POST /api/ingress/webhook/whatsapp` | Meta verify + signature | Inbound WhatsApp messages |
| `POST /api/ingress/webhook/sendgrid` | Signed webhook (optional) | Inbound email parse |
| `GET /api/workflows/:id/ingress/webhook-urls` | Studio session | Copy/paste provider URLs |
| `POST /api/credentials` | Studio session | Store encrypted provider credentials |

Migration `006_provider_channels.sql`:

- `provider_channel_bindings` — maps provider resource (phone, inbox) → ingress channel

Trigger plugins: `trigger.sms.twilio`, `trigger.voice.twilio`, `trigger.whatsapp`, `trigger.email.inbound`

## Handoff Checklist (Phase 5b)

- [x] Provider adapter framework + signature verification
- [x] Twilio SMS + inbound voice MVP (TwiML greeting/gather)
- [x] WhatsApp verify handshake + inbound messages
- [x] SendGrid inbound email normalizer
- [x] Redis-backed rate limiter with in-memory fallback
- [x] Studio provider config panels + credential wiring
- [x] Provider E2E tests (fixtures, no live accounts)

## Phase 5c — Voice receptionist (complete)

Multi-turn inbound voice receptionist using TwiML `<Say>` + `<Gather>` loop:

| Component | Purpose |
|-----------|---------|
| `VoiceSessionStore` | Tracks turn count and workflow binding per `CallSid` |
| `conversationMode: receptionist` | On `trigger.voice.twilio` — loops until `endCall` or `maxTurns` |
| `action.voice.respond` | Returns `{ speakText, endCall }` for ingress TwiML |
| `twilio-voice` binding key | Voice and SMS can share the same phone number |

See [VOICE_RECEPTIONIST_GUIDE.md](VOICE_RECEPTIONIST_GUIDE.md) for workflow wiring, Twilio setup, and troubleshooting.

## Phase 5d (deferred)

- Outbound SMS/voice/WhatsApp campaigns
- Twilio Media Streams / real-time STT-TTS
- Telegram adapter

## References

- [PLUGIN_ARCHITECTURE.md](PLUGIN_ARCHITECTURE.md) — webhook registration
- [DATA_DICTIONARY.md](DATA_DICTIONARY.md) — runs, tenants, workflows
- [LAYER6_INTEGRATION_GUIDE.md](LAYER6_INTEGRATION_GUIDE.md) — vertical pack handoff
- [VOICE_RECEPTIONIST_GUIDE.md](VOICE_RECEPTIONIST_GUIDE.md) — multi-turn voice receptionist

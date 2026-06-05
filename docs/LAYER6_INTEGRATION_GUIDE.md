# Layer 6 Integration Guide

Layer 6 delivers **vertical workflow packs** (e.g. restaurant booking) that consume standard Layer 5 ingress contracts without re-implementing edge plumbing.

## Prerequisites

- Layer 5 Phase 5a complete: `@flowforge/ingress`, `@flowforge/widget-booking`, channel registry
- Published workflows with webhook or widget entrypoints
- Layer 1 engine execution and run history

## What Layer 6 consumes

| Layer 5 artifact | Layer 6 usage |
|------------------|---------------|
| `NormalizedEventEnvelope` | All pack triggers receive the same payload shape |
| `POST /api/ingress/widget` | Booking widget submissions |
| `/api/hooks/:workflowId/*` | Custom HTTP integrations |
| `ingress_channels` registry | Pack installer maps tenant workflows to public tokens/paths |
| `buildWebhookTriggerOutput` | Pack plugins expect standard trigger output fields |

## What Layer 6 adds

- Domain-specific canvas nodes (e.g. `action.restaurant.notify`, `action.booking.confirm`)
- Pack templates that pre-wire webhook + widget + notification flows
- Optional dedicated trigger plugins (`trigger.widget.booking`) — not required for 5a MVP

## Integration rules

1. **Do not** embed engine logic in widgets or provider callbacks — always POST to Layer 5 ingress.
2. **Do not** store canvas layout in ingress tables — only routing metadata.
3. Pack installers should call `POST /api/workflows/:id/widget` or sync webhook paths on publish.
4. Test with `@flowforge/widget-booking` embed snippet from Studio webhook panel.
5. Optional: append reservation rows to Google Sheets with `action.google.sheets` (`operation: append`) after validation — connect Google OAuth once per tenant in Studio.

## Suggested first pack: Restaurant booking

**Voice receptionist template:** `packages/contracts/fixtures/restaurant-voice-receptionist.json` — see [VOICE_RECEPTIONIST_GUIDE.md](VOICE_RECEPTIONIST_GUIDE.md).

```mermaid
flowchart LR
  Widget[BookingWidget] --> Ingress[L5 Ingress]
  Voice[Twilio Voice] --> Ingress
  Ingress --> Trigger[trigger.voice.twilio receptionist]
  Trigger --> Agent[ai_agent.tools]
  Agent --> Validate[action.validate.booking]
  Agent --> Confirm[action.booking.confirm]
  Agent --> Respond[action.voice.respond]
  Widget --> Validate
  Validate --> Notify[action.restaurant.notify]
  Notify --> Log[action.google.sheets append]
```

## Handoff checklist

- [x] Restaurant booking plugins: `action.validate.booking`, `action.booking.confirm`, `action.restaurant.notify`, `action.voice.respond`
- [x] Voice receptionist template workflow fixture
- [ ] Pack docs reference Layer 5 embed snippet and ingress envelope schema
- [ ] E2E: widget submit → pack workflow → run history
- [ ] E2E: voice receptionist multi-turn → booking confirm → run history

## References

- [LAYER5_INTEGRATION_GUIDE.md](LAYER5_INTEGRATION_GUIDE.md)
- [VOICE_RECEPTIONIST_GUIDE.md](VOICE_RECEPTIONIST_GUIDE.md)
- [PLUGIN_ARCHITECTURE.md](PLUGIN_ARCHITECTURE.md)

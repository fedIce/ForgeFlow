# Voice Receptionist Guide

This guide covers the **inbound restaurant voice receptionist** — a multi-turn Twilio Voice loop that runs an AI agent with booking tools and speaks replies back to callers.

## Overview

| Mode | Behavior |
|------|----------|
| `single_turn` (default) | One gather callback → run workflow once → static goodbye TwiML |
| `receptionist` | Loop `<Say>` + `<Gather>` until a voice reply sets `endCall: true` or `maxTurns` is reached |

Session memory uses Twilio **`CallSid`** as the agent `sessionId` so conversation context persists across turns.

## Production vs Studio listening

| Mode | Where it runs | Survives closing Studio? |
|------|---------------|--------------------------|
| **Production** — Twilio → `POST /api/ingress/webhook/twilio/voice` | API server + **published** workflow | **Yes** — always on while API is up |
| **Studio test** — "Listen for events" | Browser polls test capture | **Yes** — listen continues after closing the node panel (toolbar badge); stops on Stop or leaving the workflow |

After you **publish** and configure the Twilio webhook, inbound calls work without Studio open.

## Call flow

```mermaid
sequenceDiagram
  participant Caller
  participant Twilio
  participant Ingress
  participant Engine
  participant Agent
  participant Speak as action.voice.speak

  Caller->>Twilio: Dials your number
  Twilio->>Ingress: POST /twilio/voice
  Ingress->>Ingress: Create VoiceSession (CallSid)
  Ingress-->>Twilio: Greeting + Gather

  loop Each turn
    Caller->>Twilio: Speech
    Twilio->>Ingress: POST /twilio/voice/gather
    Ingress->>Engine: executeViaEngine
    Engine->>Agent: ai_agent.tools (sessionId=CallSid)
    Agent->>Speak: tool call message endCall
    Speak-->>Agent: speakText endCall
    Agent-->>Engine: text + toolCalls
    Engine-->>Ingress: nodeOutputs
    Ingress->>Ingress: resolveVoiceChannelReply
    alt endCall
      Ingress-->>Twilio: Say + Hangup
    else continue
      Ingress-->>Twilio: Say + Gather
    end
  end
```

## Workflow wiring

Reference template: `packages/contracts/fixtures/restaurant-voice-receptionist.json`

### Recommended: Voice Speak tool (tool-only)

```
trigger.voice.twilio (receptionist)
  → ai_agent.tools
      attachments: ai_model.gemini, ai_memory.window
      tools: action.call.log, action.validate.booking, action.booking.confirm,
             action.restaurant.notify, action.voice.speak
      sessionId: {{node_trigger_1.output.provider_event_id}}
      systemMessage: save caller facts to Call Log; do not re-ask; Voice Speak each turn
```

The agent saves caller facts with **`action.call.log`** using CRUD operations:

| Operation | Purpose |
|-----------|---------|
| `save` / `update` | Record or change a field (e.g. `party_size`, `customer_name`) |
| `list` | Read all collected notes before asking questions |
| `delete` | Remove a corrected or invalid field |
| `clear` | Reset the entire call log for the session |

Notes persist for the call session (Twilio Call SID). The agent loop **injects the call log summary into the system context on every turn** when Call Log is attached, so the model does not repeat questions. In Studio, open the Call Log node to view entries updating live during test-listen or flow runs.

The agent **must call** `action.voice.speak` each turn with `{ message, endCall? }`. Ingress resolves the reply from the tool output (manifest `channelDelivery: voice`).

### Legacy: Voice Respond execution chain

```
trigger → ai_agent.tools → action.voice.respond
  text: {{node_ai_1.output.text}}
  toolCalls: {{node_ai_1.output.toolCalls}}
```

Still supported for backward compatibility.

| Plugin | Role |
|--------|------|
| `action.call.log` | Agent **tool** — save/list structured caller notes per call session |
| `action.voice.speak` | Agent **tool** — LLM invokes per turn; returns `{ speakText, endCall, channel: 'voice' }` |
| `action.voice.respond` | Execution-chain formatter after agent completes |
| `action.validate.booking` / `action.booking.confirm` | Domain tools only — no Twilio logic |
| `action.restaurant.notify` | Notifies staff using booking/call-log details |

### Trigger config

On `trigger.voice.twilio`:

| Field | Purpose |
|-------|---------|
| `conversationMode` | `receptionist` enables the loop |
| `maxTurns` | Default 12; polite hangup when exceeded |
| `gatherTimeoutSec` | Twilio speech gather timeout (3–15s) |
| `systemGreeting` | Spoken on first ring (before any engine run) |
| `voiceRespondNodeId` | Optional explicit execution-chain respond node |

### Voice reply contract

Ingress reads `{ speakText, endCall? }` from (in order):

1. Explicit `voiceRespondNodeId` / execution-chain node output
2. Agent `toolCalls` for tools with `channelDelivery: voice` (e.g. `action.voice.speak`)
3. Agent `text` fallback (dev/resilience only)

## Twilio console setup

1. **Publish** the workflow with the trigger phone number matching Twilio **To** on inbound calls.
2. Set the Twilio voice webhook URL to:
   ```
   https://<your-api>/api/ingress/webhook/twilio/voice
   ```
3. Store Twilio credentials in Studio (`trigger.voice.twilio`, auth token for signature verification).
4. Configure **Gemini** (`GEMINI_API_KEY` or Studio credential for `ai_model.gemini`).
5. Voice bindings use provider key **`twilio-voice`** (separate from SMS `twilio`).

## Studio testing

1. Set conversation mode to **Receptionist** on the voice trigger node.
2. Attach **Voice Speak** to the Tools Agent.
3. **Publish** with the configured phone number for production calls.
4. Use **Listen for events** — continues after closing the node panel (see toolbar).
5. Use **Simulate inbound** in Parameters:
   - First request creates a Call SID automatically.
   - Reuse the same Call SID for additional turns (multi-turn session).

Authenticated simulate route: `POST /api/workflows/:id/nodes/:nodeId/simulate-provider` (bypasses Twilio signature).

## Conversation completion (booking receptionist)

When **Validate Booking** and **Voice Speak** are attached, the agent loop injects completion rules automatically:

1. Collect **party_size**, **datetime**, and **customer_name** (phone optional).
2. Call **validate booking** when all required fields are believed collected.
3. **Do not** ask *"Is there anything else I can help you with?"* until `valid:true`.
4. Call **confirm booking**, then **Voice Speak** with `endCall:true` to hang up.
5. After booking is confirmed, the runtime **forces `endCall:true`** on Voice Speak even if the model omits it.

If the caller says goodbye before booking is complete, Voice Speak a polite goodbye with `endCall:true`.

## Latency tips

Twilio HTTP callbacks timeout around **15 seconds**. The caller hears silence from when they stop speaking until Twilio plays your `<Say>` reply — that gap is the main “pause” users notice.

### Where time goes (typical receptionist turn)

| Phase | Typical range | Who controls it |
|-------|---------------|-----------------|
| Twilio speech recognition + gather silence | 1–5s | `gatherTimeoutSec` on voice trigger (default **5**, min 3) |
| Ingress (verify, load workflow, run engine) | 50–300ms | Server / publish state |
| Agent loop (Gemini + tools) | **1–8s** | `maxIterations`, tool count, model, prompt size |
| Twilio TTS playback of reply | 1–4s | Length of spoken reply |

**Hard limit:** server work on each gather webhook must finish in **~15s** or Twilio times out.

### Config changes you can make now (no code)

1. **Voice trigger → Gather timeout:** set to **3** seconds if callers speak in short phrases (snappier turn-end; may cut off slow speakers).
2. **Agent → Max iterations:** **4–6** for voice (not 30). Each iteration is often one Gemini API call (~0.5–3s).
3. **Gemini model:** use **`gemini-2.5-flash`** on the chat model attachment (already the default).
4. **Fewer tools:** for voice, prefer **Call Log + Voice Speak + validate/confirm** only. Drop notify/email from the agent if possible.
5. **Shorter system message** and replies — long prompts and long `<Say>` text add model + playback time.
6. **Session ID:** bind to `{{node_trigger_1.output.provider_event_id}}` so memory/call log work without extra tool `list` calls.
7. **Prompt discipline:** “Append each fact once, then Voice Speak once” (avoid list+append loops).

### Monitoring latency

After each live gather, the API logs:

```
[ingress] voice gather timing { callSid, turn, engineMs, status, agentIterations }
```

- **`engineMs`** — total server time for that turn (agent + workflow). Target **&lt; 8s** for comfortable calls.
- **`agentIterations`** — Gemini round-trips. Target **1–2** per turn for voice.

Watch these in the terminal running `npm run dev:api` during test calls.

### What ForgeFlow does to reduce pause

- **Voice Speak ends the agent turn** — no extra Gemini call after speak tool succeeds.
- **Duplicate call-log notes rejected** — avoids 30-iteration spirals.
- **Call-log spiral guard** — exits with a spoken fallback instead of burning all iterations.
- **Gemini tool results** — tool outputs are sent back to the model so it does not re-call the same tools (fewer round-trips).
- **Empty speech** — reprompt without running the agent.

### What is not configurable yet

- **No “One moment…” filler** while the agent thinks — receptionist mode waits for the full agent run before any `<Say>`. Fillers need a two-step Twilio pattern (future work).
- **No parallel tool execution** — tools in one iteration run sequentially (usually fast for in-memory call log).
- **Gemini HTTP timeout** — fixed at **12s** per model call in code.

### If pause is still too long

| Symptom | Likely cause | Action |
|---------|--------------|--------|
| `engineMs` &gt; 10s | Too many iterations or slow Gemini | Lower `maxIterations`; simplify tools/prompt |
| `agentIterations` ≥ 4 | Model looping on tools | Tighten system message; ensure Voice Speak attached |
| Pause before agent even runs | High `gatherTimeoutSec` | Lower to 3 on trigger |
| Long pause only on first turn | Large cold start + full tool schema | Normal; subsequent turns similar unless iterations high |
| Timeout / dropped call | Total &gt; 15s | Reduce iterations; use flash model; shorten reply |

- Use `gemini-2.5-flash` on the agent model attachment.
- Keep `maxIterations: 4` or lower on `ai_agent.tools`.
- Limit tools per turn to booking validate + confirm + voice speak.
- Empty speech returns a reprompt without running the engine.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `No binding for twilio-voice:+1...` | Publish workflow; phone on trigger must match Twilio `To` |
| `Signature verification failed` | Set auth token credential; or use Studio simulate (auth) for local dev |
| Static goodbye only | Trigger still in `single_turn` — set `conversationMode: receptionist` |
| Agent forgets prior turns | Bind `sessionId` to `{{trigger.provider_event_id}}` (CallSid) |
| No spoken reply / reprompt loop | Agent must call Voice Speak tool; configure Gemini; publish workflow |
| Works in Studio but not on live call | Publish after saves; set `GEMINI_API_KEY` on server |
| SMS overwrites voice binding | Fixed: voice uses `twilio-voice`, SMS uses `twilio` |

## Environment (local dev with tunnel)

```powershell
# .env
STUDIO_ORIGIN=https://your-tunnel.example
API_ORIGIN=https://your-tunnel.example
VITE_PUBLIC_API_ORIGIN=https://your-tunnel.example
GEMINI_API_KEY=your_key_here
INGRESS_SKIP_VERIFY=true   # optional for unsigned local webhooks only
```

Restart API after env changes; restart Studio after changing `VITE_*` vars.

## References

- [LAYER5_INTEGRATION_GUIDE.md](LAYER5_INTEGRATION_GUIDE.md) — ingress and provider adapters
- [LAYER6_INTEGRATION_GUIDE.md](LAYER6_INTEGRATION_GUIDE.md) — restaurant booking pack checklist
- [LAYER7_AGENTS_GUIDE.md](LAYER7_AGENTS_GUIDE.md) — agent tools and memory
- [PLUGIN_ARCHITECTURE.md](PLUGIN_ARCHITECTURE.md) — plugin decoupling principles

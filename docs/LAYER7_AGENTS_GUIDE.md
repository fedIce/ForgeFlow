# Layer 7 — Agents and Tools

FlowForge agents follow an **n8n-style attachment model**: the Tools Agent orchestrates Chat Model, Memory, and Tool nodes connected via **dashed attachment edges**, separate from normal execution flow.

## Architecture

| Edge kind | Visual | Runtime |
|-----------|--------|---------|
| `execution` | Solid | Scheduled by the DAG engine |
| `attachment` | Dashed | Loaded by the agent at run time |

### Built-in agent plugins

| Plugin ID | Role |
|-----------|------|
| `ai_agent.tools` | Orchestrator (Tools Agent) |
| `ai_model.gemini` | Chat Model attachment |
| `ai_memory.window` | Window memory attachment |
| `action.gmail.send` | Tool-capable action |
| `action.google.sheets` | Tool-capable action |

## Canvas wiring

1. Add a **trigger** and a **Tools Agent** node; connect trigger → agent with a solid edge.
2. Add **Google Gemini Chat Model** below the agent; connect model **top handle** → agent **Chat Model** port (dashed).
3. Optionally add **Window Memory** → agent **Memory** port.
4. Add **Gmail** / **Google Sheets** nodes; connect each tool **top handle** → agent **Tool** port.
5. Connect agent **onSuccess** → downstream actions with solid edges.

Publish fails if an agent has no Chat Model attached.

## Agent configuration

| Field | Description |
|-------|-------------|
| Prompt source | `define` or `fromInput` |
| Prompt | User message (when define) |
| System message | Agent persona / instructions |
| Session ID | Memory key (expression supported) |
| Max iterations | Tool-calling loop limit (default 10) |
| Autofill tool config | When enabled, agent may fill eligible tool config fields |

## Tool autofill

Per attached tool node:

- **Allow agent to configure this tool** — master switch (default on)
- Per-field policy: `auto` | `locked` | `required-user`
- `credentialRef` is never exposed to the LLM

Autofill applies only when both agent and tool toggles are enabled.

## Credentials

Gemini uses **API key** credentials (similar to how Gmail/Sheets use Google OAuth):

1. Open **Dashboard → Credentials** and click **+ Google Gemini API**, or use the credential picker on a Gemini Chat Model node.
2. Enter an account name, host (`https://generativelanguage.googleapis.com` by default), and your API key from [Google AI Studio](https://aistudio.google.com/apikey).
3. Click **Test connection** to verify the key before saving.
4. On the **Google Gemini Chat Model** node, select the credential under **Connection**.

Credentials are stored per tenant under plugin ID `ai_model.gemini`. The API key is never exposed to the agent LLM or tool autofill.

## Environment

| Variable | Purpose |
|----------|---------|
| `GEMINI_API_KEY` | Fallback Gemini API key |
| `FLOWFORGE_AGENT_STUB=1` | Use stub model when no API key (tests/dev) |

Store Gemini keys in Credentials for plugin `ai_model.gemini`.

## Example workflow

See [`packages/contracts/fixtures/agent-maintenance-workflow.json`](../packages/contracts/fixtures/agent-maintenance-workflow.json):

```
Webhook → Tools Agent (+ Gemini + Window Memory + Sheets + Gmail) → Notify
```

System message: maintenance company assistant that picks tools to fulfill requests.

## Package map

| Package | Responsibility |
|---------|----------------|
| `@flowforge/agent-runtime` | Tool-calling loop, schema builder, memory, Gemini adapter |
| `@flowforge/canvas-core` | Attachment edges, `validateAgentGraph()` |
| `@flowforge/plugins` | Agent, model, memory handlers |
| `@flowforge/engine` | Execution edges only in scheduler; passes `workflowScript` to nodes |

## References

- [PLUGIN_ARCHITECTURE.md](PLUGIN_ARCHITECTURE.md)
- [CANVAS_ARCHITECTURE.md](CANVAS_ARCHITECTURE.md)
- [LAYER6_INTEGRATION_GUIDE.md](LAYER6_INTEGRATION_GUIDE.md)

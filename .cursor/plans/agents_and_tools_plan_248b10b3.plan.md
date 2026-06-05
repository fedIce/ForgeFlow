---
name: Agents and Tools Plan
overview: "Design and implement n8n-style AI Agents for ForgeFlow: canvas attachment ports (Chat Model, Memory, Tool), a Tools Agent runtime loop, window memory, and opt-out tool config autofill—building on the existing plugin/canvas/engine stack without breaking current DAG workflows."
todos:
  - id: schema-attachments
    content: Extend CanvasEdge/WorkflowScript with edgeKind + attachmentType; add agentCapabilities to plugin manifest schema
    status: completed
  - id: validate-agent-graph
    content: Implement validateAgentGraph() for publish-time rules (required chatModel, port compatibility, no orphan attachment cycles)
    status: completed
  - id: studio-agent-node
    content: Build AgentFlowNode with bottom chatModel/memory/tool ports + dashed attachmentEdge styling
    status: completed
  - id: agent-runtime
    content: Create @flowforge/agent-runtime with tool-calling loop, tool schema builder, memory adapter, model interface
    status: completed
  - id: builtin-agent-plugins
    content: Add ai_agent.tools, ai_model.*, ai_memory.window plugins; mark Gmail/Sheets toolCapable
    status: completed
  - id: engine-attachment-scheduling
    content: Exclude attachment-only nodes from DAG scheduler; pass attachment graph to agent executor
    status: completed
  - id: agent-config-panel
    content: Agent parameters UI (prompt, system, sessionId, maxIterations, autofillToolConfig toggle) + attachment status footer
    status: completed
  - id: tool-autofill-ui
    content: Tool node autofill controls — per-tool allowAgentAutofill toggle + per-field lock/pin on configSchema fields
    status: completed
  - id: tool-autofill-runtime
    content: Agent runtime merges LLM-provided values into fillable config fields; respect locks and credentialRef denylist
    status: completed
  - id: docs-example-workflow
    content: Write agents integration guide and maintenance-company template workflow
    status: completed
isProject: false
---

# Agents and Tools Architecture Plan

## Reference: How n8n Agents Work

n8n’s **AI Agent** node is an orchestrator, not a normal action step. It does **not** linearly “pass data” through attached nodes. Instead:


| Connection type         | Visual                                     | Runtime behavior                                               |
| ----------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| **Execution** (solid)   | Trigger → Agent → downstream nodes         | Normal workflow scheduling                                     |
| **Attachment** (dashed) | Model / Memory / Tool → Agent bottom ports | Loaded by agent at run time; **not** scheduled by the main DAG |


```mermaid
flowchart TB
  subgraph execution [Execution edges - solid]
    Trigger[trigger.webhook] --> Agent[ai_agent.tools]
    Agent --> Downstream[action.notify]
  end

  subgraph attachments [Attachment edges - dashed]
    Model[ai_model.gemini] -.->|chatModel| Agent
    Memory[ai_memory.window] -.->|memory| Agent
    Sheets[action.google.sheets] -.->|tool| Agent
    Gmail[action.gmail.send] -.->|tool| Agent
  end
```



### n8n Tools Agent loop (MVP target)

1. **Input**: user prompt (from upstream binding or “define” field) + optional session key
2. **Load attachments**: resolve connected Chat Model, Memory, Tool nodes from graph
3. **Build tool registry**: convert each tool node’s manifest + config into an LLM function schema
4. **Memory read**: fetch last N messages for `sessionId`
5. **Iterate** (ReAct / tool-calling):
  - Call Chat Model with system prompt + history + tool definitions
  - If model returns tool calls → execute each tool node internally → append tool results → repeat
  - If model returns final text → stop
6. **Memory write**: append user + assistant (+ tool) messages
7. **Output**: `{ text, toolCalls, sessionId }` to downstream nodes via `onSuccess`

Key n8n behaviors to mirror:

- **Chat Model is required** (agent cannot run without it)
- **Memory is optional** (window buffer keyed by session)
- **Tools are optional and many-to-one** (multiple tool nodes on one Tool port)
- **Nested agent-as-tool** is deferred (shown in your screenshot but out of MVP scope)
- Attached nodes are **invoked by the agent executor**, not by `[ExecutionEngine](packages/engine/src/execution-engine.ts)`

---

## ForgeFlow Today vs Target


| Area                | Today                                                                                                  | Target                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Category `ai_agent` | Schema + empty shelf section                                                                           | `ai_agent.tools` orchestrator plugin                                          |
| Canvas handles      | `default`, `onSuccess`, `onError` only (`[FlowNode.tsx](packages/studio/src/components/FlowNode.tsx)`) | + bottom attachment ports: `chatModel`, `memory`, `tool`                      |
| Edge model          | Execution-only (`[CanvasEdge](packages/canvas-core/src/types.ts)`)                                     | `edgeKind: execution                                                          |
| Engine              | Single-pass DAG (`[execution-engine.ts](packages/engine/src/execution-engine.ts)`)                     | Agent node runs internal multi-step loop; attachments excluded from scheduler |
| Plugins             | 12 built-ins, all trigger/action (`[builtins.ts](packages/plugins/src/builtins.ts)`)                   | Add model, memory, agent plugins; existing actions become tool-capable        |
| Context             | `[PluginContext](packages/plugin-sdk/src/plugin-sdk/src/types.ts)` has credentials/logs only           | Agent runtime gets `invokeTool()`, `callModel()`, `memory.`* APIs             |


Layer 4 NL compiler stays workflow-authoring AI; this plan is **runtime agents on canvas** (distinct from `[packages/ai](packages/ai)`).

---

## Architecture

```mermaid
sequenceDiagram
  participant Engine as ExecutionEngine
  participant Agent as ai_agent.tools handler
  participant Runtime as AgentRuntime
  participant Model as ai_model plugin
  participant Mem as ai_memory.window
  participant Tool as action.google.sheets

  Engine->>Agent: execute once (hydrated prompt)
  Agent->>Runtime: resolve attachments from WorkflowScript
  Runtime->>Mem: load(sessionId)
  loop maxIterations
    Runtime->>Model: chat(messages, tools)
    Model-->>Runtime: toolCalls or finalText
    alt toolCalls
      Runtime->>Tool: invokeTool(nodeId, args)
      Tool-->>Runtime: toolResult
    else finalText
      Runtime-->>Agent: done
    end
  end
  Runtime->>Mem: append(sessionId, messages)
  Agent-->>Engine: NodeExecutionOutput
```



### Package layout (new)


| Package                             | Responsibility                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `@flowforge/agent-runtime`          | Tool-calling loop, tool schema builder, memory adapter, model client abstraction |
| `@flowforge/plugins` (extend)       | Built-in agent, model, memory handlers                                           |
| `@flowforge/canvas-core` (extend)   | Attachment edge types, validation, serialization                                 |
| `@flowforge/studio` (extend)        | Agent node UI, attachment ports, dashed edges, agent config panel                |
| `@flowforge/engine` (minimal touch) | Skip scheduling attachment-only nodes; agent resolves them                       |


---

## Data Model Changes

### 1. Canvas + workflow schema

Extend `[packages/canvas-core/src/types.ts](packages/canvas-core/src/types.ts)` and `[packages/contracts/schemas/workflow/v1.json](packages/contracts/schemas/workflow/v1.json)`:

```typescript
type EdgeKind = 'execution' | 'attachment';
type AttachmentType = 'chatModel' | 'memory' | 'tool';

interface CanvasEdge {
  id: string;
  edgeKind: EdgeKind;           // default 'execution' for backward compat
  attachmentType?: AttachmentType;
  sourceNode: string;
  sourceHandle?: string;
  targetNode: string;
  targetHandle?: string;       // agent ports: chatModel | memory | tool
}
```

**Connection rules** (new validator in `canvas-core`):

- Attachment edges: source → agent target port only
- `chatModel`: exactly 1 required at publish time for agent nodes
- `memory`: 0–1
- `tool`: 0–N
- Attachment edges must not participate in cycle detection the same way (they point *into* agent, not downstream in DAG)
- Tool/model/memory nodes connected only via attachment cannot be reached by execution edges alone (warn in Studio)

### 2. Plugin manifest extension

Extend `[plugin-manifest.schema.json](packages/plugin-sdk/schemas/plugin-manifest.schema.json)`:

```typescript
interface AgentCapabilities {
  role: 'orchestrator' | 'chatModel' | 'memory' | 'tool';
  attachmentPort?: 'chatModel' | 'memory' | 'tool';  // for sources
  acceptsAttachments?: Array<'chatModel' | 'memory' | 'tool'>; // for agent
  toolCapable?: boolean;  // true for action.* nodes usable as tools
}
```

Existing integrations (`[action.gmail.send](packages/plugins/src/builtins.ts)`, `[action.google.sheets](packages/plugins/src/builtins.ts)`) get `toolCapable: true` without category change.

### 3. Agent node config (MVP)

`ai_agent.tools` config schema:

- `promptSource`: `define` | `fromInput` (maps to n8n “Define” / upstream)
- `prompt`: string (expression-capable)
- `systemMessage`: string
- `sessionId`: string (expression, e.g. `{{node_trigger_1.output.from}}`)
- `maxIterations`: number (default 10)
- `requireStructuredOutput`: boolean (defer parser nodes; keep flag for later)
- `autofillToolConfig`: boolean (default **true**) — when enabled, agent may populate eligible tool config fields at runtime via LLM tool calls; user can disable globally on the agent

### 4. Tool node config autofill (per attached tool)

When an action node is attached as a **tool**, its `configSchema` fields split into three fill policies:


| Policy           | Behavior                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `auto` (default) | Included in LLM tool schema when autofill is enabled; agent may set/override at invoke time |
| `locked`         | User-pinned value; never exposed to LLM; always taken from node `config`                    |
| `required-user`  | Must be set by user before publish; excluded from LLM schema; publish fails if empty        |


Stored on each tool node:

```typescript
interface ToolNodeAgentConfig {
  allowAgentAutofill?: boolean;  // default true; per-tool master switch
  fieldPolicies?: Record<string, 'auto' | 'locked' | 'required-user'>;
}
```

**Global AND per-tool gates** — autofill applies only when **both** are true:

- Agent `autofillToolConfig !== false`
- Tool `allowAgentAutofill !== false`

**Never autofillable** (hard denylist, regardless of toggles):

- `credentialRef` and all credential/auth fields
- Fields marked `agentFillPolicy: 'locked'` or `required-user`
- Manifest fields tagged `x-forgeflow-agentFill: false` in `configSchema` (for plugin authors)

**Studio UX** (tool node inspector when attached to an agent):

- Toggle: **Allow agent to configure this tool** (default on)
- Per config field: lock icon to pin value (sets `locked`); required badge for `required-user`
- Visual hint on autofill-eligible fields: “Agent may set at runtime”
- When agent-level autofill is off, per-tool toggle is disabled with explanation

**Runtime merge order** on tool invoke:

1. Start with node `config` (user-set baseline)
2. If autofill enabled, overlay LLM-provided values for `auto` fields only
3. Validate merged config against `configSchema` before `CompositeNodeExecutor`
4. On validation failure, return error to model for retry (same as bad tool args)

---

## Canvas UX (n8n-style ports)

### Agent node (`[FlowNode.tsx](packages/studio/src/components/FlowNode.tsx)` → new `AgentFlowNode.tsx`)

- Keep left **In** and right **onSuccess/onError** execution handles
- Add **bottom row** of target handles:
  - `chatModel` (required badge)
  - `memory` (optional)
  - `tool` (multi; show stacked tool icons like n8n screenshot)
- Render attached model/memory/tool nodes as **child nodes** below agent (`parentId` + `extent: 'parent'` in React Flow) connected with **dashed attachment edges**

### Edge styling

- New edge type `attachmentEdge` in `[DeletableEdge.tsx](packages/studio/src/components/DeletableEdge.tsx)`: dashed stroke, distinct color, no execution-order inclusion
- `[nodeGraph.getFlowExecutionOrder](packages/studio/src/lib/nodeGraph.ts)` ignores attachment edges

### Agent config panel (matches your screenshot)

New `[AgentConfigPanel.tsx](packages/studio/src/components/AgentConfigPanel.tsx)` in `[NodeParametersPanel.tsx](packages/studio/src/components/NodeParametersPanel.tsx)`:

- Tabs: **Parameters** | **Settings**
- Prompt + system message editors (reuse `[ExpressionInput](packages/studio/src/components/ExpressionInput.tsx)`)
- Footer slots showing connected **Chat Model**, **Memory**, **Tools** with status (missing model = publish blocker)
- “Execute step” uses existing node test API, scoped to agent loop

### Shelf

Add section entries:

- `ai_agent.tools` — Tools Agent
- `ai_model.gemini` (or OpenAI) — Chat Model
- `ai_memory.window` — Simple Memory

---

## Runtime: Tool Interaction

### Tool schema from existing action plugins

For each tool-attached node, build OpenAI-style function schema from manifest **and** fill-eligible config fields:

| Source | Tool schema mapping | When included |
|--------|---------------------|---------------|
| `name` | tool display name | always |
| `inputs.properties` | function parameters | always |
| `inputs.required` | required params | always |
| `config` fields with policy `auto` | function parameters (config namespace) | autofill enabled (agent + tool toggles) |
| `config` fields with policy `locked` | pre-bound only; not in schema | always excluded from LLM |
| `config` fields with policy `required-user` | pre-bound only; publish-validated | always excluded from LLM |
| LLM-provided args | merged at invoke time | inputs + eligible config fields |

Parameter naming convention for autofill config: prefix optional `config.` in schema (e.g. `config.spreadsheetId`) to distinguish from `inputs`, or use JSON Schema `allOf` with clear grouping in tool description.

Example: `action.google.sheets` (append) with autofill **on** — agent may set `spreadsheetId`, `sheetName`, and row `values` at runtime. With autofill **off** or `spreadsheetId` **locked**, only pre-configured spreadsheet is used and LLM schema shrinks to dynamic inputs only (e.g. column values).

Example: `action.gmail.send` — user locks `credentialRef` and `to`; agent autofills `subject` and `body` from conversation context when autofill enabled.

### Internal tool invocation

Agent handler receives resolved attachment list + full workflow script. On tool call:

1. Parse LLM JSON args (inputs + optional config autofill payload)
2. Resolve fill policies for the tool node; merge LLM args into `config` for `auto` fields when autofill enabled
3. Build `NodeExecutionInput` for the tool node (merged config + inputContext from remaining args)
4. Validate merged config against `configSchema`
5. Call existing `[CompositeNodeExecutor](packages/plugin-sdk/src/runtime/CompositeNodeExecutor.ts)` — **reuse all OAuth/credential logic**
6. Return truncated tool result to model (respect `maxOutputBytes`)

Autofill trace included in agent output for debugging: `{ toolNodeId, autofilledFields: string[], lockedFields: string[] }`.

This is the core interaction model: **tools are normal plugins; the agent is a meta-executor**.

### Memory (`ai_memory.window`)

- In-run buffer stored in Redis via extended `[RuntimeContextStore](packages/storage/src/redis.ts)` keyed by `{tenantId, workflowId, sessionId}`
- Config: `windowSize` (default 10 message pairs)
- Memory plugin exposes read/append interface to agent runtime (not scheduled by engine)
- MVP: workflow-scoped session only (no cross-workflow persistence)

### Chat Model (`ai_model.gemini` or `ai_model.openai`)

- Credential via existing Credentials dashboard (API key or OAuth where applicable)
- Implements `chat({ messages, tools, temperature })` returning `{ text?, toolCalls? }`
- Start with **one provider**; abstract interface allows second provider later

---

## Engine Integration

**Minimal change principle**: the DAG still schedules `ai_agent.tools` as a single node.

In `[DagScheduler](packages/engine/src/scheduler.ts)` / graph index:

- Build execution adjacency from `edgeKind === 'execution'` (or default) only
- Nodes that are **only** attachment sources (model/memory/tools with no execution path) are **not** enqueued independently

Agent handler reads attachment edges from the published `WorkflowScript` at runtime (passed via extended execution context or loaded from workflow store by `runId`).

Optional: add `script.attachments: AttachmentEdge[]` mirror in workflow JSON for engine-side lookup without re-parsing canvas layout.

---

## MVP Scope (per your choices)

**In scope**

- n8n-style attachment ports on canvas
- Tools Agent (`ai_agent.tools`)
- One Chat Model plugin
- Window Memory (`ai_memory.window`)
- Tool-capable wiring for Gmail + Google Sheets (prove integration pattern)
- **Tool config autofill** (default on): agent fills eligible tool config fields; user can disable globally on agent or per tool, and lock individual fields
- Agent config panel with prompt/system/session fields + autofill toggle
- Publish validation: agent must have chat model attached
- Unit tests for runtime loop + attachment validation; integration test with stub model

**Out of scope (Phase 2+)**

- Agent-as-tool (nested agents from screenshot)
- Output parser nodes / structured JSON schema enforcement
- Vector memory, Postgres chat history
- Streaming responses / chat trigger UI
- Voice STT-TTS agent (Layer 6 deferred item in [layer 5b plan](.cursor/plans/flowforge_layer_5b_6491e313.plan.md))
- NL compiler auto-wiring agents (`[packages/ai](packages/ai)` continues to emit linear action chains)

---

## Implementation Phases

### Phase A — Schema and validation foundation

- Extend canvas/workflow contracts for attachment edges
- Manifest `agentCapabilities` + schema validation
- `ToolNodeAgentConfig` on tool nodes (`allowAgentAutofill`, `fieldPolicies`); publish validation for `required-user` fields
- `validateAgentGraph()` at publish time
- Serializer: preserve attachments in `WorkflowScript`; default old workflows to execution-only

### Phase B — Studio canvas UX

- `AgentFlowNode` with bottom ports
- `attachmentEdge` type + dashed styling
- Connection rules in `[WorkflowCanvas.tsx](packages/studio/src/components/WorkflowCanvas.tsx)`
- Parent/child layout for attached sub-nodes (auto-position below agent)
- Publish warnings/errors for missing chat model

### Phase C — Agent runtime package

- `@flowforge/agent-runtime`: loop, tool schema builder (inputs + conditional config autofill), config merge + validation, memory store, model interface
- Stub model for tests; real Gemini or OpenAI adapter
- Wire into `ai_agent.tools` handler
- `buildToolSchema(node, { autofillEnabled, fieldPolicies })` and `mergeToolInvocation(node, llmArgs)`

### Phase D — Built-in plugins

- `ai_agent.tools` orchestrator
- `ai_model.`* chat model
- `ai_memory.window`
- Mark Gmail/Sheets `toolCapable: true`; document tool config expectations

### Phase E — Studio agent panel + test execution

- Agent parameters UI (prompt, system, session, max iterations, **autofill tool config** toggle)
- Tool node inspector: **Allow agent to configure** toggle + per-field lock/required controls when tool is agent-attached
- Attachment status footer (model/memory/tools)
- Execute-step returns agent trace (tool calls, autofill audit, final output) in output panel

### Phase F — Docs and example workflow

- New `[docs/LAYER7_AGENTS_GUIDE.md](docs/LAYER7_AGENTS_GUIDE.md)` (or extend LAYER6): n8n comparison, attachment rules, example maintenance-company workflow matching your screenshot
- Template: Webhook → Tools Agent + Gemini + Window Memory + Sheets append + Gmail send

---

## Example Workflow (target state)

Matches your n8n screenshot pattern:

```mermaid
flowchart TB
  Webhook[trigger.webhook] --> Agent[ai_agent.tools]
  ChatTrigger[trigger.chat] -.-> Agent
  Gemini[ai_model.gemini] -.->|chatModel| Agent
  WinMem[ai_memory.window] -.->|memory| Agent
  SheetsAppend[action.google.sheets append] -.->|tool| Agent
  GmailSend[action.gmail.send] -.->|tool| Agent
  Agent --> Notify[action.notify]
```



System message: maintenance company assistant that selects tools to fulfill requests. Prompt binds incoming webhook/chat body fields.

---

## Risks and mitigations


| Risk                                        | Mitigation                                                                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Attachment model breaks existing workflows  | Default `edgeKind: execution`; migration-less backward compat                                                          |
| Tool arg mismatch (LLM hallucinates params) | Strict schema validation; retry with error feedback to model                                                           |
| Agent overwrites carefully configured tool settings | Per-field lock + credential denylist; user disables autofill globally or per tool when needed                          |
| Autofill exposes sensitive fields | Hard denylist for `credentialRef`; plugin authors set `x-forgeflow-agentFill: false` on sensitive configSchema fields   |
| Runaway loops / cost                        | `maxIterations` + timeout on agent handler (`runtime.timeoutMs`)                                                       |
| Large tool outputs blow context             | Truncate/summarize tool results before re-prompt                                                                       |
| Canvas complexity                           | Phase B focuses on agent node first; generic tool nodes reuse standard `FlowNode` with attachment source handle on top |


---

## Success criteria

1. User can drag Tools Agent, attach Gemini + Window Memory + Sheets/Gmail via dashed tool ports
2. Publish fails clearly if Chat Model is missing
3. Webhook run executes agent loop; Sheets/Gmail invoked dynamically from LLM tool calls; agent autofills unlocked config fields (e.g. email body, sheet row values) when autofill enabled
4. User can disable autofill on agent or per tool, or lock specific fields (e.g. spreadsheet ID); locked values are never sent to the model
5. Memory persists across runs with same `sessionId` within workflow
6. Existing non-agent workflows unchanged


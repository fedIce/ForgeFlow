# Canvas Architecture — Layer 3

FlowForge Layer 3 separates visual editor state from the Layer 1 execution script.

## Dual Document Model

| Document | Purpose | Storage |
|----------|---------|---------|
| `CanvasDocument` | Positions, viewport, visual graph | `workflows.draft_layout` / `workflow_versions.layout` |
| `WorkflowScript` | Engine-executable graph | `workflows.draft_script` / `workflow_versions.script` |

The engine never receives canvas positions, viewport, or UI metadata.

## Serialization Pipeline

```mermaid
flowchart LR
  canvas[CanvasDocument] --> serialize[canvasToPersistedPair]
  serialize --> script[WorkflowScript_v1]
  serialize --> layout[CanvasLayoutSnapshot]
  script --> validate[contractValidator]
  validate --> engine[ExecutionEngine]
  layout --> postgres[PostgreSQL_JSONB]
```

### Key Functions (`@flowforge/canvas-core`)

- `toWorkflowScript(doc)` — strips UI fields, derives entrypoints from trigger nodes
- `fromWorkflowScript(script, layout?)` — hydrates canvas for editor
- `canvasToPersistedPair(doc)` — atomic split for save/publish
- `autoLayout(doc)` — Dagre layout; mutates positions only
- `validateConnection(doc, source, target)` — DAG cycle prevention

## Persistence

Migration `003_workflow_layout.sql` adds:

- `workflow_versions.layout` — published layout snapshot
- `workflows.draft_script` / `draft_layout` — unsaved editor state

Publish clears draft columns and writes both script + layout to a new version row.

## Studio Architecture

| Component | Package | Role |
|-----------|---------|------|
| `@flowforge/canvas-core` | Headless model + layout | Serializer, auto-layout |
| `@flowforge/api` | REST API | Save, publish, run, shelf |
| `@flowforge/studio` | React + React Flow | Canvas, shelf, inspector |

## Decoupling Rules

1. Canvas never invokes plugin handlers directly
2. Run/publish always serializes through `canvasToPersistedPair`
3. Plugin manifests supply form schemas; canvas stores only node config/bindings
4. Auto-layout never changes node semantics (config, edges, bindings)

## Layer 4 Integration Points

- `applyWorkflowPatch(doc, patch)` — merge AI-generated graph and auto-layout
- Chat panel placeholder in studio layout (`chat-panel-placeholder`)
- Export: `toWorkflowScript(store.getState().canvas)`

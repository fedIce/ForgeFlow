# Layer 4 Integration Guide

This document defines how the AI Translation & Agent Layer (Layer 4) integrates with the Layer 3 visual studio.

## Prerequisites

Layer 4 depends on:

- `@flowforge/canvas-core` — `CanvasDocument`, `fromWorkflowScript`, `toWorkflowScript`, `applyWorkflowPatch`, `autoLayout`
- `@flowforge/studio` — chat panel mount region
- `@flowforge/plugin-sdk` — manifest `ai_hints` for compiler context
- Layer 1 `WorkflowScript` v1 schema

## Studio Chat Panel Mount Point

The studio layout reserves a dedicated panel for Layer 4:

```
studio-body
├── PluginShelf
├── WorkflowCanvas
├── NodeInspector
└── chat-panel-placeholder  ← Layer 4 mounts here
```

Location: [`packages/studio/src/App.tsx`](../packages/studio/src/App.tsx)

Layer 4 should replace or embed into `.chat-panel-placeholder` without modifying canvas serialization logic.

## Workflow Import/Export Hooks

### Export current canvas to engine script

```typescript
import { toWorkflowScript } from '@flowforge/canvas-core';

const script = toWorkflowScript(canvasDocument);
// Feed to NL compiler, diff engine, or validation
```

### Import AI-generated workflow script

```typescript
import { fromWorkflowScript, applyWorkflowPatch, autoLayout } from '@flowforge/canvas-core';

// 1. AI compiler outputs WorkflowScript v1
const script: WorkflowScript = compilerOutput;

// 2. Hydrate canvas
let canvas = fromWorkflowScript(script);

// 3. Auto-layout for clean visual paths
canvas = autoLayout(canvas);

// 4. Apply to studio store
store.getState().setCanvas(canvas);
```

### Incremental patch application

```typescript
import { applyWorkflowPatch } from '@flowforge/canvas-core';

// Merge partial updates (new nodes/edges from AI) and re-layout
const updated = applyWorkflowPatch(currentCanvas, {
  nodes: [...currentCanvas.nodes, ...newNodes],
  edges: [...currentCanvas.edges, ...newEdges],
});
store.getState().setCanvas(updated);
```

## AI Hints from Plugin Manifests

Layer 4 compiler should load shelf manifests including `ai_hints`:

```json
{
  "ai_hints": {
    "natural_language_keywords": ["http", "request", "api"],
    "purpose_description": "Makes an HTTP request to an external API"
  }
}
```

Source: `@flowforge/api` `GET /api/plugins` or `PluginCatalogStore.listByCategory()`.

## Suggested Layer 4 Flow

```mermaid
sequenceDiagram
  participant User
  participant ChatPanel as ChatPanel_L4
  participant Compiler as NLCompiler_L4
  participant Canvas as CanvasStore_L3
  participant API as FlowForgeAPI

  User->>ChatPanel: "When someone books, notify me"
  ChatPanel->>Compiler: natural language
  Compiler->>Compiler: map to manifests via ai_hints
  Compiler->>Canvas: WorkflowScript v1
  Canvas->>Canvas: fromWorkflowScript + autoLayout
  User->>Canvas: review/edit visually
  Canvas->>API: PUT /draft + POST /publish
  API->>API: ExecutionEngine.run
```

## API Endpoints Layer 4 May Use

| Endpoint | Use |
|----------|-----|
| `GET /api/plugins` | Manifest + ai_hints catalog |
| `PUT /api/workflows/:id/draft` | Save AI-generated canvas |
| `POST /api/workflows/:id/publish` | Activate workflow |
| `POST /api/workflows/:id/run` | Test execution |

## What Layer 4 Must NOT Do

- Store canvas coordinates in workflow script JSON
- Bypass `contractValidator` / DAG integrity checks
- Execute plugins outside `ExecutionEngine`
- Modify plugin manifests at runtime

## Handoff Checklist

- [x] Chat panel component mounts in studio placeholder
- [x] Compiler outputs valid `WorkflowScript` v1
- [x] Import path uses `fromWorkflowScript` + `autoLayout`
- [x] User can edit AI-generated graph in canvas before publish
- [x] Published workflow executes via existing Layer 1 engine

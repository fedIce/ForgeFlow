# Layer 3 Integration Guide

This document defines how the Visual Canvas & Plugin Shelf (Layer 3) consumes Layer 2 plugin manifests.

## Prerequisites

Layer 3 depends on:
- `@flowforge/plugin-sdk` — `PluginCatalogStore.listByCategory()`
- Published manifests in Postgres or built-in registry
- Workflow schema v1 from `@flowforge/contracts`

## Loading Plugins for the Shelf

```typescript
import { PostgresPluginCatalogStore } from '@flowforge/plugin-sdk';
import { createBuiltinRegistry } from '@flowforge/plugins';

// Built-ins always available
const builtins = createBuiltinRegistry().list();

// Tenant-installed catalog plugins
const catalog = new PostgresPluginCatalogStore(pool);
const actions = await catalog.listByCategory(tenantId, 'action');
const triggers = await catalog.listByCategory(tenantId, 'trigger');
```

## Manifest Fields Used by Shelf UI

| Field | Shelf Usage |
|-------|-------------|
| `id` | Node `type` when dropped on canvas |
| `name` | Display label |
| `description` | Tooltip / detail panel |
| `category` | Shelf section grouping |
| `icon` | Node and shelf tile icon |
| `configSchema` | Static config form fields |
| `inputs.properties` | Dynamic binding field definitions |
| `outputs.properties` | Documented downstream token paths |
| `ai_hints` | Not used by shelf (Layer 4) |

## Form Map Parser Expectations

Layer 3 should generate config forms from `configSchema` using standard JSON Schema rendering:

```json
{
  "configSchema": {
    "type": "object",
    "properties": {
      "baseUrl": { "type": "string", "format": "uri", "title": "Base URL" },
      "headers": { "type": "object", "title": "HTTP Headers" }
    },
    "required": ["baseUrl"]
  }
}
```

Rules:
- Do not store canvas coordinates in plugin manifests
- Node position/layout is workflow script metadata (Layer 3 concern)
- `inputBindings` values may contain `{{token}}` placeholders — shelf shows binding UI, not raw tokens

## Canvas Node Serialization

When a user drops a plugin onto the canvas, Layer 3 creates a workflow node:

```json
{
  "id": "node_action_1",
  "type": "action.http",
  "config": { "baseUrl": "https://api.example.com" },
  "inputBindings": {
    "url": "{{node_trigger_1.output.callback_url}}"
  }
}
```

The `type` field must match `manifest.id` exactly.

## Category → Shelf Layout

| Category | Shelf Section |
|----------|--------------|
| `trigger` | Triggers |
| `action` | Actions |
| `ai_agent` | AI Agents |
| `utility` | Utilities |
| `data_store` | Data Stores |

## PluginCatalogStore API

```typescript
interface PluginCatalogStore {
  publish(entry: PluginCatalogEntry): Promise<void>;
  get(pluginId: string, version?: string): Promise<PluginCatalogEntry | null>;
  listByCategory(tenantId: string, category?: PluginCategory): Promise<PluginCatalogEntry[]>;
  listInstalled(tenantId: string): Promise<PluginCatalogEntry[]>;
}
```

## Example: Full UI-Ready Manifest

See [`packages/plugins/samples/action.http/manifest.json`](../packages/plugins/samples/action.http/manifest.json) for a manifest with:
- `configSchema` for static forms
- `inputs` / `outputs` for binding documentation
- `auth` for credential setup UI
- `ai_hints` for future Layer 4 compiler
- `runtime` for execution metadata

## What Layer 3 Must NOT Do

- Execute plugin handlers directly — always route through Layer 1 `ExecutionEngine`
- Modify plugin manifests at runtime
- Embed plugin business logic in canvas code

## Handoff Checklist

- [ ] Shelf reads categories from `PluginCatalogStore.listByCategory()`
- [ ] Config forms rendered from `configSchema`
- [ ] Node drop creates valid workflow node with `type` = `manifest.id`
- [ ] Workflow save produces schema v1 JSON accepted by Layer 1 engine
- [ ] Built-in plugins appear in shelf without catalog publish step

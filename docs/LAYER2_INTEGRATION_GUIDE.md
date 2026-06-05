# Layer 2 Integration Guide

This document defines how Plugin SDK developers (Layer 2) must conform to the Layer 1 execution engine.

## Boundary Principle

The engine **never** executes plugin code directly. Plugins interact exclusively through:

1. **Manifest** — static metadata (Layer 2, not executed by engine)
2. **NodeExecutor interface** — runtime invocation boundary
3. **JSON input/output envelopes** — structured data only

## NodeExecutor Contract

Every plugin action/trigger handler must implement the execution contract:

```typescript
interface NodeExecutor {
  execute(input: NodeExecutionInput): Promise<NodeExecutionOutput>;
}
```

### Input Envelope

```typescript
{
  runId: string;           // UUID of current execution run
  nodeId: string;          // Node instance ID in workflow graph
  nodeType: string;        // Plugin type, e.g. "action.http"
  tenantId: string;        // Tenant scope
  attempt: number;         // Retry attempt (1-based)
  config?: object;         // Static node config from workflow design
  inputContext: object;    // Hydrated inputs (tokens resolved)
  upstreamOutputs?: object; // Map of prior node outputs
}
```

### Output Envelope

```typescript
{
  status: "success" | "error" | "skipped";
  output?: object;         // Required on success
  error?: {
    code: string;
    message: string;
    details?: object;
    retryable?: boolean;   // Hint for retry policy
  };
  metrics?: {
    durationMs?: number;
    retryCount?: number;
  };
}
```

## Branch Routing

The engine routes downstream edges based on output status:

| Node Result | Edge Handle Followed |
|-------------|---------------------|
| `success`   | `onSuccess`         |
| `error`     | `onError`           |

Plugins must return accurate `status` values. Use `retryable: true` for transient failures.

## Token Hydration

Workflow `inputBindings` may contain placeholders:

```
{{node_trigger_1.output.customer_name}}
{{node_action_1.output.formatted_value}}
```

The engine resolves these **before** calling your executor. Your handler receives fully hydrated `inputContext`.

### Rules for Plugin Authors

- Do not parse `{{...}}` tokens in plugin code
- Output flat or nested JSON objects; downstream nodes reference via dot paths
- Use predictable output key names documented in your manifest

## Workflow Script Requirements

Plugins register a `type` string matching workflow node `type` fields:

```json
{
  "id": "node_booking_1",
  "type": "action.booking.create",
  "config": { "formId": "restaurant-default" },
  "inputBindings": {
    "guestName": "{{node_trigger_1.output.name}}",
    "partySize": "{{node_trigger_1.output.party_size}}"
  },
  "retryPolicy": { "maxAttempts": 3, "backoffMs": 1000, "backoffMultiplier": 2 }
}
```

## Ingress Adapter Pattern

Inbound channels (webhooks, widgets, API) must produce a `NormalizedEventEnvelope` before calling the engine:

```json
{
  "schemaVersion": "1.0.0",
  "eventId": "uuid",
  "idempotencyKey": "unique-per-event",
  "tenantId": "uuid",
  "workflowId": "uuid",
  "entrypointNodeId": "node_trigger_1",
  "channel": "webhook",
  "payload": { },
  "receivedAt": "2026-05-20T10:00:00.000Z"
}
```

## Registration Pattern (Layer 2)

Layer 2 should provide a registry that maps `nodeType` → handler:

```typescript
const registry = new PluginRegistry();
registry.register('action.http', httpActionHandler);
registry.register('trigger.webhook', webhookTriggerHandler);

const nodeExecutor: NodeExecutor = {
  async execute(input) {
    const handler = registry.get(input.nodeType);
    if (!handler) {
      return {
        status: 'error',
        error: { code: 'PLUGIN_NOT_FOUND', message: `No handler for ${input.nodeType}` },
      };
    }
    return handler(input);
  },
};
```

## Testing Plugins Locally

1. Use workflow fixtures from `packages/contracts/fixtures/`
2. Implement `NodeExecutor` with your plugin handlers
3. Run against `InMemoryWorkflowStore` + `InMemoryRunHistoryStore`
4. Validate outputs match manifest `outputs` schema

## What Layer 2 Must NOT Do

- Access engine internal scheduler state
- Mutate global run context directly
- Bypass schema validation
- Execute synchronous blocking code on shared threads (use worker isolation in Layer 2)

## Schema Versioning

- Current workflow schema: `1.0.0`
- Engine rejects unknown `schemaVersion` values
- Layer 2 manifests should declare compatible workflow schema versions

See [SCHEMA_COMPATIBILITY.md](./SCHEMA_COMPATIBILITY.md) for migration policy.

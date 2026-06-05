# Schema Compatibility Policy

## Current Versions

| Contract | Version | Schema Path |
|----------|---------|-------------|
| Workflow Script | 1.0.0 | `packages/contracts/schemas/workflow/v1.json` |
| Ingress Envelope | 1.0.0 | `packages/contracts/schemas/ingress/v1.json` |
| Execution Contract | 1.0.0 | `packages/contracts/schemas/execution/v1.json` |

## Versioning Rules

1. **schemaVersion is required** on all workflow scripts and ingress envelopes
2. Engine validates `schemaVersion` at load/ingress time via AJV
3. Unknown major versions are **rejected**
4. Patch-level changes are backward compatible

## Compatibility Matrix

| Change Type | Breaking? | Action Required |
|-------------|-----------|-----------------|
| Add optional node field | No | None |
| Add new edge handle type | Yes | Major version bump |
| Remove required field | Yes | Major version bump |
| Rename field | Yes | Major version bump |
| Add new node category | No | Document in release notes |

## Deprecation Window

- Deprecated schema versions remain supported for **90 days** after successor release
- Workflow versions store their `schema_version` at publish time
- Engine may run multiple schema versions concurrently during deprecation period

## Graph Integrity Rules

Beyond JSON Schema validation, the engine enforces:

- All `entrypoints` must reference existing node IDs
- All edge source/target nodes must exist
- Workflow graph must be a **DAG** (no cycles)
- At least one entrypoint required

## Migration Process (Future v1.1+)

1. Publish new schema alongside existing
2. Update `ContractValidator` to accept both versions
3. Provide migration utility for workflow JSON transforms
4. Announce deprecation timeline
5. Remove old version after window closes

## Layer 2 Plugin Manifest Alignment

Plugin manifests (Layer 2) should declare:

```json
{
  "compatibleWorkflowSchema": ["1.0.0"]
}
```

Engine does not validate plugin manifests in Phase 1; this is enforced by Layer 2 CLI.

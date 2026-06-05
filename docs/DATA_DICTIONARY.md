# Data Dictionary — Layer 1

## PostgreSQL Tables

### tenants
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| name | VARCHAR(256) | Organization name |
| slug | VARCHAR(128) | URL-safe unique identifier |
| status | VARCHAR(32) | active, suspended, deleted |
| created_at | TIMESTAMPTZ | Creation timestamp |
| updated_at | TIMESTAMPTZ | Last update timestamp |

### users
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| tenant_id | UUID | FK → tenants |
| email | VARCHAR(320) | User email (unique per tenant) |
| display_name | VARCHAR(256) | Display name |
| role | VARCHAR(32) | owner, admin, member |

### workflows
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| tenant_id | UUID | FK → tenants |
| name | VARCHAR(256) | Workflow name |
| active_version_id | UUID | FK → workflow_versions |
| status | VARCHAR(32) | draft, active, archived |
| draft_script | JSONB | Latest unsaved workflow script (Layer 3) |
| draft_layout | JSONB | Latest unsaved canvas layout snapshot (Layer 3) |

### workflow_versions
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| workflow_id | UUID | FK → workflows |
| tenant_id | UUID | FK → tenants |
| version_number | INTEGER | Incrementing version |
| script | JSONB | Canonical workflow graph document |
| layout | JSONB | Canvas layout snapshot (viewport + node positions) |
| schema_version | VARCHAR(16) | Workflow schema version |

**Indexes:** GIN index on `script` for JSONB path queries.

### runs
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key (runId) |
| tenant_id | UUID | FK → tenants |
| workflow_id | UUID | FK → workflows |
| workflow_version_id | UUID | FK → workflow_versions |
| entrypoint_node_id | VARCHAR(128) | Trigger node ID |
| status | VARCHAR(32) | pending, running, completed, failed, cancelled |
| idempotency_key | VARCHAR(256) | Duplicate protection key |
| event_id | UUID | Source event identifier |
| error | JSONB | Terminal error envelope |

**Unique:** `(tenant_id, idempotency_key)`

### run_steps
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key (stepId) |
| run_id | UUID | FK → runs |
| node_id | VARCHAR(128) | Executed node ID |
| node_type | VARCHAR(256) | Plugin type |
| attempt | INTEGER | Retry attempt number |
| status | VARCHAR(32) | Step status |
| input_context | JSONB | Hydrated inputs |
| output | JSONB | Node output |
| error | JSONB | Error envelope |
| duration_ms | INTEGER | Execution duration |

### usage_events
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| tenant_id | UUID | FK → tenants |
| run_id | UUID | Optional FK → runs |
| event_type | VARCHAR(64) | Telemetry event type |
| payload | JSONB | Event data |
| recorded_at | TIMESTAMPTZ | Event timestamp |

### idempotency_keys
| Column | Type | Description |
|--------|------|-------------|
| tenant_id | UUID | Composite PK |
| idempotency_key | VARCHAR(256) | Composite PK |
| run_id | UUID | FK → runs |

## Redis Keys

| Key Pattern | TTL | Purpose |
|-------------|-----|---------|
| `ff:run:{runId}:context` | 24h | Active run context map |
| `ff:run:{runId}:queue` | 24h | Ready node queue |
| `ff:run:{runId}:in_progress` | 24h | In-flight node tracking |
| `ff:run:{runId}:completed` | 24h | Completed node set |
| `ff:run:{runId}:telemetry` | 24h | Telemetry buffer (list) |
| `ff:run:{runId}:meta` | 24h | Run metadata snapshot |
| `ff:idempotency:{tenantId}:{key}` | 7d | Idempotency cache |

## Retention Rules

| Store | Data | Retention |
|-------|------|-----------|
| Redis | Runtime context, queues, telemetry buffers | TTL-based (24h default) |
| Redis | Idempotency cache | 7 days |
| PostgreSQL | runs, run_steps | Indefinite (tenant-scoped) |
| PostgreSQL | usage_events | Indefinite (metering source) |

## Plugin Catalog Tables (Layer 2)

See migration `migrations/002_plugin_catalog.sql` for: `plugins`, `plugin_versions`, `tenant_plugin_installs`, `plugin_credentials`, `plugin_webhooks`.

## Ingress Tables (Layer 5)

See migrations `005_ingress_channels.sql` and `006_provider_channels.sql`.

### ingress_channels
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| tenant_id | UUID | FK → tenants |
| channel | VARCHAR(32) | webhook, widget, api |
| workflow_id | UUID | FK → workflows |
| entrypoint_node_id | VARCHAR(128) | Trigger node ID |
| path | VARCHAR(512) | Webhook path suffix (nullable for widget) |
| public_token | VARCHAR(128) | Widget public token (nullable) |
| methods | JSONB | Allowed HTTP methods |
| allowed_origins | JSONB | Widget CORS allowlist |
| status | VARCHAR(16) | active, disabled |

### widget_configs
| Column | Type | Description |
|--------|------|-------------|
| channel_id | UUID | PK/FK → ingress_channels |
| title | VARCHAR(256) | Widget heading |
| submit_label | VARCHAR(128) | Submit button label |
| fields | JSONB | Dynamic form schema |
| theme | JSONB | Branding colors/logo |

### provider_channel_bindings
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| tenant_id | UUID | FK → tenants |
| provider | VARCHAR(32) | twilio, whatsapp, sendgrid |
| resource_id | VARCHAR(256) | Phone number, WhatsApp phone_number_id, inbound email |
| ingress_channel_id | UUID | FK → ingress_channels |
| credential_ref | VARCHAR(128) | FK into plugin_credentials |
| webhook_secret_ref | VARCHAR(128) | Optional verify token reference |

**Unique:** `(provider, resource_id)`

## Telemetry Event Types

| Event | When Emitted |
|-------|-------------|
| `run.started` | Run bootstrap complete |
| `run.completed` | All nodes executed successfully |
| `run.failed` | Terminal failure |
| `step.started` | Node execution begins |
| `step.completed` | Node succeeds |
| `step.failed` | Node fails after retries |
| `step.retrying` | Retry attempt initiated |

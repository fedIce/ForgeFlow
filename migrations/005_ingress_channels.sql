-- Layer 5 ingress channel registry and widget configuration

CREATE TABLE IF NOT EXISTS ingress_channels (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel VARCHAR(32) NOT NULL CHECK (channel IN ('webhook', 'widget', 'api')),
  workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  entrypoint_node_id VARCHAR(128) NOT NULL,
  path VARCHAR(512),
  public_token VARCHAR(128),
  methods JSONB NOT NULL DEFAULT '["POST"]'::jsonb,
  allowed_origins JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ingress_channels_public_token
  ON ingress_channels(public_token)
  WHERE public_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ingress_channels_tenant_channel_path
  ON ingress_channels(tenant_id, channel, path);

CREATE INDEX IF NOT EXISTS idx_ingress_channels_workflow
  ON ingress_channels(tenant_id, workflow_id);

CREATE TABLE IF NOT EXISTS widget_configs (
  channel_id UUID PRIMARY KEY REFERENCES ingress_channels(id) ON DELETE CASCADE,
  title VARCHAR(256) NOT NULL DEFAULT 'Book a table',
  submit_label VARCHAR(128) NOT NULL DEFAULT 'Submit booking',
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  theme JSONB NOT NULL DEFAULT '{}'::jsonb
);

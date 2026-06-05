-- FlowForge Layer 2: Plugin catalog, credentials, webhooks

CREATE TABLE IF NOT EXISTS plugins (
  id VARCHAR(128) PRIMARY KEY,
  publisher VARCHAR(256),
  status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deprecated', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plugin_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plugin_id VARCHAR(128) NOT NULL REFERENCES plugins(id) ON DELETE CASCADE,
  version VARCHAR(32) NOT NULL,
  manifest JSONB NOT NULL,
  schema_version VARCHAR(16) NOT NULL DEFAULT '1.0.0',
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (plugin_id, version)
);

CREATE INDEX IF NOT EXISTS idx_plugin_versions_manifest_gin ON plugin_versions USING GIN (manifest jsonb_path_ops);
CREATE INDEX IF NOT EXISTS idx_plugin_versions_plugin ON plugin_versions(plugin_id, published_at DESC);

CREATE TABLE IF NOT EXISTS tenant_plugin_installs (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plugin_id VARCHAR(128) NOT NULL REFERENCES plugins(id) ON DELETE CASCADE,
  installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, plugin_id)
);

CREATE TABLE IF NOT EXISTS plugin_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plugin_id VARCHAR(128) NOT NULL REFERENCES plugins(id) ON DELETE CASCADE,
  credential_ref VARCHAR(256) NOT NULL,
  credential_type VARCHAR(64) NOT NULL,
  encrypted_data TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, plugin_id, credential_ref)
);

CREATE INDEX IF NOT EXISTS idx_plugin_credentials_tenant ON plugin_credentials(tenant_id, plugin_id);

CREATE TABLE IF NOT EXISTS plugin_webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plugin_id VARCHAR(128) NOT NULL REFERENCES plugins(id) ON DELETE CASCADE,
  path VARCHAR(512) NOT NULL,
  token VARCHAR(128) NOT NULL,
  methods JSONB NOT NULL DEFAULT '["POST"]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_plugin_webhooks_path_token ON plugin_webhooks(path, token);
CREATE INDEX IF NOT EXISTS idx_plugin_webhooks_tenant ON plugin_webhooks(tenant_id, plugin_id);

-- Layer 5b provider channel bindings

CREATE TABLE IF NOT EXISTS provider_channel_bindings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL CHECK (provider IN ('twilio', 'whatsapp', 'sendgrid')),
  resource_id VARCHAR(256) NOT NULL,
  ingress_channel_id UUID NOT NULL REFERENCES ingress_channels(id) ON DELETE CASCADE,
  credential_ref VARCHAR(128),
  webhook_secret_ref VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_provider_bindings_tenant ON provider_channel_bindings(tenant_id);
CREATE INDEX IF NOT EXISTS idx_provider_bindings_channel ON provider_channel_bindings(ingress_channel_id);

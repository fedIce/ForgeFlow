-- Seed plugin catalog rows required by plugin_credentials.plugin_id FK

INSERT INTO plugins (id, publisher, status) VALUES
  ('integration.google', 'flowforge', 'active'),
  ('trigger.sms.twilio', 'flowforge', 'active'),
  ('trigger.voice.twilio', 'flowforge', 'active'),
  ('trigger.whatsapp', 'flowforge', 'active'),
  ('trigger.email.inbound', 'flowforge', 'active')
ON CONFLICT (id) DO NOTHING;

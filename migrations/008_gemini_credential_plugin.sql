-- Seed plugin catalog row for Gemini model credentials

INSERT INTO plugins (id, publisher, status) VALUES
  ('ai_model.gemini', 'flowforge', 'active')
ON CONFLICT (id) DO NOTHING;

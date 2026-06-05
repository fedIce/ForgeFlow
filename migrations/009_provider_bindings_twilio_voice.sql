-- Voice ingress uses provider key twilio-voice (SMS remains twilio) so both can bind the same number.

ALTER TABLE provider_channel_bindings
  DROP CONSTRAINT IF EXISTS provider_channel_bindings_provider_check;

ALTER TABLE provider_channel_bindings
  ADD CONSTRAINT provider_channel_bindings_provider_check
  CHECK (provider IN ('twilio', 'twilio-voice', 'whatsapp', 'sendgrid'));

import { buildWebhookTriggerOutput } from '@flowforge/plugins';

export function normalizeWidgetBookingFields(
  fields: Record<string, unknown>
): Record<string, unknown> {
  const inbound = {
    headers: {},
    query: {},
    body: fields,
    ...fields,
  };

  return buildWebhookTriggerOutput(inbound, {
    _webhook: {
      method: 'POST',
      path: 'widget/booking',
      authentication: 'none',
      responseMode: 'immediate',
      configuredHeaders: {},
    },
    _ingress: {
      channel: 'widget',
      source: 'booking',
    },
    _trigger: true,
  });
}

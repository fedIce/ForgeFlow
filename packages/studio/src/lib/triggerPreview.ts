/** Preview trigger output from workflow mock payload (matches webhook flattening). */
export const DEFAULT_VOICE_MOCK_PAYLOAD: Record<string, unknown> = {
  from: '+15017122661',
  to: '+15558675310',
  body_text: 'Table for two at seven pm',
  provider_event_id: 'CA-studio-mock-1',
  body: {
    from: '+15017122661',
    to: '+15558675310',
    body: 'Table for two at seven pm',
    channel: 'voice',
    provider: 'twilio',
    provider_event_id: 'CA-studio-mock-1',
  },
};

export const DEFAULT_CHAT_MOCK_PAYLOAD: Record<string, unknown> = {
  from: 'user',
  body_text: 'Hello, I need help with a reservation',
  provider_event_id: 'chat-session-1',
  body: {
    from: 'user',
    body: 'Hello, I need help with a reservation',
    channel: 'chat',
    provider: 'chat',
    provider_event_id: 'chat-session-1',
  },
};

export function defaultMockPayloadForTrigger(triggerType?: string): Record<string, unknown> {
  if (triggerType === 'trigger.voice.twilio') {
    return { ...DEFAULT_VOICE_MOCK_PAYLOAD };
  }
  if (triggerType === 'trigger.sms.twilio') {
    return {
      from: '+15017122661',
      to: '+15558675310',
      body_text: 'Table for two at seven',
      provider_event_id: 'SM-studio-mock-1',
      body: {
        from: '+15017122661',
        to: '+15558675310',
        body: 'Table for two at seven',
        channel: 'sms',
        provider: 'twilio',
        provider_event_id: 'SM-studio-mock-1',
      },
    };
  }
  if (triggerType === 'trigger.chat') {
    return { ...DEFAULT_CHAT_MOCK_PAYLOAD };
  }
  return {};
}

export function buildTriggerPreviewOutput(mockPayload: Record<string, unknown>): Record<string, unknown> {
  const rawBody = mockPayload.body;
  const bodyFields =
    rawBody !== undefined && rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const bodyText =
    typeof mockPayload.body_text === 'string'
      ? mockPayload.body_text
      : typeof bodyFields.body === 'string'
        ? bodyFields.body
        : typeof rawBody === 'string'
          ? rawBody
          : '';

  const from = String(mockPayload.from ?? bodyFields.from ?? '');
  const to = String(mockPayload.to ?? bodyFields.to ?? '');
  const providerEventId = String(
    mockPayload.provider_event_id ?? bodyFields.provider_event_id ?? ''
  );

  const normalizedBody =
    rawBody !== undefined && rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? {
          ...(rawBody as Record<string, unknown>),
          ...(bodyText && bodyFields.body === undefined ? { body: bodyText } : {}),
        }
      : bodyText || from || to
        ? {
            from,
            to,
            body: bodyText,
            provider_event_id: providerEventId,
            channel: mockPayload.channel ?? bodyFields.channel,
            provider: mockPayload.provider ?? bodyFields.provider,
          }
        : rawBody ?? mockPayload;

  return {
    ...bodyFields,
    ...mockPayload,
    ...(bodyText ? { body_text: bodyText } : {}),
    ...(providerEventId ? { provider_event_id: providerEventId } : {}),
    query: mockPayload.query ?? {},
    body: normalizedBody,
  };
}

export function buildProviderTriggerPreviewOutput(
  triggerType: string,
  mockPayload: Record<string, unknown>
): Record<string, unknown> {
  const defaults = defaultMockPayloadForTrigger(triggerType);
  return buildTriggerPreviewOutput({ ...defaults, ...mockPayload });
}

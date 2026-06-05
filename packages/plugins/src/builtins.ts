import type { NodeExecutionInput, NodeExecutionOutput } from '@flowforge/contracts';
import { buildTransformOutput } from '@flowforge/contracts';
import { sharedCallLogStore, executeCallLogOperation } from '@flowforge/agent-runtime';
import type { PluginHandler, PluginManifest } from '@flowforge/plugin-sdk';
import { actionGmailSendHandler, actionGoogleSheetsHandler, triggerGmailInboundHandler, triggerGoogleSheetsHandler } from './google-handlers.js';
import {
  aiAgentToolsHandler,
  aiMemoryWindowHandler,
  aiModelGeminiHandler,
} from './agent-handlers.js';

const baseManifest = (
  id: string,
  name: string,
  category: PluginManifest['category'],
  extra: Partial<PluginManifest> = {}
): PluginManifest => ({
  id,
  name,
  version: '1.0.0',
  category,
  compatibleWorkflowSchema: ['1.0.0'],
  entry: './handler.js',
  ai_hints: {
    natural_language_keywords: [id.split('.').pop() ?? id],
    purpose_description: name,
  },
  inputs: { properties: {} },
  outputs: { properties: {} },
  runtime: { isolation: 'inline', timeoutMs: 30000 },
  ...extra,
});

export const triggerWebhookManifest = baseManifest(
  'trigger.webhook',
  'Webhook Trigger',
  'trigger',
  {
    description: 'Receives inbound webhook payloads as workflow trigger output',
    webhooks: { pathTemplate: '/hooks/{tenantId}/{workflowId}/{path}', methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
    outputs: {
      properties: {
        customer_name: { type: 'string' },
        party_size: { type: 'number' },
        amount: { type: 'number' },
        event_type: { type: 'string' },
        headers: { type: 'object' },
        query: { type: 'object' },
        body: { type: 'object' },
      },
    },
    configSchema: {
      type: 'object',
      properties: {
        method: {
          type: 'string',
          enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
          default: 'POST',
          title: 'HTTP Method',
        },
        path: { type: 'string', title: 'Path', description: 'Custom URL path suffix' },
        customBaseUrl: { type: 'string', format: 'uri', title: 'Custom Base URL' },
        authentication: {
          type: 'string',
          enum: ['none', 'basic', 'header', 'query'],
          default: 'none',
          title: 'Authentication',
        },
        responseMode: {
          type: 'string',
          enum: ['immediate', 'lastNode'],
          default: 'immediate',
          title: 'Respond',
        },
        headers: {
          type: 'object',
          title: 'Custom Headers',
          additionalProperties: { type: 'string' },
        },
      },
    },
  }
);

export const actionTransformManifest = baseManifest(
  'action.transform',
  'Transform Data',
  'action',
  {
    description:
      'Passes through bound input fields with optional normalization (trim strings, coerce numbers) and uppercase aliases',
    configSchema: {
      type: 'object',
      properties: {
        uppercaseAliases: {
          type: 'object',
          additionalProperties: { type: 'string' },
          title: 'Uppercase aliases',
          description: 'Map a source field to a new field containing its uppercased value',
        },
        trimStrings: {
          type: 'boolean',
          default: true,
          title: 'Trim strings',
        },
        coerceNumbers: {
          type: 'boolean',
          default: true,
          title: 'Coerce numeric strings',
        },
      },
    },
  }
);

export const actionNotifyManifest = baseManifest('action.notify', 'Send Notification', 'action', {
  description: 'Sends a notification message',
  inputs: {
    properties: { message: { type: 'string' } },
    required: ['message'],
  },
  outputs: {
    properties: {
      sent: { type: 'boolean' },
      message: { type: 'string' },
    },
  },
});

export const actionValidateManifest = baseManifest('action.validate', 'Validate Input', 'action', {
  description: 'Validates numeric input and returns order id or error',
  inputs: {
    properties: { amount: { type: 'number' } },
    required: ['amount'],
  },
  outputs: {
    properties: { order_id: { type: 'string' }, valid: { type: 'boolean' } },
  },
});

export const actionLogManifest = baseManifest('action.log', 'Log Data', 'action', {
  description: 'Logs structured data for debugging',
  inputs: { properties: { data: { type: 'object' } } },
  outputs: { properties: { logged: { type: 'boolean' } } },
});

export const actionGmailSendManifest = baseManifest('action.gmail.send', 'Send Gmail', 'action', {
  description: 'Sends an email via Gmail API',
  ai_hints: {
    natural_language_keywords: ['gmail', 'email', 'send', 'mail'],
    purpose_description: 'Sends an outbound email using Gmail',
  },
  auth: {
    type: 'oauth2',
    scopes: ['https://www.googleapis.com/auth/gmail.send'],
    refreshable: true,
  },
  inputs: {
    properties: {
      to: { type: 'string' },
      subject: { type: 'string' },
      body: { type: 'string' },
      htmlBody: { type: 'string' },
    },
    required: ['to', 'subject', 'body'],
  },
  outputs: {
    properties: {
      sent: { type: 'boolean' },
      messageId: { type: 'string' },
    },
  },
  configSchema: {
    type: 'object',
    properties: {
      credentialRef: { type: 'string', default: 'default', title: 'Credential Reference', 'x-forgeflow-agentFill': false },
    },
  },
  agentCapabilities: { toolCapable: true },
});

export const actionGoogleSheetsManifest = baseManifest(
  'action.google.sheets',
  'Google Sheets',
  'action',
  {
    description: 'Reads or appends rows in Google Sheets',
    ai_hints: {
      natural_language_keywords: ['google sheet', 'spreadsheet', 'sheets', 'row', 'append'],
      purpose_description: 'Reads or appends data in Google Sheets',
    },
    auth: {
      type: 'oauth2',
      scopes: [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive.readonly',
      ],
      refreshable: true,
    },
    inputs: {
      properties: {
        range: { type: 'string' },
        values: { type: 'object' },
      },
    },
    outputs: {
      properties: {
        rows: { type: 'array' },
        rowCount: { type: 'number' },
        updatedRange: { type: 'string' },
        updatedRows: { type: 'number' },
      },
    },
    configSchema: {
      type: 'object',
      properties: {
        credentialRef: { type: 'string', default: 'default', title: 'Credential Reference', 'x-forgeflow-agentFill': false },
        operation: { type: 'string', enum: ['read', 'append'], default: 'read', title: 'Operation' },
        documentMode: { type: 'string', enum: ['list', 'id'], default: 'list', title: 'Document Mode' },
        spreadsheetId: { type: 'string', title: 'Spreadsheet ID' },
        spreadsheetName: { type: 'string', title: 'Spreadsheet Name' },
        sheetMode: { type: 'string', enum: ['list', 'name'], default: 'list', title: 'Sheet Mode' },
        sheetName: { type: 'string', title: 'Sheet Name' },
        range: { type: 'string', default: 'Sheet1!A:Z', title: 'Range' },
      },
      required: ['spreadsheetId'],
    },
    agentCapabilities: { toolCapable: true },
  }
);

function providerOutputSchema() {
  return {
    properties: {
      from: { type: 'string' },
      to: { type: 'string' },
      body_text: { type: 'string', title: 'Message / speech text' },
      body: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          body: { type: 'string', title: 'Message / speech text' },
          provider_event_id: { type: 'string' },
          channel: { type: 'string' },
          provider: { type: 'string' },
        },
      },
      subject: { type: 'string' },
      provider_event_id: { type: 'string', title: 'Call SID / message ID' },
      headers: { type: 'object' },
      query: { type: 'object' },
    },
  };
}

function googlePollModeSchema() {
  return {
    pollMode: {
      type: 'string',
      enum: ['manual', 'every_minute', 'every_5_minutes', 'every_15_minutes', 'every_hour', 'every_day'],
      default: 'every_minute',
      title: 'Poll Interval',
    },
  };
}

export const triggerGmailInboundManifest = baseManifest(
  'trigger.gmail.inbound',
  'Gmail Inbound',
  'trigger',
  {
    description: 'Polls Gmail for new inbound messages via Google OAuth',
    ai_hints: {
      natural_language_keywords: ['gmail', 'email', 'inbound', 'mail', 'google mail'],
      purpose_description: 'Starts workflow when a new Gmail message arrives',
    },
    auth: {
      type: 'oauth2',
      scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
      refreshable: true,
    },
    outputs: providerOutputSchema(),
    configSchema: {
      type: 'object',
      properties: {
        credentialRef: { type: 'string', default: 'default', title: 'Credential Reference' },
        query: {
          type: 'string',
          default: 'is:unread',
          title: 'Gmail search query',
          description: 'Gmail search query (e.g. is:unread, label:inbox)',
        },
        ...googlePollModeSchema(),
      },
    },
  }
);

export const triggerGoogleSheetsManifest = baseManifest(
  'trigger.google.sheets',
  'Google Sheets Trigger',
  'trigger',
  {
    description: 'Polls a Google Sheet for new rows',
    ai_hints: {
      natural_language_keywords: ['google sheet', 'spreadsheet', 'row added', 'sheets trigger'],
      purpose_description: 'Starts workflow when rows are added to a Google Sheet',
    },
    auth: {
      type: 'oauth2',
      scopes: [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive.readonly',
      ],
      refreshable: true,
    },
    outputs: {
      properties: {
        rows: { type: 'array' },
        newRows: { type: 'array' },
        rowCount: { type: 'number' },
        latestRow: { type: 'array' },
        spreadsheetId: { type: 'string' },
        range: { type: 'string' },
      },
    },
    configSchema: {
      type: 'object',
      properties: {
        credentialRef: { type: 'string', default: 'default', title: 'Credential Reference' },
        documentMode: { type: 'string', enum: ['list', 'id'], default: 'list', title: 'Document Mode' },
        spreadsheetId: { type: 'string', title: 'Spreadsheet ID' },
        spreadsheetName: { type: 'string', title: 'Spreadsheet Name' },
        sheetMode: { type: 'string', enum: ['list', 'name'], default: 'list', title: 'Sheet Mode' },
        sheetName: { type: 'string', title: 'Sheet Name' },
        range: { type: 'string', default: 'Sheet1!A:Z', title: 'Range' },
        triggerOn: { type: 'string', enum: ['manual', 'row_added'], default: 'row_added', title: 'Trigger On' },
        rowScope: {
          type: 'string',
          enum: ['all', 'latest'],
          default: 'all',
          title: 'Rows to emit',
          description: 'All rows (default) or only the latest row by sheet index or date column',
        },
        dateColumn: {
          type: 'string',
          title: 'Date column',
          description: 'Optional header name (e.g. Date) or column letter (e.g. B) used when row scope is latest',
        },
        ...googlePollModeSchema(),
      },
      required: ['spreadsheetId'],
    },
  }
);

export const triggerEmailInboundManifest = baseManifest(
  'trigger.email.inbound',
  'Inbound Email',
  'trigger',
  {
    description: 'Receives inbound email via SendGrid Inbound Parse',
    ai_hints: {
      natural_language_keywords: ['email', 'inbound', 'mail', 'sendgrid'],
      purpose_description: 'Starts workflow when an inbound email arrives',
    },
    outputs: providerOutputSchema(),
    configSchema: {
      type: 'object',
      properties: {
        inboundAddress: { type: 'string', title: 'Inbound Address' },
        credentialRef: { type: 'string', default: 'default', title: 'Credential Reference' },
      },
      required: ['inboundAddress'],
    },
  }
);

export const triggerSmsTwilioManifest = baseManifest(
  'trigger.sms.twilio',
  'Twilio SMS',
  'trigger',
  {
    description: 'Receives inbound SMS messages via Twilio',
    ai_hints: {
      natural_language_keywords: ['sms', 'text', 'twilio', 'message'],
      purpose_description: 'Starts workflow when an SMS is received',
    },
    outputs: providerOutputSchema(),
    configSchema: {
      type: 'object',
      properties: {
        phoneNumber: { type: 'string', title: 'Phone Number' },
        credentialRef: { type: 'string', default: 'default', title: 'Credential Reference' },
      },
      required: ['phoneNumber'],
    },
  }
);

export const triggerVoiceTwilioManifest = baseManifest(
  'trigger.voice.twilio',
  'Twilio Voice',
  'trigger',
  {
    description: 'Handles inbound voice calls via Twilio',
    ai_hints: {
      natural_language_keywords: ['voice', 'call', 'phone', 'twilio', 'receptionist'],
      purpose_description: 'Starts workflow on inbound phone calls',
    },
    outputs: providerOutputSchema(),
    configSchema: {
      type: 'object',
      properties: {
        phoneNumber: { type: 'string', title: 'Phone Number' },
        credentialRef: { type: 'string', default: 'default', title: 'Credential Reference' },
        greetingText: {
          type: 'string',
          default: 'Welcome. How can we help you today?',
          title: 'Greeting Text',
        },
        systemGreeting: {
          type: 'string',
          title: 'System Greeting (receptionist mode)',
        },
        conversationMode: {
          type: 'string',
          enum: ['single_turn', 'receptionist'],
          default: 'single_turn',
          title: 'Conversation Mode',
        },
        maxTurns: { type: 'number', default: 12, title: 'Max Turns' },
        gatherTimeoutSec: { type: 'number', default: 5, title: 'Gather Timeout (seconds)' },
        voiceRespondNodeId: { type: 'string', title: 'Voice Respond Node ID' },
      },
      required: ['phoneNumber'],
    },
  }
);

export const triggerWhatsappManifest = baseManifest(
  'trigger.whatsapp',
  'WhatsApp',
  'trigger',
  {
    description: 'Receives inbound WhatsApp messages via Meta Cloud API or WhatsApp Web (QR login)',
    ai_hints: {
      natural_language_keywords: ['whatsapp', 'message', 'chat', 'qr'],
      purpose_description: 'Starts workflow when a WhatsApp message arrives',
    },
    outputs: providerOutputSchema(),
    configSchema: {
      type: 'object',
      properties: {
        connectionMode: {
          type: 'string',
          enum: ['meta', 'web'],
          default: 'meta',
          title: 'Connection Mode',
        },
        phoneNumberId: { type: 'string', title: 'Phone Number ID (Meta Cloud API)' },
        credentialRef: { type: 'string', default: 'default', title: 'Credential Reference' },
        verifyToken: { type: 'string', default: 'default', title: 'Webhook Verify Token' },
      },
    },
  }
);

export const triggerChatManifest = baseManifest('trigger.chat', 'Chat Trigger', 'trigger', {
  description: 'Receives chat messages and passes text to agent nodes via body_text',
  ai_hints: {
    natural_language_keywords: ['chat', 'message', 'conversation', 'agent', 'text'],
    purpose_description:
      'Starts workflow when a chat message is sent. Connect to ai_agent.tools with promptSource fromInput.',
  },
  outputs: providerOutputSchema(),
  configSchema: {
    type: 'object',
    properties: {
      welcomeMessage: {
        type: 'string',
        default: 'Hello! How can I help you today?',
        title: 'Welcome Message',
        description: 'Optional greeting shown in chat UIs',
      },
      defaultUserId: {
        type: 'string',
        default: 'user',
        title: 'Default User ID',
        description: 'User identifier attached to inbound messages',
      },
    },
  },
});

export const actionAggregateManifest = baseManifest(
  'action.aggregate',
  'Aggregate Results',
  'action',
  {
    description: 'Combines outputs from parallel branches',
    inputs: {
      properties: {
        notify_result: { type: 'object' },
        log_result: { type: 'object' },
      },
    },
    outputs: {
      properties: { combined: { type: 'object' } },
    },
  }
);

export { buildTransformOutput } from '@flowforge/contracts';

export function coerceOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Flatten nested webhook body fields so downstream tokens like `output.customer_name` resolve. */
export function buildWebhookTriggerOutput(
  inputContext: Record<string, unknown>,
  webhookMeta: Record<string, unknown>
): Record<string, unknown> {
  const rawBody = inputContext.body;
  const bodyFields =
    rawBody !== undefined && rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const bodyText =
    typeof inputContext.body_text === 'string'
      ? inputContext.body_text
      : typeof bodyFields.body === 'string'
        ? bodyFields.body
        : typeof rawBody === 'string'
          ? rawBody
          : '';

  const from = String(inputContext.from ?? bodyFields.from ?? '');
  const to = String(inputContext.to ?? bodyFields.to ?? '');
  const providerEventId = String(
    inputContext.provider_event_id ?? bodyFields.provider_event_id ?? ''
  );

  const normalizedBody =
    rawBody !== undefined && rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? {
          ...(rawBody as Record<string, unknown>),
          ...(bodyText && bodyFields.body === undefined ? { body: bodyText } : {}),
          ...(from && bodyFields.from === undefined ? { from } : {}),
          ...(to && bodyFields.to === undefined ? { to } : {}),
          ...(providerEventId && bodyFields.provider_event_id === undefined
            ? { provider_event_id: providerEventId }
            : {}),
        }
      : bodyText || from || to || providerEventId
        ? {
            from,
            to,
            body: bodyText,
            provider_event_id: providerEventId,
            channel: inputContext.channel ?? bodyFields.channel,
            provider: inputContext.provider ?? bodyFields.provider,
          }
        : rawBody ?? inputContext;

  return {
    ...bodyFields,
    ...inputContext,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(bodyText ? { body_text: bodyText } : {}),
    ...(providerEventId ? { provider_event_id: providerEventId } : {}),
    headers: inputContext.headers ?? {},
    query: inputContext.query ?? {},
    body: normalizedBody,
    ...webhookMeta,
    _trigger: true,
  };
}

export function buildChatTriggerOutput(
  message: string,
  options?: { sessionId?: string; userId?: string }
): Record<string, unknown> {
  const sessionId = options?.sessionId?.trim() || `chat-${Date.now()}`;
  const userId = options?.userId?.trim() || 'user';
  const text = message.trim();

  return buildWebhookTriggerOutput(
    {
      body_text: text,
      from: userId,
      provider_event_id: sessionId,
      body: {
        body: text,
        from: userId,
        channel: 'chat',
        provider: 'chat',
        provider_event_id: sessionId,
      },
    },
    {
      _ingress: { channel: 'chat', provider: 'trigger.chat' },
    }
  );
}

export const triggerWebhookHandler: PluginHandler = async (input) => {
  const config = input.config ?? {};
  const method = String(config.method ?? 'POST');
  const path = String(config.path ?? input.nodeId);
  const headers = (config.headers as Record<string, unknown>) ?? {};

  return {
    status: 'success',
    output: buildWebhookTriggerOutput(input.inputContext, {
      headers: { ...headers, ...(input.inputContext.headers as Record<string, unknown> | undefined) },
      _webhook: {
        method,
        path,
        customBaseUrl: config.customBaseUrl,
        authentication: config.authentication ?? 'none',
        responseMode: config.responseMode ?? 'immediate',
        configuredHeaders: headers,
      },
    }),
  };
};

const providerTriggerHandler: PluginHandler = async (input) => ({
  status: 'success',
  output: buildWebhookTriggerOutput(input.inputContext, {
    _ingress: {
      channel: input.nodeType.includes('chat')
        ? 'chat'
        : input.nodeType.includes('voice')
          ? 'voice'
          : input.nodeType.includes('whatsapp')
            ? 'whatsapp'
            : input.nodeType.includes('email')
              ? 'email'
              : 'sms',
      provider: input.nodeType,
    },
  }),
});

export const triggerChatHandler: PluginHandler = async (input) => {
  const message = String(
    input.inputContext.body_text ??
      input.inputContext.message ??
      (input.inputContext.body as Record<string, unknown> | undefined)?.body ??
      ''
  ).trim();
  const sessionId = String(
    input.inputContext.provider_event_id ??
      input.inputContext.sessionId ??
      `chat-${input.runId}`
  );
  const userId = String(
    input.inputContext.from ?? input.inputContext.userId ?? input.config?.defaultUserId ?? 'user'
  );

  return {
    status: 'success',
    output: buildChatTriggerOutput(message || 'Hello', { sessionId, userId }),
  };
};

export const triggerSmsTwilioHandler = providerTriggerHandler;
export const triggerVoiceTwilioHandler = providerTriggerHandler;
export const triggerWhatsappHandler = providerTriggerHandler;
export const triggerEmailInboundHandler = providerTriggerHandler;

export const actionTransformHandler: PluginHandler = async (input) => ({
  status: 'success',
  output: buildTransformOutput(input.inputContext, input.config),
});

export const actionNotifyHandler: PluginHandler = async (input, ctx) => {
  const message = String(input.inputContext.message ?? '');
  ctx.log.info('Notification sent', { message });
  return {
    status: 'success',
    output: { sent: true, message },
  };
};

export const actionValidateHandler: PluginHandler = async (input) => {
  const amount = Number(input.inputContext.amount);
  if (Number.isNaN(amount) || amount < 0) {
    return {
      status: 'error',
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Invalid amount',
        retryable: false,
      },
    };
  }
  return {
    status: 'success',
    output: { order_id: `ORD-${Math.abs(amount)}`, valid: true },
  };
};

export const actionValidateBookingManifest = baseManifest(
  'action.validate.booking',
  'Validate Booking',
  'action',
  {
    description: 'Validates restaurant booking fields collected during a voice or widget flow',
    ai_hints: {
      natural_language_keywords: ['booking', 'validate', 'reservation', 'party', 'restaurant'],
      purpose_description:
        'Checks party size, date/time, and customer name before confirming. Call when all required fields are collected. Do not ask if the caller needs anything else until this returns valid:true.',
    },
    inputs: {
      properties: {
        party_size: { type: 'number' },
        datetime: { type: 'string' },
        customer_name: { type: 'string' },
        phone: { type: 'string' },
      },
    },
    outputs: {
      properties: {
        valid: { type: 'boolean' },
        errors: { type: 'array' },
        bookingDraft: { type: 'object' },
      },
    },
    agentCapabilities: { toolCapable: true },
  }
);

export const actionValidateBookingHandler: PluginHandler = async (input) => {
  const errors: string[] = [];
  const partySize = coerceOptionalNumber(input.inputContext.party_size);
  const datetime = String(input.inputContext.datetime ?? input.inputContext.date ?? '').trim();
  const customerName = String(input.inputContext.customer_name ?? input.inputContext.name ?? '').trim();
  const phone = String(input.inputContext.phone ?? input.inputContext.from ?? '').trim();

  if (partySize === undefined || partySize < 1 || partySize > 20) {
    errors.push('party_size must be between 1 and 20');
  }
  if (!datetime) errors.push('datetime is required');
  if (!customerName) errors.push('customer_name is required');

  const bookingDraft = {
    party_size: partySize,
    datetime,
    customer_name: customerName,
    phone,
  };

  if (errors.length > 0) {
    return {
      status: 'success',
      output: { valid: false, errors, bookingDraft },
    };
  }

  return {
    status: 'success',
    output: { valid: true, errors: [], bookingDraft },
  };
};

export const actionBookingConfirmManifest = baseManifest(
  'action.booking.confirm',
  'Confirm Booking',
  'action',
  {
    description: 'Confirms a validated restaurant booking and ends the voice call when appropriate',
    ai_hints: {
      natural_language_keywords: ['confirm', 'booking', 'reservation'],
      purpose_description:
        'Finalizes a validated booking. Returns confirmed:true and endCall:true — follow with Voice Speak (endCall:true) to hang up.',
    },
    inputs: {
      properties: {
        bookingDraft: { type: 'object' },
        valid: { type: 'boolean' },
      },
    },
    outputs: {
      properties: {
        confirmed: { type: 'boolean' },
        confirmationId: { type: 'string' },
        endCall: { type: 'boolean' },
        booking: { type: 'object' },
      },
    },
    agentCapabilities: { toolCapable: true },
  }
);

export const actionBookingConfirmHandler: PluginHandler = async (input) => {
  const valid = Boolean(input.inputContext.valid);
  const draft = (input.inputContext.bookingDraft ?? input.inputContext) as Record<string, unknown>;
  if (!valid) {
    return {
      status: 'success',
      output: {
        confirmed: false,
        confirmationId: null,
        endCall: false,
        booking: draft,
      },
    };
  }

  const confirmationId = `BK-${Date.now().toString(36).toUpperCase()}`;
  return {
    status: 'success',
    output: {
      confirmed: true,
      confirmationId,
      endCall: true,
      booking: draft,
    },
  };
};

export const actionRestaurantNotifyManifest = baseManifest(
  'action.restaurant.notify',
  'Notify Restaurant Staff',
  'action',
  {
    description: 'Notifies restaurant staff about a new booking',
    ai_hints: {
      natural_language_keywords: ['notify', 'staff', 'restaurant', 'alert'],
      purpose_description: 'Sends a staff notification for a confirmed booking',
    },
    inputs: {
      properties: {
        booking: { type: 'object' },
        confirmationId: { type: 'string' },
        message: { type: 'string' },
      },
    },
    outputs: {
      properties: {
        sent: { type: 'boolean' },
        message: { type: 'string' },
      },
    },
    agentCapabilities: { toolCapable: true },
  }
);

export const actionRestaurantNotifyHandler: PluginHandler = async (input, ctx) => {
  const booking = input.inputContext.booking as Record<string, unknown> | undefined;
  const confirmationId = String(input.inputContext.confirmationId ?? '');
  const message =
    String(input.inputContext.message ?? '').trim() ||
    `New booking ${confirmationId}: ${JSON.stringify(booking ?? {})}`;
  ctx.log.info('Restaurant staff notification', { message });
  return {
    status: 'success',
    output: { sent: true, message },
  };
};

export const actionCallLogManifest = baseManifest(
  'action.call.log',
  'Call Log',
  'action',
  {
    description: 'Freeform call notes for the current caller session — append, list, update, delete',
    ai_hints: {
      natural_language_keywords: [
        'call log',
        'note',
        'remember',
        'customer',
        'collected',
        'conversation',
        'record',
      ],
      purpose_description:
        'Manage caller notes for this call session. Use append once per new fact (e.g. "Party of 4", "Name is Alice"). Never append the same note twice — duplicates are rejected. Use list to review notes. After saving notes on a voice call, call Voice Speak to reply to the caller.',
    },
    inputs: {
      properties: {
        operation: {
          type: 'string',
          title: 'Operation',
          description: 'append, list, update, delete, or clear',
        },
        note: {
          type: 'string',
          title: 'Note',
          description: 'Freeform note text (required for append/update)',
        },
        noteId: {
          type: 'string',
          title: 'Note ID',
          description: 'Required for update/delete',
        },
      },
      required: ['operation'],
    },
    outputs: {
      properties: {
        operation: { type: 'string' },
        saved: { type: 'boolean' },
        deleted: { type: 'boolean' },
        cleared: { type: 'boolean' },
        notes: { type: 'array' },
        summary: { type: 'string' },
        count: { type: 'number' },
      },
    },
    agentCapabilities: { toolCapable: true },
  }
);

export const actionCallLogHandler: PluginHandler = async (input) => {
  const sessionKey = String(input.inputContext._sessionKey ?? '').trim();
  if (!sessionKey) {
    return {
      status: 'error',
      error: {
        code: 'CALL_LOG_NO_SESSION',
        message: 'Call log requires an active agent session',
        retryable: false,
      },
    };
  }

  try {
    const result = await executeCallLogOperation(sharedCallLogStore, sessionKey, {
      operation: String(input.inputContext.operation ?? 'append'),
      note: input.inputContext.note !== undefined ? String(input.inputContext.note) : undefined,
      noteId: input.inputContext.noteId !== undefined ? String(input.inputContext.noteId) : undefined,
      field: input.inputContext.field !== undefined ? String(input.inputContext.field) : undefined,
      value: input.inputContext.value !== undefined ? String(input.inputContext.value) : undefined,
    });
    const op = String(input.inputContext.operation ?? 'append').toLowerCase();
    if (op === 'append' || op === 'save' || op === 'add' || op === 'update') {
      console.info('[call-log]', op, {
        sessionKey,
        count: result.count,
        notePreview: result.notes.at(-1)?.text?.slice(0, 120),
      });
    }
    return { status: 'success', output: result as unknown as Record<string, unknown> };
  } catch (err) {
    return {
      status: 'error',
      error: {
        code: 'CALL_LOG_OPERATION_FAILED',
        message: err instanceof Error ? err.message : String(err),
        retryable: false,
      },
    };
  }
};

export const actionVoiceSpeakManifest = baseManifest(
  'action.voice.speak',
  'Voice Speak',
  'action',
  {
    description: 'Agent tool that returns a spoken reply for live voice calls',
    ai_hints: {
      natural_language_keywords: ['speak', 'voice', 'caller', 'twilio', 'reply', 'say'],
      purpose_description:
        'Send a spoken reply to the caller. Call every turn. Set endCall:true after booking is confirmed, the caller says goodbye, or the conversation is complete. Do not ask "anything else" until validate booking returns valid:true.',
    },
    inputs: {
      properties: {
        message: { type: 'string', title: 'Message to speak' },
        endCall: { type: 'boolean', title: 'End call after speaking' },
      },
      required: ['message'],
    },
    outputs: {
      properties: {
        speakText: { type: 'string' },
        endCall: { type: 'boolean' },
        channel: { type: 'string' },
        delivered: { type: 'boolean' },
      },
    },
    agentCapabilities: { toolCapable: true, channelDelivery: 'voice' },
  }
);

export const actionVoiceSpeakHandler: PluginHandler = async (input) => {
  const message = String(input.inputContext.message ?? input.inputContext.text ?? '').trim();
  const speakText = message.slice(0, 1200);
  if (!speakText) {
    return {
      status: 'error',
      error: {
        code: 'VOICE_SPEAK_EMPTY',
        message: 'Voice Speak requires a non-empty message',
        retryable: false,
      },
    };
  }
  return {
    status: 'success',
    output: {
      speakText,
      endCall: Boolean(input.inputContext.endCall),
      channel: 'voice',
      delivered: true,
    },
  };
};

export const actionWhatsappReplyManifest = baseManifest(
  'action.whatsapp.reply',
  'WhatsApp Reply',
  'action',
  {
    description: 'Agent tool that sends a WhatsApp text reply to the inbound sender',
    ai_hints: {
      natural_language_keywords: ['whatsapp', 'reply', 'message', 'chat', 'respond'],
      purpose_description:
        'Send a WhatsApp message back to the user. Call every turn when responding on WhatsApp. Keep replies concise and conversational.',
    },
    inputs: {
      properties: {
        message: { type: 'string', title: 'Reply message' },
      },
      required: ['message'],
    },
    outputs: {
      properties: {
        messageText: { type: 'string' },
        channel: { type: 'string' },
        delivered: { type: 'boolean' },
      },
    },
    agentCapabilities: { toolCapable: true, channelDelivery: 'whatsapp' },
  }
);

export const actionWhatsappReplyHandler: PluginHandler = async (input) => {
  const message = String(input.inputContext.message ?? input.inputContext.text ?? '').trim();
  const messageText = message.slice(0, 4096);
  if (!messageText) {
    return {
      status: 'error',
      error: {
        code: 'WHATSAPP_REPLY_EMPTY',
        message: 'WhatsApp Reply requires a non-empty message',
        retryable: false,
      },
    };
  }
  return {
    status: 'success',
    output: {
      messageText,
      channel: 'whatsapp',
      delivered: false,
    },
  };
};

export const actionVoiceRespondManifest = baseManifest(
  'action.voice.respond',
  'Voice Respond',
  'action',
  {
    description: 'Formats spoken Twilio voice replies for conversational receptionist loops',
    ai_hints: {
      natural_language_keywords: ['voice', 'speak', 'twilio', 'reply'],
      purpose_description: 'Returns speakText and endCall for the voice ingress loop',
    },
    inputs: {
      properties: {
        text: { type: 'string' },
        endCall: { type: 'boolean' },
        toolCalls: { type: 'array' },
      },
    },
    outputs: {
      properties: {
        speakText: { type: 'string' },
        endCall: { type: 'boolean' },
      },
    },
  }
);

export const actionVoiceRespondHandler: PluginHandler = async (input) => {
  const text = String(input.inputContext.text ?? input.inputContext.message ?? '').trim();
  let endCall = Boolean(input.inputContext.endCall);
  const toolCalls = input.inputContext.toolCalls;
  if (Array.isArray(toolCalls)) {
    for (const call of toolCalls) {
      const output = (call as { output?: Record<string, unknown> })?.output;
      if (output?.endCall || output?.confirmed) {
        endCall = true;
        break;
      }
    }
  }
  const speakText = text.slice(0, 1200) || 'One moment please.';
  return {
    status: 'success',
    output: { speakText, endCall },
  };
};

export const actionLogHandler: PluginHandler = async (input, ctx) => {
  ctx.log.info('Log entry', { data: input.inputContext.data });
  return { status: 'success', output: { logged: true } };
};

export const actionAggregateHandler: PluginHandler = async (input) => ({
  status: 'success',
  output: {
    combined: {
      notify: input.inputContext.notify_result,
      log: input.inputContext.log_result,
    },
  },
});

export const aiAgentToolsManifest = baseManifest('ai_agent.tools', 'Tools Agent', 'ai_agent', {
  description: 'AI agent that selects and invokes attached tools via a chat model',
  ai_hints: {
    natural_language_keywords: ['agent', 'ai', 'tools', 'assistant', 'llm'],
    purpose_description: 'Runs a tool-calling AI agent with attached model, memory, and tools',
  },
  agentCapabilities: {
    role: 'orchestrator',
    acceptsAttachments: ['chatModel', 'memory', 'tool'],
  },
  inputs: {
    properties: {
      prompt: { type: 'string' },
      message: { type: 'string' },
      body: { type: 'object' },
    },
  },
  outputs: {
    properties: {
      text: { type: 'string' },
      sessionId: { type: 'string' },
      toolCalls: { type: 'array' },
      iterations: { type: 'number' },
    },
  },
  configSchema: {
    type: 'object',
    properties: {
      promptSource: { type: 'string', enum: ['define', 'fromInput'], default: 'define', title: 'Prompt Source' },
      prompt: { type: 'string', title: 'Prompt', default: '' },
      systemMessage: { type: 'string', title: 'System Message', default: '' },
      sessionId: { type: 'string', title: 'Session ID', default: '' },
      maxIterations: { type: 'number', default: 10, title: 'Max Iterations' },
      autofillToolConfig: { type: 'boolean', default: true, title: 'Autofill Tool Config' },
      requireStructuredOutput: { type: 'boolean', default: false, title: 'Require Structured Output' },
    },
  },
  runtime: { isolation: 'inline', timeoutMs: 120000 },
});

export const aiModelGeminiManifest = baseManifest('ai_model.gemini', 'Google Gemini Chat Model', 'utility', {
  description: 'Gemini chat model for AI agents',
  ai_hints: {
    natural_language_keywords: ['gemini', 'google', 'chat model', 'llm'],
    purpose_description: 'Provides Gemini as the chat model for agents',
  },
  auth: {
    type: 'api_key',
  },
  agentCapabilities: { role: 'chatModel', attachmentPort: 'chatModel' },
  inputs: { properties: {} },
  outputs: { properties: { text: { type: 'string' } } },
  configSchema: {
    type: 'object',
    properties: {
      credentialRef: { type: 'string', default: 'default', title: 'Credential Reference', 'x-forgeflow-agentFill': false },
      model: { type: 'string', default: 'gemini-2.5-flash', title: 'Model' },
      temperature: { type: 'number', default: 0.2, title: 'Temperature' },
    },
  },
});

export const aiMemoryWindowManifest = baseManifest('ai_memory.window', 'Window Memory', 'utility', {
  description: 'Simple sliding window conversation memory for agents',
  ai_hints: {
    natural_language_keywords: ['memory', 'window', 'conversation', 'history'],
    purpose_description: 'Stores recent agent conversation turns keyed by session',
  },
  agentCapabilities: { role: 'memory', attachmentPort: 'memory' },
  inputs: { properties: {} },
  outputs: { properties: { messages: { type: 'array' } } },
  configSchema: {
    type: 'object',
    properties: {
      windowSize: { type: 'number', default: 10, title: 'Window Size (message pairs)' },
    },
  },
});

export const builtinPlugins = [
  { manifest: triggerWebhookManifest, handler: triggerWebhookHandler },
  { manifest: triggerSmsTwilioManifest, handler: triggerSmsTwilioHandler },
  { manifest: triggerVoiceTwilioManifest, handler: triggerVoiceTwilioHandler },
  { manifest: triggerWhatsappManifest, handler: triggerWhatsappHandler },
  { manifest: triggerEmailInboundManifest, handler: triggerEmailInboundHandler },
  { manifest: triggerGmailInboundManifest, handler: triggerGmailInboundHandler },
  { manifest: triggerGoogleSheetsManifest, handler: triggerGoogleSheetsHandler },
  { manifest: triggerChatManifest, handler: triggerChatHandler },
  { manifest: actionTransformManifest, handler: actionTransformHandler },
  { manifest: actionNotifyManifest, handler: actionNotifyHandler },
  { manifest: actionValidateManifest, handler: actionValidateHandler },
  { manifest: actionValidateBookingManifest, handler: actionValidateBookingHandler },
  { manifest: actionBookingConfirmManifest, handler: actionBookingConfirmHandler },
  { manifest: actionRestaurantNotifyManifest, handler: actionRestaurantNotifyHandler },
  { manifest: actionCallLogManifest, handler: actionCallLogHandler },
  { manifest: actionVoiceSpeakManifest, handler: actionVoiceSpeakHandler },
  { manifest: actionWhatsappReplyManifest, handler: actionWhatsappReplyHandler },
  { manifest: actionVoiceRespondManifest, handler: actionVoiceRespondHandler },
  { manifest: actionLogManifest, handler: actionLogHandler },
  { manifest: actionGmailSendManifest, handler: actionGmailSendHandler },
  { manifest: actionGoogleSheetsManifest, handler: actionGoogleSheetsHandler },
  { manifest: actionAggregateManifest, handler: actionAggregateHandler },
  { manifest: aiAgentToolsManifest, handler: aiAgentToolsHandler },
  { manifest: aiModelGeminiManifest, handler: aiModelGeminiHandler },
  { manifest: aiMemoryWindowManifest, handler: aiMemoryWindowHandler },
] as const;

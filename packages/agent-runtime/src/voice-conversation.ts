import type { WorkflowScript } from '@flowforge/contracts';

export const BOOKING_REQUIRED_FIELDS = ['party_size', 'datetime', 'customer_name'] as const;
export type BookingRequiredField = (typeof BOOKING_REQUIRED_FIELDS)[number];

export interface ExtractedBookingFacts {
  partySize?: string;
  datetime?: string;
  customerName?: string;
}

export interface BookingCollectionState {
  hasPartySize: boolean;
  hasDatetime: boolean;
  hasCustomerName: boolean;
  missingFields: BookingRequiredField[];
  readyToValidate: boolean;
}

export function agentHasToolType(
  script: WorkflowScript,
  toolNodeIds: string[],
  nodeType: string
): boolean {
  return toolNodeIds.some((id) => script.nodes.find((n) => n.id === id)?.type === nodeType);
}

function scanBookingSignals(text: string): {
  hasPartySize: boolean;
  hasDatetime: boolean;
  hasCustomerName: boolean;
} {
  const normalized = text.toLowerCase();

  const hasPartySize =
    /\bparty\s*(?:size|of)\s*[:\s]*\d+\b/.test(normalized) ||
    /\b\d+\s*(?:people|guests|persons|diners|covers)\b/.test(normalized) ||
    /\b(?:for|table\s*for)\s*\d+\b/.test(normalized) ||
    /\bparty_size\s*[:=]\s*\d+/i.test(text);

  const hasDatetime =
    /\b\d{1,2}(:\d{2})?\s*(?:am|pm)\b/.test(normalized) ||
    /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/.test(normalized) ||
    /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(normalized) ||
    /\b(?:today|tomorrow|tonight|this evening|next week)\b/.test(normalized) ||
    /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(
      normalized
    ) ||
    /\bdatetime\s*[:=]/i.test(text) ||
    /\bat\s+\d{1,2}/.test(normalized);

  const hasCustomerName =
    /\b(?:name\s*(?:is|:)|under\s+(?:the\s+)?name\s+|customer_name\s*[:=]|reserved\s+(?:for|under)\s+)[A-Za-z]{2,}/i.test(
      text
    ) ||
    /\b(?:i\s*'?m|this\s+is|my\s+name\s+is)\s+[A-Za-z]{2,}/i.test(text);

  return { hasPartySize, hasDatetime, hasCustomerName };
}

export function extractBookingFactsFromText(text: string): ExtractedBookingFacts {
  const facts: ExtractedBookingFacts = {};

  const partyMatch =
    text.match(/\b(?:for|party\s*of|table\s*for)\s*(\d+)\s*(?:people|guests|persons|diners|covers)?\b/i) ??
    text.match(/\b(\d+)\s*(?:people|guests|persons|diners|covers)\b/i);
  if (partyMatch?.[1]) {
    facts.partySize = partyMatch[1];
  }

  const datetimeMatch =
    text.match(
      /\b(?:(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)(?:\s+(?:today|tomorrow|tonight|this evening))?|(?:today|tomorrow|tonight|this evening)\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm))?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm))?)\b/i
    ) ??
    text.match(
      /\b(?:today|tomorrow|tonight|this evening|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i
    );
  if (datetimeMatch?.[0]) {
    facts.datetime = datetimeMatch[0].trim().replace(/^at\s+/i, '');
  }

  const nameMatch =
    text.match(
      /\b(?:my name is|this is|i\s*'?m|under the name(?:\s+of)?|name is|reserved for|book(?:ing)? under)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)/i
    ) ?? text.match(/\bcustomer_name\s*[:=]\s*([A-Za-z]+(?:\s+[A-Za-z]+)?)/i);
  if (nameMatch?.[1]) {
    facts.customerName = nameMatch[1].trim();
  }

  return facts;
}

export function noteAddsNewBookingField(noteText: string, existingSummary: string): boolean {
  const before = analyzeBookingCollectionState(existingSummary, '');
  const after = analyzeBookingCollectionState(existingSummary, noteText);
  return (
    (after.hasPartySize && !before.hasPartySize) ||
    (after.hasDatetime && !before.hasDatetime) ||
    (after.hasCustomerName && !before.hasCustomerName)
  );
}

export function buildAutoBookingNotes(utterance: string, existingSummary: string): string[] {
  const extracted = extractBookingFactsFromText(utterance);
  const existing = analyzeBookingCollectionState(existingSummary, '');
  const notes: string[] = [];

  if (!existing.hasPartySize && extracted.partySize) {
    notes.push(`Party size: ${extracted.partySize}`);
  }
  if (!existing.hasDatetime && extracted.datetime) {
    notes.push(`Date/time: ${extracted.datetime}`);
  }
  if (!existing.hasCustomerName && extracted.customerName) {
    notes.push(`Customer name: ${extracted.customerName}`);
  }

  return notes;
}

export function analyzeBookingCollectionState(
  callLogSummary: string,
  currentPrompt: string
): BookingCollectionState {
  const corpus = [callLogSummary, currentPrompt].filter(Boolean).join('\n');
  const signals = scanBookingSignals(corpus);

  const missingFields = BOOKING_REQUIRED_FIELDS.filter((field) => {
    if (field === 'party_size') return !signals.hasPartySize;
    if (field === 'datetime') return !signals.hasDatetime;
    return !signals.hasCustomerName;
  });

  return {
    hasPartySize: signals.hasPartySize,
    hasDatetime: signals.hasDatetime,
    hasCustomerName: signals.hasCustomerName,
    missingFields,
    readyToValidate: missingFields.length === 0,
  };
}

export function buildNextBookingQuestion(state: BookingCollectionState): string {
  const next = state.missingFields[0];
  switch (next) {
    case 'party_size':
      return 'Great, I can help with that reservation. How many people will be dining?';
    case 'datetime':
      return 'What date and time would you like the reservation?';
    case 'customer_name':
      return 'May I have a name for the reservation, please?';
    default:
      return 'How many people will be dining, and what date and time works for you?';
  }
}

export function buildMissingFieldsPrompt(state: BookingCollectionState): string {
  if (state.readyToValidate) {
    return 'All required booking fields appear collected. Call validate booking next. Only after valid:true may you ask if the caller needs anything else.';
  }

  const next = state.missingFields[0] ?? 'party_size';
  const askByField: Record<BookingRequiredField, string> = {
    party_size: 'Ask how many people the reservation is for.',
    datetime: 'Ask what date and time they would like.',
    customer_name: 'Ask for the name on the reservation.',
  };

  return [
    `Booking intake status — still missing: ${state.missingFields.join(', ')}.`,
    `${askByField[next]}`,
    'Caller intent alone (e.g. "I want a reservation") is NOT enough — you must collect party size, date/time, and name.',
    'Your Voice Speak reply MUST ask for the next missing detail.',
    'Forbidden until all required fields are collected: "anything else I can help you with", "is there anything else", or ending the call.',
  ].join(' ');
}

const PREMATURE_CLOSE_PATTERN =
  /anything\s+else|can i help you with anything|else i can help|that noted.*help you/i;

export function isPrematureBookingCloseMessage(message: string): boolean {
  return PREMATURE_CLOSE_PATTERN.test(message.trim());
}

export function sanitizeVoiceSpeakForBooking(
  message: string,
  state: BookingCollectionState
): string {
  const trimmed = message.trim();
  if (!trimmed) return buildNextBookingQuestion(state);
  if (state.readyToValidate) return trimmed;
  if (isPrematureBookingCloseMessage(trimmed)) {
    return buildNextBookingQuestion(state);
  }
  return trimmed;
}

export function buildBookingCompletionGuidance(options: {
  hasValidateBooking: boolean;
  hasConfirmBooking: boolean;
  hasVoiceSpeak: boolean;
}): string | null {
  if (!options.hasValidateBooking || !options.hasVoiceSpeak) return null;

  const lines = [
    'Booking completion rules:',
    `- Required before closing: ${BOOKING_REQUIRED_FIELDS.join(', ')} (phone optional).`,
    '- Review call log notes first; ask only for fields that are still missing.',
    '- Call validate booking when you believe all required fields are collected.',
    '- Do NOT ask "Is there anything else I can help you with?" until validate booking returns valid:true.',
  ];

  if (options.hasConfirmBooking) {
    lines.push(
      '- After validate booking is valid, call confirm booking, then Voice Speak a short confirmation with endCall:true to end the call.',
      '- Once booking is confirmed, do not continue the conversation — end the call.'
    );
  } else {
    lines.push(
      '- When validate booking is valid and the caller is done, Voice Speak a closing thank-you with endCall:true.'
    );
  }

  lines.push(
    '- If the caller clearly says goodbye or cancels before booking is complete, Voice Speak a polite goodbye with endCall:true.'
  );

  return lines.join('\n');
}

export function buildIncompleteBookingFallback(state: BookingCollectionState): string {
  return buildNextBookingQuestion(state);
}

export interface ToolTraceEntry {
  output?: Record<string, unknown>;
}

export function shouldForceVoiceEndCall(toolCallTrace: ToolTraceEntry[]): boolean {
  return toolCallTrace.some((call) => {
    const output = call.output;
    if (!output) return false;
    return output.confirmed === true || output.endCall === true;
  });
}

export function applyVoiceEndCallFlag(
  output: Record<string, unknown> | undefined,
  forceEndCall: boolean
): Record<string, unknown> | undefined {
  if (!output || !forceEndCall) return output;
  return { ...output, endCall: true };
}

export function applyVoiceSpeakBookingGuard(
  output: Record<string, unknown> | undefined,
  state: BookingCollectionState,
  forceEndCall: boolean
): Record<string, unknown> | undefined {
  if (!output) return output;
  const speakText = String(output.speakText ?? output.message ?? '').trim();
  const sanitized = speakText
    ? sanitizeVoiceSpeakForBooking(speakText, state)
    : buildNextBookingQuestion(state);

  let endCall = Boolean(output.endCall);
  if (forceEndCall) {
    endCall = true;
  } else if (!state.readyToValidate) {
    endCall = false;
  }

  return {
    ...output,
    speakText: sanitized,
    endCall,
  };
}

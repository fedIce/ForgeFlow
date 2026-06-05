export function buildVoiceGreetingTwiml(
  greetingText: string,
  gatherActionUrl?: string,
  gatherTimeoutSec = 5
): string {
  const text = greetingText.trim() || 'Thank you for calling. Please leave a message after the tone.';
  const action = gatherActionUrl ?? '/api/ingress/webhook/twilio/voice/gather';
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(text)}</Say>
  <Gather input="speech dtmf" timeout="${gatherTimeoutSec}" action="${escapeXml(action)}" method="POST">
    <Say>Please speak after the tone.</Say>
  </Gather>
</Response>`;
}

export function buildVoiceGatherAckTwiml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Thank you. We received your input and will follow up shortly.</Say>
</Response>`;
}

export function buildConversationalTwiml(input: {
  speakText: string;
  gatherUrl: string;
  endCall: boolean;
  gatherTimeoutSec?: number;
}): string {
  const text = sanitizeSpeakText(input.speakText);
  if (input.endCall) {
    return buildVoiceHangupTwiml(text);
  }
  const timeout = input.gatherTimeoutSec ?? 5;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(text)}</Say>
  <Gather input="speech dtmf" timeout="${timeout}" action="${escapeXml(input.gatherUrl)}" method="POST" />
</Response>`;
}

export function buildVoiceHangupTwiml(speakText: string): string {
  const text = sanitizeSpeakText(speakText);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(text)}</Say>
  <Hangup/>
</Response>`;
}

export function buildVoiceRepromptTwiml(gatherUrl: string, gatherTimeoutSec = 5): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Sorry, I did not catch that. Please try again.</Say>
  <Gather input="speech dtmf" timeout="${gatherTimeoutSec}" action="${escapeXml(gatherUrl)}" method="POST" />
</Response>`;
}

function sanitizeSpeakText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return 'One moment please.';
  return trimmed.slice(0, 1200);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

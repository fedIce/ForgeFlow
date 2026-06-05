export type VoiceConversationMode = 'single_turn' | 'receptionist';

export interface VoiceTriggerSettings {
  conversationMode: VoiceConversationMode;
  maxTurns: number;
  gatherTimeoutSec: number;
  voiceRespondNodeId?: string;
  greetingText: string;
}

export function parseVoiceTriggerSettings(config: Record<string, unknown>): VoiceTriggerSettings {
  const modeRaw = String(config.conversationMode ?? 'single_turn');
  const conversationMode: VoiceConversationMode =
    modeRaw === 'receptionist' ? 'receptionist' : 'single_turn';
  const maxTurns = Math.min(Math.max(Number(config.maxTurns ?? 12) || 12, 1), 30);
  const gatherTimeoutSec = Math.min(Math.max(Number(config.gatherTimeoutSec ?? 5) || 5, 3), 15);
  const voiceRespondNodeId = String(config.voiceRespondNodeId ?? '').trim() || undefined;
  const greetingText =
    String(config.systemGreeting ?? config.greetingText ?? '').trim() ||
    'Welcome. How can we help you today?';

  return {
    conversationMode,
    maxTurns,
    gatherTimeoutSec,
    voiceRespondNodeId,
    greetingText,
  };
}

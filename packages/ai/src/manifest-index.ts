import type { PluginManifest } from '@flowforge/plugin-sdk';

export interface ScoredManifest {
  manifest: PluginManifest;
  score: number;
  matchedKeywords: string[];
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'to', 'for', 'when', 'someone', 'me', 'my', 'then', 'also', 'with',
  'is', 'are', 'be', 'do', 'does', 'i', 'want', 'need', 'please', 'workflow', 'flow',
]);

export function tokenizePrompt(prompt: string): string[] {
  return prompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

export function scoreManifest(manifest: PluginManifest, tokens: string[]): ScoredManifest {
  const keywords = manifest.ai_hints.natural_language_keywords.map((k) => k.toLowerCase());
  const purposeWords = manifest.ai_hints.purpose_description
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);

  const matchedKeywords = new Set<string>();
  let score = 0;

  for (const token of tokens) {
    if (keywords.some((k) => k.includes(token) || token.includes(k))) {
      score += 3;
      matchedKeywords.add(token);
    }
    if (purposeWords.some((w) => w.includes(token) || token.includes(w))) {
      score += 1;
      matchedKeywords.add(token);
    }
    if (manifest.id.toLowerCase().includes(token)) {
      score += 2;
      matchedKeywords.add(token);
    }
    if (manifest.name.toLowerCase().includes(token)) {
      score += 2;
      matchedKeywords.add(token);
    }
  }

  return {
    manifest,
    score,
    matchedKeywords: [...matchedKeywords],
  };
}

export function rankManifests(manifests: PluginManifest[], prompt: string): ScoredManifest[] {
  const tokens = tokenizePrompt(prompt);
  return manifests
    .map((m) => scoreManifest(m, tokens))
    .sort((a, b) => b.score - a.score);
}

export function pickTrigger(manifests: PluginManifest[], prompt?: string): PluginManifest | null {
  const triggers = manifests.filter((m) => m.category === 'trigger');
  if (triggers.length === 0) return null;
  if (!prompt?.trim()) return triggers[0] ?? null;

  const lower = prompt.toLowerCase();
  const ranked = rankManifests(triggers, prompt);
  const sms = lower.includes('sms') || lower.includes('text message');
  const voice = lower.includes('voice') || lower.includes('phone call') || lower.includes('call');
  const whatsapp = lower.includes('whatsapp');
  const email = lower.includes('email') || lower.includes('mail');

  if (sms) return triggers.find((t) => t.id === 'trigger.sms.twilio') ?? ranked[0]?.manifest ?? triggers[0]!;
  if (voice) return triggers.find((t) => t.id === 'trigger.voice.twilio') ?? ranked[0]?.manifest ?? triggers[0]!;
  if (whatsapp) return triggers.find((t) => t.id === 'trigger.whatsapp') ?? ranked[0]?.manifest ?? triggers[0]!;
  if (email) return triggers.find((t) => t.id === 'trigger.email.inbound') ?? ranked[0]?.manifest ?? triggers[0]!;

  return ranked[0]?.manifest ?? triggers[0] ?? null;
}

export function pickActions(scored: ScoredManifest[], limit = 3): PluginManifest[] {
  const actions = scored.filter((s) => s.manifest.category === 'action' && s.score > 0);
  if (actions.length > 0) {
    return actions.slice(0, limit).map((s) => s.manifest);
  }
  return scored.filter((s) => s.manifest.category === 'action').slice(0, limit).map((s) => s.manifest);
}

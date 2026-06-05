import type { AgentRunConfig } from './loop.js';
import { containsUnresolvedTokens } from './resolve-tokens.js';

const RUN_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isEphemeralRunSessionId(sessionId: string): boolean {
  return RUN_ID_PATTERN.test(sessionId.trim());
}

function pushCandidate(candidates: string[], value: unknown): void {
  const normalized = String(value ?? '').trim();
  if (!normalized || containsUnresolvedTokens(normalized)) return;
  if (!candidates.includes(normalized)) candidates.push(normalized);
}

function readProviderEventId(record: Record<string, unknown> | undefined): string | undefined {
  if (!record) return undefined;
  for (const key of ['provider_event_id', 'callSid', 'CallSid', 'sessionId']) {
    const value = String(record[key] ?? '').trim();
    if (value && !containsUnresolvedTokens(value)) return value;
  }
  const body = record.body;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return readProviderEventId(body as Record<string, unknown>);
  }
  return undefined;
}

export function resolveAgentSessionId(input: {
  configSessionId?: unknown;
  inputContext: Record<string, unknown>;
  upstreamOutputs?: Record<string, unknown>;
  triggerNodeId?: string;
  runId: string;
}): string {
  const stableCandidates: string[] = [];
  const fallbackCandidates: string[] = [];

  pushCandidate(stableCandidates, input.configSessionId);
  pushCandidate(stableCandidates, readProviderEventId(input.inputContext));

  if (input.triggerNodeId) {
    const triggerOutput = input.upstreamOutputs?.[input.triggerNodeId];
    if (triggerOutput && typeof triggerOutput === 'object' && !Array.isArray(triggerOutput)) {
      pushCandidate(stableCandidates, readProviderEventId(triggerOutput as Record<string, unknown>));
    }
  }

  for (const output of Object.values(input.upstreamOutputs ?? {})) {
    if (!output || typeof output !== 'object' || Array.isArray(output)) continue;
    pushCandidate(stableCandidates, readProviderEventId(output as Record<string, unknown>));
  }

  for (const key of ['sessionId', 'provider_event_id']) {
    pushCandidate(fallbackCandidates, input.inputContext[key]);
  }

  for (const candidate of stableCandidates) {
    if (!isEphemeralRunSessionId(candidate)) return candidate;
  }

  for (const candidate of fallbackCandidates) {
    if (!isEphemeralRunSessionId(candidate)) return candidate;
  }

  if (stableCandidates[0]) return stableCandidates[0];
  if (fallbackCandidates[0]) return fallbackCandidates[0];

  return input.runId;
}

export function resolveAgentConfigSessionId(
  config: AgentRunConfig,
  inputContext: Record<string, unknown>,
  upstreamOutputs: Record<string, unknown> | undefined,
  triggerNodeId: string | undefined,
  runId: string
): AgentRunConfig {
  return {
    ...config,
    sessionId: resolveAgentSessionId({
      configSessionId: config.sessionId,
      inputContext,
      upstreamOutputs,
      triggerNodeId,
      runId,
    }),
  };
}

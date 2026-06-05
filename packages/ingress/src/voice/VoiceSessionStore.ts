export interface VoiceSession {
  callSid: string;
  tenantId: string;
  workflowId: string;
  entrypointNodeId: string;
  turnCount: number;
  maxTurns: number;
  gatherTimeoutSec: number;
  voiceRespondNodeId?: string;
  conversationMode: 'receptionist';
  createdAt: string;
}

export interface VoiceSessionStore {
  get(callSid: string): Promise<VoiceSession | null>;
  create(session: VoiceSession): Promise<void>;
  incrementTurn(callSid: string): Promise<VoiceSession | null>;
  delete(callSid: string): Promise<void>;
}

export class InMemoryVoiceSessionStore implements VoiceSessionStore {
  private readonly sessions = new Map<string, VoiceSession>();

  async get(callSid: string): Promise<VoiceSession | null> {
    return this.sessions.get(callSid) ?? null;
  }

  async create(session: VoiceSession): Promise<void> {
    this.sessions.set(session.callSid, session);
  }

  async incrementTurn(callSid: string): Promise<VoiceSession | null> {
    const session = this.sessions.get(callSid);
    if (!session) return null;
    session.turnCount += 1;
    this.sessions.set(callSid, session);
    return session;
  }

  async delete(callSid: string): Promise<void> {
    this.sessions.delete(callSid);
  }
}

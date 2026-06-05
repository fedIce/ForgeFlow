import { randomUUID } from 'node:crypto';
import { hashPassword, hashPasswordSync, verifyPassword } from './password.js';

export interface AuthUserRecord {
  id: string;
  tenantId: string;
  email: string;
  displayName?: string;
  role: 'owner' | 'admin' | 'member';
  oauthProviders: string[];
}

export interface AuthStore {
  register(input: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<AuthUserRecord>;
  login(input: { email: string; password: string }): Promise<AuthUserRecord | null>;
  getUser(userId: string): Promise<AuthUserRecord | null>;
  updateProfile(userId: string, updates: { displayName?: string }): Promise<AuthUserRecord | null>;
  findOrCreateOAuthUser(input: {
    provider: 'google' | 'github';
    providerSubject: string;
    email: string;
    displayName?: string;
  }): Promise<AuthUserRecord>;
  seedDevUser(input: {
    id: string;
    tenantId: string;
    email: string;
    password: string;
    displayName?: string;
  }): AuthUserRecord;
  ensureDevUser(input: {
    id: string;
    tenantId: string;
    email: string;
    password: string;
    displayName?: string;
  }): Promise<AuthUserRecord>;
}

export class InMemoryAuthStore implements AuthStore {
  private readonly users = new Map<string, AuthUserRecord>();
  private readonly credentials = new Map<string, { userId: string; passwordHash: string }>();
  private readonly oauth = new Map<string, string>();

  async register(input: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<AuthUserRecord> {
    const email = input.email.trim().toLowerCase();
    if (this.credentials.has(email)) {
      throw new Error('Email already registered');
    }

    const tenantId = randomUUID();
    const userId = randomUUID();
    const user: AuthUserRecord = {
      id: userId,
      tenantId,
      email,
      displayName: input.displayName?.trim() || email.split('@')[0],
      role: 'owner',
      oauthProviders: [],
    };

    this.users.set(userId, user);
    this.credentials.set(email, { userId, passwordHash: await hashPassword(input.password) });
    return user;
  }

  async login(input: { email: string; password: string }): Promise<AuthUserRecord | null> {
    const email = input.email.trim().toLowerCase();
    const cred = this.credentials.get(email);
    if (!cred) return null;

    const ok = await verifyPassword(input.password, cred.passwordHash);
    if (!ok) return null;

    return this.users.get(cred.userId) ?? null;
  }

  async getUser(userId: string): Promise<AuthUserRecord | null> {
    return this.users.get(userId) ?? null;
  }

  async updateProfile(
    userId: string,
    updates: { displayName?: string }
  ): Promise<AuthUserRecord | null> {
    const user = this.users.get(userId);
    if (!user) return null;
    const next = {
      ...user,
      ...(updates.displayName !== undefined ? { displayName: updates.displayName.trim() } : {}),
    };
    this.users.set(userId, next);
    return next;
  }

  async findOrCreateOAuthUser(input: {
    provider: 'google' | 'github';
    providerSubject: string;
    email: string;
    displayName?: string;
  }): Promise<AuthUserRecord> {
    const key = `${input.provider}:${input.providerSubject}`;
    const existingId = this.oauth.get(key);
    if (existingId) {
      const user = this.users.get(existingId);
      if (user) return user;
    }

    const email = input.email.trim().toLowerCase();
    for (const cred of this.credentials.values()) {
      const user = this.users.get(cred.userId);
      if (user?.email === email) {
        this.oauth.set(key, user.id);
        if (!user.oauthProviders.includes(input.provider)) {
          user.oauthProviders.push(input.provider);
        }
        return user;
      }
    }

    const tenantId = randomUUID();
    const userId = randomUUID();
    const user: AuthUserRecord = {
      id: userId,
      tenantId,
      email,
      displayName: input.displayName?.trim() || email.split('@')[0],
      role: 'owner',
      oauthProviders: [input.provider],
    };
    this.users.set(userId, user);
    this.oauth.set(key, userId);
    return user;
  }

  seedDevUser(input: {
    id: string;
    tenantId: string;
    email: string;
    password: string;
    displayName?: string;
  }): AuthUserRecord {
    const email = input.email.trim().toLowerCase();
    const user: AuthUserRecord = {
      id: input.id,
      tenantId: input.tenantId,
      email,
      displayName: input.displayName ?? 'Dev User',
      role: 'owner',
      oauthProviders: [],
    };
    this.users.set(input.id, user);
    this.credentials.set(email, { userId: input.id, passwordHash: hashPasswordSync(input.password) });
    return user;
  }

  async ensureDevUser(input: {
    id: string;
    tenantId: string;
    email: string;
    password: string;
    displayName?: string;
  }): Promise<AuthUserRecord> {
    return this.seedDevUser(input);
  }
}

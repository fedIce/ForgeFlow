import { randomUUID } from 'node:crypto';

export interface CallLogNote {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface CallLogAppendResult {
  note: CallLogNote;
  created: boolean;
}

export function normalizeCallLogNoteText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export interface CallLogStore {
  append(sessionKey: string, text: string): Promise<CallLogAppendResult>;
  update(sessionKey: string, noteId: string, text: string): Promise<CallLogNote | null>;
  remove(sessionKey: string, noteId: string): Promise<boolean>;
  list(sessionKey: string): Promise<CallLogNote[]>;
  summary(sessionKey: string): Promise<string>;
  clear(sessionKey: string): Promise<void>;
}

export class InMemoryCallLogStore implements CallLogStore {
  private readonly sessions = new Map<string, CallLogNote[]>();

  private bucket(sessionKey: string): CallLogNote[] {
    let notes = this.sessions.get(sessionKey);
    if (!notes) {
      notes = [];
      this.sessions.set(sessionKey, notes);
    }
    return notes;
  }

  async append(sessionKey: string, text: string): Promise<CallLogAppendResult> {
    const normalized = text.trim();
    if (!normalized) {
      throw new Error('Call log note text cannot be empty');
    }
    const notes = this.bucket(sessionKey);
    const normalizedKey = normalizeCallLogNoteText(normalized);
    const existing = notes.find((note) => normalizeCallLogNoteText(note.text) === normalizedKey);
    if (existing) {
      return { note: existing, created: false };
    }
    const note: CallLogNote = {
      id: `note_${randomUUID()}`,
      text: normalized.slice(0, 2000),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    notes.push(note);
    return { note, created: true };
  }

  async update(sessionKey: string, noteId: string, text: string): Promise<CallLogNote | null> {
    const normalized = text.trim();
    if (!normalized) {
      throw new Error('Call log note text cannot be empty');
    }
    const notes = this.bucket(sessionKey);
    const index = notes.findIndex((note) => note.id === noteId);
    if (index < 0) return null;
    const updated: CallLogNote = {
      ...notes[index]!,
      text: normalized.slice(0, 2000),
      updatedAt: new Date().toISOString(),
    };
    notes[index] = updated;
    return updated;
  }

  async remove(sessionKey: string, noteId: string): Promise<boolean> {
    const notes = this.bucket(sessionKey);
    const index = notes.findIndex((note) => note.id === noteId);
    if (index < 0) return false;
    notes.splice(index, 1);
    return true;
  }

  async list(sessionKey: string): Promise<CallLogNote[]> {
    return [...this.bucket(sessionKey)].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async summary(sessionKey: string): Promise<string> {
    const notes = await this.list(sessionKey);
    if (notes.length === 0) return '';
    return notes.map((note, index) => `${index + 1}. ${note.text}`).join('\n');
  }

  async clear(sessionKey: string): Promise<void> {
    this.sessions.delete(sessionKey);
  }
}

export const sharedCallLogStore = new InMemoryCallLogStore();

/** @deprecated Use CallLogNote */
export type CallLogEntry = CallLogNote;

import type { CallLogNote, CallLogStore } from './call-log-store.js';

export interface CallLogOperationInput {
  operation: string;
  note?: string;
  noteId?: string;
  /** Legacy key-value support — converted to a single note line */
  field?: string;
  value?: string;
}

export interface CallLogOperationResult {
  operation: string;
  saved?: boolean;
  duplicate?: boolean;
  message?: string;
  deleted?: boolean;
  cleared?: boolean;
  notes: CallLogNote[];
  summary: string;
  count: number;
}

function buildLegacyNoteText(input: CallLogOperationInput): string {
  const note = String(input.note ?? '').trim();
  if (note) return note;
  const field = String(input.field ?? '').trim();
  const value = String(input.value ?? '').trim();
  if (field && value) return `${field}: ${value}`;
  return value;
}

export async function executeCallLogOperation(
  store: CallLogStore,
  sessionKey: string,
  input: CallLogOperationInput
): Promise<CallLogOperationResult> {
  const operation = String(input.operation ?? 'append').trim().toLowerCase();
  const normalizedOp =
    operation === 'save' || operation === 'add' ? 'append' : operation;

  if (normalizedOp === 'list') {
    const notes = await store.list(sessionKey);
    const summary = await store.summary(sessionKey);
    return {
      operation: 'list',
      notes,
      summary: summary || 'No notes recorded yet for this call.',
      count: notes.length,
    };
  }

  if (normalizedOp === 'clear') {
    await store.clear(sessionKey);
    return {
      operation: 'clear',
      cleared: true,
      notes: [],
      summary: 'Call log cleared.',
      count: 0,
    };
  }

  if (normalizedOp === 'delete') {
    const noteId = String(input.noteId ?? input.field ?? '').trim();
    if (!noteId) {
      throw new Error('Call log delete requires noteId');
    }
    const deleted = await store.remove(sessionKey, noteId);
    const notes = await store.list(sessionKey);
    const summary = await store.summary(sessionKey);
    return {
      operation: 'delete',
      deleted,
      notes,
      summary: summary || 'No notes recorded yet for this call.',
      count: notes.length,
    };
  }

  if (normalizedOp === 'update') {
    const noteId = String(input.noteId ?? '').trim();
    const text = buildLegacyNoteText(input);
    if (!noteId) throw new Error('Call log update requires noteId');
    if (!text) throw new Error('Call log update requires note text');
    const updated = await store.update(sessionKey, noteId, text);
    if (!updated) throw new Error(`Call log note ${noteId} not found`);
    const notes = await store.list(sessionKey);
    const summary = await store.summary(sessionKey);
    return {
      operation: 'update',
      saved: true,
      notes,
      summary,
      count: notes.length,
    };
  }

  if (normalizedOp === 'append') {
    const text = buildLegacyNoteText(input);
    if (!text) {
      throw new Error('Call log append requires note text');
    }
    const { created } = await store.append(sessionKey, text);
    const notes = await store.list(sessionKey);
    const summary = await store.summary(sessionKey);
    if (!created) {
      return {
        operation: 'append',
        saved: false,
        duplicate: true,
        message:
          'Note already recorded for this call. Do not append it again — call Voice Speak with your reply to the caller.',
        notes,
        summary,
        count: notes.length,
      };
    }
    return {
      operation: 'append',
      saved: true,
      notes,
      summary,
      count: notes.length,
    };
  }

  throw new Error(`Unsupported call log operation: ${operation}`);
}

export function buildCallLogSessionKey(tenantId: string, workflowId: string, sessionId: string): string {
  return `${tenantId}:${workflowId}:${sessionId}`;
}

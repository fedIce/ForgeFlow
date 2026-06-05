import { describe, expect, it } from 'vitest';
import { executeCallLogOperation, buildCallLogSessionKey } from './call-log-ops.js';
import { InMemoryCallLogStore } from './call-log-store.js';

describe('executeCallLogOperation', () => {
  const sessionKey = buildCallLogSessionKey('tenant', 'workflow', 'CA-1');

  it('supports append, list, update, delete, and clear', async () => {
    const store = new InMemoryCallLogStore();

    await executeCallLogOperation(store, sessionKey, {
      operation: 'append',
      note: 'Party of 4',
    });

    const listed = await executeCallLogOperation(store, sessionKey, { operation: 'list' });
    expect(listed.count).toBe(1);
    const noteId = listed.notes[0]?.id ?? '';

    await executeCallLogOperation(store, sessionKey, {
      operation: 'update',
      noteId,
      note: 'Party of 4, under Alice',
    });

    await executeCallLogOperation(store, sessionKey, {
      operation: 'delete',
      noteId,
    });

    const afterDelete = await executeCallLogOperation(store, sessionKey, { operation: 'list' });
    expect(afterDelete.count).toBe(0);

    await executeCallLogOperation(store, sessionKey, {
      operation: 'append',
      note: 'Wants window seat',
    });
    await executeCallLogOperation(store, sessionKey, { operation: 'clear' });

    const cleared = await executeCallLogOperation(store, sessionKey, { operation: 'list' });
    expect(cleared.count).toBe(0);
  });

  it('maps legacy save field/value to a note line', async () => {
    const store = new InMemoryCallLogStore();
    const result = await executeCallLogOperation(store, sessionKey, {
      operation: 'save',
      field: 'party_size',
      value: '4',
    });
    expect(result.notes[0]?.text).toBe('party_size: 4');
  });

  it('returns duplicate=true when append text already exists', async () => {
    const store = new InMemoryCallLogStore();
    await executeCallLogOperation(store, sessionKey, {
      operation: 'append',
      note: 'Customer Name: John Smith',
    });
    const duplicate = await executeCallLogOperation(store, sessionKey, {
      operation: 'append',
      note: 'Customer Name: John Smith',
    });
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.saved).toBe(false);
    expect(duplicate.count).toBe(1);
  });
});

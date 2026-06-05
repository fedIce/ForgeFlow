import { describe, expect, it } from 'vitest';
import { InMemoryCallLogStore } from './call-log-store.js';

describe('InMemoryCallLogStore', () => {
  it('appends and lists notes per session key', async () => {
    const store = new InMemoryCallLogStore();
    const sessionKey = 'tenant:workflow:CA-123';

    await store.append(sessionKey, 'Party of 4');
    await store.append(sessionKey, 'Customer name is Alice');

    const notes = await store.list(sessionKey);
    expect(notes).toHaveLength(2);
    expect(notes[0]?.text).toBe('Party of 4');
    expect(await store.summary(sessionKey)).toContain('Party of 4');
  });

  it('updates and removes notes', async () => {
    const store = new InMemoryCallLogStore();
    const sessionKey = 'tenant:workflow:CA-456';

    const created = await store.append(sessionKey, 'Table at 7pm');
    const updated = await store.update(sessionKey, created.note.id, 'Table at 7:00 PM Friday');
    expect(updated?.text).toBe('Table at 7:00 PM Friday');

    expect(await store.remove(sessionKey, created.note.id)).toBe(true);
    expect(await store.list(sessionKey)).toHaveLength(0);
  });

  it('isolates sessions', async () => {
    const store = new InMemoryCallLogStore();
    await store.append('tenant:wf:CA-1', 'Phone +15551111111');
    await store.append('tenant:wf:CA-2', 'Phone +15552222222');

    expect(await store.list('tenant:wf:CA-1')).toHaveLength(1);
    expect(await store.list('tenant:wf:CA-2')).toHaveLength(1);
  });

  it('skips duplicate note text within a session', async () => {
    const store = new InMemoryCallLogStore();
    const sessionKey = 'tenant:workflow:CA-dedupe';

    const first = await store.append(sessionKey, 'Customer Name: John Smith');
    const second = await store.append(sessionKey, 'customer name: john smith');

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.note.id).toBe(first.note.id);
    expect(await store.list(sessionKey)).toHaveLength(1);
  });
});

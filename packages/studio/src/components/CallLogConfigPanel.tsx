import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CallLogNote } from '../lib/callLogSession';
import type { CanvasDocument } from '@flowforge/canvas-core';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import { fetchCallLog, mutateCallLog } from '../api';
import {
  callLogCacheSignature,
  callLogSummary,
  dedupeCallLogNotesByText,
  extractCallLogNotesFromCache,
  resolveCallLogSessionId,
} from '../lib/callLogSession';

interface CallLogConfigPanelProps {
  workflowId: string;
  callLogNodeId: string;
  canvas: CanvasDocument;
  upstreamOutputCache: Record<string, Record<string, unknown>>;
  nodeExecutionCache: Record<string, NodeExecutionOutput>;
  mockPayload?: Record<string, unknown>;
  listening: boolean;
  flowExecuting: boolean;
}

export function CallLogConfigPanel({
  workflowId,
  callLogNodeId,
  canvas,
  upstreamOutputCache,
  nodeExecutionCache,
  mockPayload,
  listening,
  flowExecuting,
}: CallLogConfigPanelProps) {
  const sessionInfo = useMemo(
    () => resolveCallLogSessionId(canvas, callLogNodeId, upstreamOutputCache, mockPayload),
    [canvas, callLogNodeId, upstreamOutputCache, mockPayload]
  );

  const cacheSignature = useMemo(
    () => callLogCacheSignature(nodeExecutionCache, sessionInfo.agentNodeId),
    [nodeExecutionCache, sessionInfo.agentNodeId]
  );

  const cacheNotes = useMemo(
    () => extractCallLogNotesFromCache(nodeExecutionCache, sessionInfo.agentNodeId, callLogNodeId),
    [nodeExecutionCache, sessionInfo.agentNodeId, callLogNodeId, cacheSignature]
  );

  const [remoteNotes, setRemoteNotes] = useState<CallLogNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const refreshRemote = useCallback(async () => {
    if (!sessionInfo.connected || !sessionInfo.sessionId) return;
    try {
      const data = await fetchCallLog(workflowId, sessionInfo.sessionId);
      setRemoteNotes(data.notes ?? []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [sessionInfo.connected, sessionInfo.sessionId, workflowId]);

  useEffect(() => {
    if (!sessionInfo.connected || !sessionInfo.sessionId) {
      setRemoteNotes([]);
      return;
    }
    void refreshRemote();
  }, [sessionInfo.connected, sessionInfo.sessionId, refreshRemote, cacheSignature]);

  useEffect(() => {
    if (!sessionInfo.connected || !sessionInfo.sessionId) return;

    const timer = window.setInterval(() => {
      void refreshRemote();
    }, 1500);

    return () => window.clearInterval(timer);
  }, [refreshRemote, sessionInfo.connected, sessionInfo.sessionId]);

  const mergedNotes = useMemo(() => {
    const byId = new Map<string, CallLogNote>();
    for (const note of remoteNotes) byId.set(note.id, note);
    for (const note of cacheNotes) {
      const existing = byId.get(note.id);
      if (!existing || note.updatedAt >= existing.updatedAt) {
        byId.set(note.id, note);
      }
    }
    return dedupeCallLogNotesByText([...byId.values()]);
  }, [cacheNotes, remoteNotes]);

  const summary = callLogSummary(mergedNotes);
  const isLive = listening || flowExecuting;

  const runMutation = async (body: {
    operation: 'append' | 'update' | 'delete' | 'clear';
    note?: string;
    noteId?: string;
  }) => {
    if (!sessionInfo.sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await mutateCallLog(workflowId, {
        sessionId: sessionInfo.sessionId,
        ...body,
      });
      setRemoteNotes(data.notes ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async () => {
    const note = draftNote.trim();
    if (!note) return;
    await runMutation({ operation: 'append', note });
    setDraftNote('');
  };

  const handleSaveEdit = async (noteId: string) => {
    const note = editDraft.trim();
    if (!note) return;
    await runMutation({ operation: 'update', noteId, note });
    setEditingId(null);
    setEditDraft('');
  };

  const handleDelete = async (noteId: string) => {
    await runMutation({ operation: 'delete', noteId });
    if (editingId === noteId) {
      setEditingId(null);
      setEditDraft('');
    }
  };

  const handleClear = async () => {
    if (!window.confirm('Clear all call notes for this session?')) return;
    await runMutation({ operation: 'clear' });
  };

  return (
    <div className="call-log-panel">
      <section className="node-config-section call-log-intro">
        <h4>Call Log</h4>
        <p className="panel-hint muted">
          Simple freeform notes for this caller. The agent appends a note whenever it learns
          something new. Notes appear here in real time and are injected into the agent context each
          turn.
        </p>
      </section>

      <section className="node-config-section call-log-status">
        <div className={`call-log-connection ${sessionInfo.connected ? 'connected' : 'disconnected'}`}>
          <span className="call-log-connection-dot" aria-hidden />
          <div>
            <strong>{sessionInfo.connected ? 'Connected to agent' : 'Not connected'}</strong>
            <p className="muted">
              {sessionInfo.connected
                ? `Agent ${sessionInfo.agentNodeId}${sessionInfo.triggerNodeId ? ` · trigger ${sessionInfo.triggerNodeId}` : ''} · session ${sessionInfo.sessionId || '(waiting for call ID)'}`
                : 'Attach this node to an agent Tools port to enable live call logging.'}
            </p>
          </div>
        </div>
        {sessionInfo.connected && sessionInfo.ephemeral && (
          <p className="call-log-warning">
            Session ID is changing each turn (engine run ID). Set the agent Session ID to{' '}
            <code>{'{{your_trigger_node.output.provider_event_id}}'}</code> and reuse the same Call SID
            during Studio simulate/listen so call notes persist.
          </p>
        )}
        {sessionInfo.connected && !sessionInfo.sessionId && !listening && (
          <p className="call-log-warning">
            No call session ID yet. Start <strong>Listen for test event</strong> on the voice trigger, or simulate
            inbound with a fixed Call SID so this panel can load notes for the active call.
          </p>
        )}
        {sessionInfo.connected && (
          <p className="call-log-live-badge">
            {isLive ? 'Live — updating during customer conversation' : 'Auto-refreshing every few seconds'}
          </p>
        )}
      </section>

      <section className="node-config-section call-log-summary-block">
        <div className="call-log-summary-header">
          <h4>Current notes</h4>
          <span className="call-log-count">{mergedNotes.length} note(s)</span>
        </div>
        <pre className="call-log-summary">{summary}</pre>
      </section>

      <section className="node-config-section call-log-notes-section">
        <div className="call-log-table-header">
          <h4>Notes</h4>
          <button
            type="button"
            className="btn-secondary btn-small"
            disabled={!sessionInfo.sessionId || loading || mergedNotes.length === 0}
            onClick={() => void handleClear()}
          >
            Clear all
          </button>
        </div>

        {mergedNotes.length === 0 ? (
          <p className="panel-hint muted">No notes yet. The agent will append notes as the caller speaks.</p>
        ) : (
          <ul className="call-log-notes-list">
            {mergedNotes.map((note) => (
              <li key={note.id} className="call-log-note-item">
                {editingId === note.id ? (
                  <textarea
                    className="call-log-note-edit"
                    rows={3}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                  />
                ) : (
                  <p className="call-log-note-text">{note.text}</p>
                )}
                <div className="call-log-note-meta">
                  <span>{new Date(note.updatedAt).toLocaleTimeString()}</span>
                  <div className="call-log-actions">
                    {editingId === note.id ? (
                      <>
                        <button
                          type="button"
                          className="btn-secondary btn-small"
                          disabled={loading}
                          onClick={() => void handleSaveEdit(note.id)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-small"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft('');
                          }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn-secondary btn-small"
                          disabled={!sessionInfo.sessionId || loading}
                          onClick={() => {
                            setEditingId(note.id);
                            setEditDraft(note.text);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-danger btn-small"
                          disabled={!sessionInfo.sessionId || loading}
                          onClick={() => void handleDelete(note.id)}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="node-config-section call-log-add">
        <h4>Add note</h4>
        <label className="form-field">
          <span>Note</span>
          <textarea
            className="call-log-note-input"
            rows={3}
            value={draftNote}
            placeholder="Party of 4 for Friday at 7pm. Customer name is Alice."
            disabled={!sessionInfo.sessionId || loading}
            onChange={(e) => setDraftNote(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn-execute"
          disabled={!sessionInfo.sessionId || loading || !draftNote.trim()}
          onClick={() => void handleAdd()}
        >
          {loading ? 'Saving…' : 'Add note'}
        </button>
      </section>

      {error && <p className="call-log-error">{error}</p>}
    </div>
  );
}

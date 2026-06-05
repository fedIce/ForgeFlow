import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { CanvasStoreApi } from '../store/canvasStore';
import { saveDraft, publishWorkflow, autoLayoutWorkflow, startTriggerListen, stopTriggerListenApi } from '../api';
import type { AutoSaveState } from '../hooks/useAutoSaveDraft';

interface ToolbarProps {
  store: CanvasStoreApi;
  autoSaveState?: AutoSaveState;
  workflowPublished?: boolean;
}

function triggerTypeLabel(type: string | undefined): string {
  if (type === 'trigger.voice.twilio') return 'Twilio voice';
  if (type === 'trigger.sms.twilio') return 'Twilio SMS';
  if (type === 'trigger.chat') return 'chat';
  if (type === 'trigger.webhook') return 'webhook';
  return 'trigger';
}

export function Toolbar({ store, autoSaveState = 'idle', workflowPublished = false }: ToolbarProps) {
  const canvas = store((s) => s.canvas);
  const setCanvas = store((s) => s.setCanvas);
  const setWorkflowName = store((s) => s.setWorkflowName);
  const setStatus = store((s) => s.setStatus);
  const triggerListenSessions = store((s) => s.triggerListenSessions);
  const stopTriggerListen = store((s) => s.stopTriggerListen);
  const setTriggerListenPublished = store((s) => s.setTriggerListenPublished);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(canvas.name);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editingName) setDraftName(canvas.name);
  }, [canvas.name, editingName]);

  useEffect(() => {
    if (editingName) nameInputRef.current?.focus();
  }, [editingName]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
      setStatus(`${label} succeeded`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== canvas.name) {
      setWorkflowName(trimmed);
    } else {
      setDraftName(canvas.name);
    }
    setEditingName(false);
  };

  const listenSessions = Object.entries(triggerListenSessions).map(([triggerNodeId, session]) => ({
    triggerNodeId,
    published: session.published,
  }));

  const listenLabels = listenSessions.map((session) => {
    const node = canvas.nodes.find((n) => n.id === session.triggerNodeId);
    return triggerTypeLabel(node?.type);
  });

  return (
    <header className="toolbar">
      <Link to="/dashboard" className="toolbar-back muted">
        ← Dashboard
      </Link>
      <h1>FlowForge Studio</h1>
      {editingName ? (
        <input
          ref={nameInputRef}
          className="workflow-name-input"
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitName();
            if (e.key === 'Escape') {
              setDraftName(canvas.name);
              setEditingName(false);
            }
          }}
          aria-label="Workflow name"
        />
      ) : (
        <button
          type="button"
          className="workflow-name workflow-name-button"
          onClick={() => setEditingName(true)}
          title="Click to rename workflow"
        >
          {canvas.name}
        </button>
      )}
      <div className="toolbar-actions">
        {listenSessions.length > 0 && (
          <span className="toolbar-listen-badge" aria-live="polite">
            Listening ({listenSessions.length})
            {listenLabels.length > 0 ? `: ${listenLabels.join(', ')}` : ''}
            <button
              type="button"
              className="toolbar-listen-stop"
              onClick={() => {
                void (async () => {
                  try {
                    await stopTriggerListenApi(canvas.workflowId);
                    stopTriggerListen();
                    setStatus('Stopped listening for all triggers');
                  } catch (err) {
                    setStatus(err instanceof Error ? err.message : String(err));
                  }
                })();
              }}
            >
              Stop all
            </button>
          </span>
        )}
        <span className="toolbar-save-status muted" aria-live="polite">
          {autoSaveState === 'pending' || autoSaveState === 'saving'
            ? 'Saving…'
            : autoSaveState === 'saved'
              ? 'Saved'
              : autoSaveState === 'error'
                ? 'Save failed — click Save'
                : ''}
        </span>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => runAction('Save', () => saveDraft(canvas.workflowId, canvas).then(() => undefined))}
        >
          Save
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() =>
            runAction('Publish', async () => {
              await publishWorkflow(canvas.workflowId, canvas);
              if (listenSessions.length > 0) {
                await Promise.all(
                  listenSessions.map((session) =>
                    startTriggerListen(canvas.workflowId, session.triggerNodeId, true)
                  )
                );
                setTriggerListenPublished(true);
              }
            })
          }
        >
          Publish
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() =>
            runAction('Auto Layout', async () => {
              const laid = await autoLayoutWorkflow(canvas.workflowId, canvas);
              setCanvas(laid);
            })
          }
        >
          Auto Layout
        </button>
      </div>
    </header>
  );
}

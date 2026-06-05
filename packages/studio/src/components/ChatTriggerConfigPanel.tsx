import { useMemo, useState } from 'react';
import { getPublicApiOrigin, simulateChatTrigger } from '../api';

export interface ChatTriggerConfig {
  welcomeMessage?: string;
  defaultUserId?: string;
}

interface ChatTriggerConfigPanelProps {
  workflowId: string;
  nodeId: string;
  config: ChatTriggerConfig;
  onChange: (config: ChatTriggerConfig) => void;
  onInboundPreview?: (payload: Record<string, unknown>) => void;
  onSendMessage?: (payload: Record<string, unknown>) => Promise<void>;
  listening?: boolean;
}

export function ChatTriggerConfigPanel({
  workflowId,
  nodeId,
  config,
  onChange,
  onInboundPreview,
  onSendMessage,
  listening = false,
}: ChatTriggerConfigPanelProps) {
  const [sessionId, setSessionId] = useState(`chat-${nodeId}`);
  const [message, setMessage] = useState('Hello, I need help with a reservation');
  const [result, setResult] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const apiOrigin = getPublicApiOrigin().replace(/\/$/, '');
  const chatUrl = `${apiOrigin}/api/workflows/${workflowId}/chat`;
  const simulateUrl = `${apiOrigin}/api/workflows/${workflowId}/nodes/${nodeId}/simulate-chat`;

  const patch = (updates: Partial<ChatTriggerConfig>) => onChange({ ...config, ...updates });

  const previewPayload = useMemo(
    () => ({
      body_text: message,
      provider_event_id: sessionId,
      from: config.defaultUserId ?? 'user',
    }),
    [message, sessionId, config.defaultUserId]
  );

  async function sendMessage() {
    setSending(true);
    setResult(null);
    try {
      const response = await simulateChatTrigger(workflowId, nodeId, message, {
        sessionId,
        userId: config.defaultUserId,
      });
      const payload = {
        ...previewPayload,
        ...(response.output ?? {}),
      };
      onInboundPreview?.(payload);
      if (onSendMessage && !listening) {
        await onSendMessage(payload);
      }
      setResult(
        listening
          ? 'Message sent — workflow will run while listening.'
          : 'Message sent — workflow ran with this chat payload.'
      );
    } catch (err) {
      setResult(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="chat-trigger-config">
      <p className="panel-hint muted">
        Connect this trigger to <strong>AI Agent</strong> with prompt source <strong>From input data</strong>.
        The agent reads <code>body_text</code>. Use{' '}
        <code>{'{{node_trigger_1.output.provider_event_id}}'}</code> for session memory.
      </p>

      <label className="form-field">
        <span>Welcome message</span>
        <input
          type="text"
          value={config.welcomeMessage ?? ''}
          onChange={(e) => patch({ welcomeMessage: e.target.value })}
          placeholder="Hello! How can I help you today?"
        />
      </label>

      <label className="form-field">
        <span>Default user ID</span>
        <input
          type="text"
          value={config.defaultUserId ?? 'user'}
          onChange={(e) => patch({ defaultUserId: e.target.value })}
        />
      </label>

      <label className="form-field">
        <span>Session ID</span>
        <input type="text" value={sessionId} onChange={(e) => setSessionId(e.target.value)} />
        <span className="panel-hint muted">Keep the same session ID across turns for agent memory.</span>
      </label>

      <div className="webhook-url-block">
        <span className="form-label">Published chat API</span>
        <code className="webhook-url">{chatUrl}</code>
        <span className="panel-hint muted">POST JSON: {'{ "message": "...", "sessionId": "..." }'}</span>
      </div>

      <div className="webhook-url-block">
        <span className="form-label">Studio simulate API</span>
        <code className="webhook-url">{simulateUrl}</code>
      </div>

      <label className="form-field">
        <span>Test message</span>
        <textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Type a chat message to send into the workflow"
        />
      </label>

      <button
        type="button"
        className="btn-execute btn-execute-block"
        disabled={sending || !message.trim()}
        onClick={() => void sendMessage()}
      >
        {sending ? 'Sending…' : listening ? 'Send chat message (listen)' : 'Send chat message'}
      </button>

      {result && <p className="panel-hint">{result}</p>}
    </div>
  );
}

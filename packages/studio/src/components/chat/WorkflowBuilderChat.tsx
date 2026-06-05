import { useRef, useState } from 'react';
import type { CanvasStoreApi } from '../../store/canvasStore';
import { compileWorkflow } from '../../api';
import { applyCompiledWorkflow, type ApplyCompileMode } from '../../lib/applyCompiledWorkflow';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
}

interface WorkflowBuilderChatProps {
  store: CanvasStoreApi;
  workflowId: string;
  workflowName: string;
}

const STARTER_PROMPTS = [
  'When someone books a table, notify me',
  'Validate amount then notify',
  'When someone books, notify me and log the result',
];

export function WorkflowBuilderChat({ store, workflowId, workflowName }: WorkflowBuilderChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Describe what you want this workflow to do. I will build nodes on the canvas for you to review.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const appendMessage = (msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [...prev, { ...msg, id: `${Date.now()}-${prev.length}` }]);
  };

  const sendPrompt = async (prompt: string, mode: ApplyCompileMode = 'replace') => {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;

    appendMessage({ role: 'user', text: trimmed });
    setInput('');
    setBusy(true);

    try {
      const hasNodes = store.getState().canvas.nodes.length > 0;
      const compileMode: ApplyCompileMode =
        mode === 'patch' || hasNodes ? (hasNodes ? 'patch' : 'replace') : 'replace';

      const result = await compileWorkflow({
        prompt: trimmed,
        workflowId,
        workflowName,
        mode: compileMode,
      });

      applyCompiledWorkflow(store, result.script, compileMode);

      const pluginList = result.matchedPlugins.join(', ');
      appendMessage({
        role: 'assistant',
        text: `${result.explanation}\n\nPlugins: ${pluginList}`,
      });
    } catch (err) {
      appendMessage({
        role: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
      requestAnimationFrame(() => {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
      });
    }
  };

  return (
    <div className="chat-panel-tab-body">
      <header className="chat-panel-header">
        <h2>Build workflow</h2>
        <p className="muted">Describe your workflow in plain language</p>
      </header>

      <div className="chat-starters">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="chat-starter-chip"
            disabled={busy}
            onClick={() => void sendPrompt(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="chat-messages" ref={listRef}>
        {messages.map((msg) => (
          <div key={msg.id} className={`chat-message chat-message-${msg.role}`}>
            {msg.text.split('\n').map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        ))}
        {busy && <div className="chat-message chat-message-assistant chat-typing">Building workflow…</div>}
      </div>

      <form
        className="chat-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="e.g. When someone books, notify me"
          disabled={busy}
          aria-label="Workflow prompt"
        />
        <button type="submit" className="btn-execute" disabled={busy || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}

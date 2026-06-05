import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasStoreApi } from '../../store/canvasStore';
import { sendWorkflowChat, simulateChatTrigger, saveDraft } from '../../api';
import { runTriggeredFlowInStudio } from '../../lib/runTriggeredFlow';
import { extractAgentReplyFromChain, chainHasSuccessfulAgent } from '../../lib/extractAgentReply';
import { ChatTypingIndicator } from './ChatTypingIndicator';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
}

interface WorkflowRuntimeChatPanelProps {
  store: CanvasStoreApi;
  workflowId: string;
  triggerNodeId: string;
  triggerLabel: string;
  workflowPublished: boolean;
}

export function WorkflowRuntimeChatPanel({
  store,
  workflowId,
  triggerNodeId,
  triggerLabel,
  workflowPublished,
}: WorkflowRuntimeChatPanelProps) {
  const triggerNode = store.getState().canvas.nodes.find((node) => node.id === triggerNodeId);
  const defaultUserId = String(triggerNode?.config?.defaultUserId ?? 'user');
  const welcomeMessage = String(
    triggerNode?.config?.welcomeMessage ?? 'Send a message to run this workflow through the chat trigger.'
  );
  const sessionId = useMemo(() => `chat-${triggerNodeId}`, [triggerNodeId]);

  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 'welcome', role: 'assistant', text: welcomeMessage },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [awaitingListenReply, setAwaitingListenReply] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const listening = store((s) => s.isTriggerListening(triggerNodeId));
  const listenEvent = store((s) => s.triggerListenEvents[triggerNodeId]);

  const appendMessage = useCallback((msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => {
      const last = prev.at(-1);
      if (last && last.role === msg.role && last.text === msg.text) {
        return prev;
      }
      return [...prev, { ...msg, id: `${Date.now()}-${prev.length}` }];
    });
  }, []);

  useEffect(() => {
    requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
    });
  }, [messages, busy, awaitingListenReply]);

  useEffect(() => {
    if (!listening) {
      setAwaitingListenReply(false);
    }
  }, [listening]);

  useEffect(() => {
    if (!listenEvent) return;
    if (!store.getState().ackTriggerListenEvent(triggerNodeId, listenEvent.eventId)) return;

    setAwaitingListenReply(false);

    if (listenEvent.status === 'completed') {
      appendMessage({
        role: 'assistant',
        text:
          listenEvent.reply ??
          (listenEvent.completedNodes.length > 1
            ? `Workflow completed (${listenEvent.completedNodes.join(' → ')}).`
            : 'Workflow completed but the agent did not return a message.'),
      });
      return;
    }

    appendMessage({
      role: 'error',
      text: listenEvent.failedNodeId
        ? `Workflow failed at ${listenEvent.failedNodeId}. Check that node on the canvas.`
        : 'Workflow failed partway through. Check node outputs on the canvas.',
    });
  }, [appendMessage, listenEvent, store, triggerNodeId]);

  const sendMessage = async (rawMessage: string) => {
    const message = rawMessage.trim();
    if (!message || busy || awaitingListenReply) return;

    appendMessage({ role: 'user', text: message });
    setInput('');

    try {
      await saveDraft(workflowId, store.getState().canvas);

      const canvas = store.getState().canvas;

      if (listening) {
        await simulateChatTrigger(workflowId, triggerNodeId, message, {
          sessionId,
          userId: defaultUserId,
        });
        setAwaitingListenReply(true);
        return;
      }

      setBusy(true);

      const resolveReply = (
        chain: Record<string, import('@flowforge/contracts').NodeExecutionOutput>,
        apiReply?: string | null
      ) =>
        (typeof apiReply === 'string' && apiReply.trim()) ||
        extractAgentReplyFromChain(chain, canvas.nodes, {
          triggerNodeId,
          canvas,
        }) ||
        null;

      const replyFallbackMessage = (
        chain: Record<string, import('@flowforge/contracts').NodeExecutionOutput>
      ) => {
        if (!chainHasSuccessfulAgent(chain, canvas.nodes)) {
          return 'The chat trigger ran, but no agent executed. Connect the chat trigger to your agent and publish the workflow.';
        }
        return 'The agent ran but returned no message. Open the agent node on the canvas to inspect its output.';
      };

      const runDraftChat = async (payload: Record<string, unknown>) => {
        const flowResult = await runTriggeredFlowInStudio(store, triggerNodeId, payload, {
          published: false,
          isolated: true,
        });

        if (flowResult.status !== 'completed') {
          appendMessage({
            role: 'error',
            text: 'Workflow failed partway through. Check node outputs on the canvas.',
          });
          return;
        }

        const reply = resolveReply(flowResult.chain);
        appendMessage({
          role: 'assistant',
          text: reply ?? replyFallbackMessage(flowResult.chain),
        });
      };

      const runPublishedDraftFallback = async (payload: Record<string, unknown>) => {
        appendMessage({
          role: 'assistant',
          text: 'Live run returned no agent reply — running the current draft instead.',
        });
        await runDraftChat(payload);
      };

      if (workflowPublished) {
        const result = await sendWorkflowChat(workflowId, message, {
          sessionId,
          userId: defaultUserId,
          entrypointNodeId: triggerNodeId,
        });

        if (result.status === 'captured' || result.needsPublish) {
          const simulated = await simulateChatTrigger(workflowId, triggerNodeId, message, {
            sessionId: result.sessionId ?? sessionId,
            userId: defaultUserId,
          });
          const payload = {
            ...(simulated.output ?? result.output ?? {}),
            body_text: message,
            provider_event_id: simulated.sessionId ?? result.sessionId ?? sessionId,
          };
          if (result.needsPublish) {
            appendMessage({
              role: 'assistant',
              text: 'Running the current draft — publish again to use the live chat API.',
            });
          }
          await runDraftChat(payload);
          return;
        }

        const publishedChain = (result.chain ?? {}) as Record<
          string,
          import('@flowforge/contracts').NodeExecutionOutput
        >;
        const reply = resolveReply(publishedChain, result.reply);
        if (reply) {
          appendMessage({ role: 'assistant', text: reply });
          return;
        }

        if (!chainHasSuccessfulAgent(publishedChain, canvas.nodes)) {
          const simulated = await simulateChatTrigger(workflowId, triggerNodeId, message, {
            sessionId: result.sessionId ?? sessionId,
            userId: defaultUserId,
          });
          const payload = {
            ...(simulated.output ?? result.output ?? {}),
            body_text: message,
            provider_event_id: simulated.sessionId ?? result.sessionId ?? sessionId,
          };
          await runPublishedDraftFallback(payload);
          return;
        }

        appendMessage({
          role: 'assistant',
          text: replyFallbackMessage(publishedChain),
        });
        return;
      }

      const simulated = await simulateChatTrigger(workflowId, triggerNodeId, message, {
        sessionId,
        userId: defaultUserId,
      });

      const payload = {
        ...(simulated.output ?? {}),
        body_text: message,
        provider_event_id: simulated.sessionId ?? sessionId,
      };

      await runDraftChat(payload);
    } catch (err) {
      setAwaitingListenReply(false);
      appendMessage({
        role: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const statusLine = listening
    ? 'Listening — messages run the workflow automatically'
    : workflowPublished
      ? 'Published — messages hit the live workflow API'
      : 'Draft — messages run the canvas workflow';

  const inputDisabled = busy || awaitingListenReply;

  return (
    <div className="chat-panel-tab-body chat-runtime-panel">
      <header className="chat-runtime-header">
        <div className="chat-runtime-header-row">
          <h2>{triggerLabel}</h2>
          <code className="chat-session-badge" title="Session ID">
            {sessionId}
          </code>
        </div>
        <p className={`chat-runtime-status${listening ? ' chat-runtime-status-listening' : ''}`}>
          {listening ? <span className="chat-listening-pulse" aria-hidden="true" /> : null}
          {statusLine}
        </p>
      </header>

      <div className="chat-messages" ref={listRef}>
        {messages.map((msg) => (
          <div key={msg.id} className={`chat-message chat-message-${msg.role}`}>
            {msg.text.split('\n').map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        ))}
        {(busy || awaitingListenReply) && <ChatTypingIndicator />}
      </div>

      <form
        className="chat-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type a message for the agent…"
          disabled={inputDisabled}
          aria-label="Chat message"
        />
        <button type="submit" className="btn-execute" disabled={inputDisabled || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}

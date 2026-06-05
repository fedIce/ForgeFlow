interface ChatTypingIndicatorProps {
  label?: string;
}

export function ChatTypingIndicator({ label }: ChatTypingIndicatorProps) {
  return (
    <div className="chat-message chat-message-assistant chat-typing-indicator" aria-live="polite">
      <span className="chat-typing-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {label ? <span className="chat-typing-label">{label}</span> : null}
    </div>
  );
}

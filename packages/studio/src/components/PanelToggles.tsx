import type { CanvasStoreApi } from '../store/canvasStore';

interface PanelTogglesProps {
  store: CanvasStoreApi;
}

export function PanelToggles({ store }: PanelTogglesProps) {
  const shelfOpen = store((s) => s.shelfOpen);
  const chatOpen = store((s) => s.chatOpen);
  const toggleShelf = store((s) => s.toggleShelf);
  const toggleChat = store((s) => s.toggleChat);

  return (
    <>
      <button
        type="button"
        className={`panel-toggle panel-toggle-shelf ${shelfOpen ? 'active' : ''}`}
        aria-label={shelfOpen ? 'Close plugin shelf' : 'Open plugin shelf'}
        aria-pressed={shelfOpen}
        onClick={toggleShelf}
        title="Plugin shelf"
      >
        ☰
      </button>
      <button
        type="button"
        className={`panel-toggle panel-toggle-chat ${chatOpen ? 'active' : ''}`}
        aria-label={chatOpen ? 'Close chat panel' : 'Open chat panel'}
        aria-pressed={chatOpen}
        onClick={toggleChat}
        title="AI Assistant"
      >
        💬
      </button>
    </>
  );
}

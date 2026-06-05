import { useMemo, useState } from 'react';
import type { CanvasStoreApi } from '../../store/canvasStore';
import { WorkflowBuilderChat } from './WorkflowBuilderChat';
import { WorkflowRuntimeChatPanel } from './WorkflowRuntimeChatPanel';

interface ChatPanelProps {
  store: CanvasStoreApi;
  workflowId: string;
  workflowName: string;
  workflowPublished?: boolean;
}

type ChatPanelTab = 'build' | string;

export function ChatPanel({
  store,
  workflowId,
  workflowName,
  workflowPublished = false,
}: ChatPanelProps) {
  const canvas = store((s) => s.canvas);
  const manifests = store((s) => s.manifests);

  const chatTriggers = useMemo(
    () => canvas.nodes.filter((node) => node.type === 'trigger.chat'),
    [canvas.nodes]
  );

  const [activeTab, setActiveTab] = useState<ChatPanelTab>('build');

  const resolvedTab = useMemo(() => {
    if (activeTab === 'build') return 'build';
    if (chatTriggers.some((node) => node.id === activeTab)) return activeTab;
    return chatTriggers[0]?.id ?? 'build';
  }, [activeTab, chatTriggers]);

  const showTabs = chatTriggers.length > 0;

  return (
    <div className="chat-panel">
      {showTabs && (
        <div className="chat-panel-tabs" role="tablist" aria-label="AI chat panel tabs">
          <button
            type="button"
            role="tab"
            aria-selected={resolvedTab === 'build'}
            className={resolvedTab === 'build' ? 'active' : ''}
            onClick={() => setActiveTab('build')}
          >
            Build
          </button>
          {chatTriggers.map((node) => {
            const label = manifests.get(node.type)?.name ?? 'Chat Trigger';
            const tabLabel = chatTriggers.length > 1 ? `${label}` : 'Chat';
            return (
              <button
                key={node.id}
                type="button"
                role="tab"
                aria-selected={resolvedTab === node.id}
                className={resolvedTab === node.id ? 'active' : ''}
                onClick={() => setActiveTab(node.id)}
                title={node.id}
              >
                {tabLabel}
              </button>
            );
          })}
        </div>
      )}

      {resolvedTab === 'build' ? (
        <WorkflowBuilderChat store={store} workflowId={workflowId} workflowName={workflowName} />
      ) : (
        <WorkflowRuntimeChatPanel
          store={store}
          workflowId={workflowId}
          triggerNodeId={resolvedTab}
          triggerLabel={manifests.get('trigger.chat')?.name ?? 'Chat Trigger'}
          workflowPublished={workflowPublished}
        />
      )}
    </div>
  );
}

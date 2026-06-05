import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ReactFlowProvider } from '@xyflow/react';
import { mergeCanvasWithWorkflowScript } from '@flowforge/canvas-core';
import type { WorkflowScript } from '@flowforge/contracts';
import linearWorkflow from '../../../contracts/fixtures/linear-workflow.json';
import { fetchPlugins, fetchWorkflow } from '../api';
import { createCanvasStore } from '../store/canvasStore';
import { PluginShelf } from '../components/PluginShelf';
import { WorkflowCanvas } from '../components/WorkflowCanvas';
import { NodeInspector } from '../components/NodeInspector';
import { Toolbar } from '../components/Toolbar';
import { useAutoSaveDraft } from '../hooks/useAutoSaveDraft';
import { useTriggerListen } from '../hooks/useTriggerListen';
import { useTriggerListenSync } from '../hooks/useTriggerListenSync';
import { PanelToggles } from '../components/PanelToggles';
import { ChatPanel } from '../components/chat/ChatPanel';
import { canvasHasTrigger } from '../lib/workflowGraph';

export function WorkflowEditorPage() {
  const { workflowId } = useParams<{ workflowId: string }>();

  if (!workflowId) {
    return <p className="muted">Missing workflow id</p>;
  }

  const store = useMemo(() => createCanvasStore(workflowId, 'Workflow'), [workflowId]);
  const statusMessage = store((s) => s.statusMessage);
  const shelfOpen = store((s) => s.shelfOpen);
  const chatOpen = store((s) => s.chatOpen);
  const canvas = store((s) => s.canvas);
  const hasTrigger = canvasHasTrigger(canvas);
  const registerManifest = store((s) => s.registerManifest);
  const setCanvas = store((s) => s.setCanvas);

  const { data: pluginsData } = useQuery({
    queryKey: ['plugins'],
    queryFn: () => fetchPlugins(),
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const { data: workflowData, isLoading } = useQuery({
    queryKey: ['workflow', workflowId],
    queryFn: () => fetchWorkflow(workflowId),
  });

  const autoSaveState = useAutoSaveDraft(workflowId, canvas, { enabled: !isLoading && !!workflowData });

  useTriggerListen(store);
  useTriggerListenSync(store, workflowId, workflowData?.published ?? false, !isLoading && !!workflowData);

  useEffect(() => () => store.getState().abortAllTriggerListenPolls(), [store]);

  useEffect(() => {
    for (const p of pluginsData?.plugins ?? []) {
      registerManifest(p.manifest);
    }
  }, [pluginsData, registerManifest]);

  useEffect(() => {
    if (!workflowData?.canvas) return;
    const fixtureScript = linearWorkflow as WorkflowScript;
    const canvas =
      workflowData.canvas.workflowId === fixtureScript.id
        ? mergeCanvasWithWorkflowScript(workflowData.canvas, fixtureScript)
        : workflowData.canvas;
    setCanvas({ ...canvas, name: workflowData.meta?.name ?? canvas.name });
  }, [workflowData, setCanvas]);

  const onDragStart = (pluginType: string, event: React.DragEvent) => {
    event.dataTransfer.setData('application/flowforge-plugin', pluginType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const gridColumns = [
    shelfOpen ? 'var(--shelf-width)' : '0px',
    '1fr',
    chatOpen ? 'var(--chat-panel-width)' : '0px',
  ].join(' ');

  if (isLoading) {
    return <div className="auth-loading"><p className="muted">Loading workflow…</p></div>;
  }

  return (
    <div className="studio studio-editor">
      <Toolbar
        store={store}
        autoSaveState={autoSaveState}
        workflowPublished={workflowData?.published ?? false}
      />
      {statusMessage && <div className="status-bar">{statusMessage}</div>}
      <div className="studio-body" style={{ gridTemplateColumns: gridColumns }}>
        <div className={`shelf-panel ${shelfOpen ? 'open' : 'collapsed'}`}>
          <PluginShelf
            plugins={pluginsData?.plugins ?? []}
            hasTrigger={hasTrigger}
            onDragStart={onDragStart}
          />
        </div>
        <main className="studio-main">
          <PanelToggles store={store} />
          <ReactFlowProvider>
            <WorkflowCanvas store={store} plugins={pluginsData?.plugins ?? []} />
          </ReactFlowProvider>
        </main>
        <aside className={`chat-panel-shell ${chatOpen ? 'open' : 'collapsed'}`}>
          {chatOpen && (
            <ChatPanel
              store={store}
              workflowId={workflowId}
              workflowName={canvas.name}
              workflowPublished={workflowData?.published ?? false}
            />
          )}
        </aside>
      </div>
      <NodeInspector store={store} workflowPublished={workflowData?.published ?? false} />
    </div>
  );
}

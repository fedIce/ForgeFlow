import { useReactFlow } from '@xyflow/react';
import type { CanvasStoreApi } from '../store/canvasStore';
import { runWorkflowWithCache } from '../lib/runWorkflow';

interface CanvasFloatingControlsProps {
  store: CanvasStoreApi;
}

export function CanvasFloatingControls({ store }: CanvasFloatingControlsProps) {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const flowExecuting = store((s) => s.flowExecuting);
  const cancelFlowExecution = store((s) => s.cancelFlowExecution);

  const onExecute = async () => {
    if (flowExecuting) return;
    try {
      await runWorkflowWithCache(store);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      store.getState().setStatus(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="canvas-floating-controls">
      <div className="canvas-floating-zoom">
        <button type="button" aria-label="Fit view" onClick={() => fitView({ padding: 0.2 })} title="Fit view">
          ⊡
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => zoomIn()} title="Zoom in">
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomOut()} title="Zoom out">
          −
        </button>
      </div>
      <div className="canvas-floating-execute-group">
        <button
          type="button"
          className="canvas-floating-execute btn-execute"
          disabled={flowExecuting}
          onClick={() => void onExecute()}
        >
          {flowExecuting ? 'Executing…' : 'Execute Flow'}
        </button>
        {flowExecuting && (
          <button
            type="button"
            className="canvas-floating-stop btn-danger"
            onClick={() => cancelFlowExecution()}
          >
            Stop
          </button>
        )}
      </div>
    </div>
  );
}

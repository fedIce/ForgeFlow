import { memo, useCallback, useRef, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { FlowNodeData } from './FlowNode';
import { NodeOutputPreview, schedulePreviewHide } from './NodeOutputPreview';
import { NodeIcon } from './NodeIcon';

function AgentFlowNodeComponent({ data, selected }: NodeProps) {
  const d = data as FlowNodeData;
  const [previewHandle, setPreviewHandle] = useState<string | null>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showPreview = useCallback((handleId: string, el: HTMLElement) => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setPreviewHandle(handleId);
    setAnchorRect(el.getBoundingClientRect());
  }, []);

  const hidePreview = useCallback(() => {
    hideTimer.current = schedulePreviewHide(() => {
      setPreviewHandle(null);
      setAnchorRect(null);
    });
  }, []);

  const execStatus = (d.executionStatus ?? 'idle') as string;

  return (
    <div
      className={`flow-node agent-flow-node ${selected ? 'selected' : ''} ${d.isOpened ? 'opened' : ''} flow-node-exec-${execStatus}`}
    >
      <div className="agent-flow-node__main">
        <div className="flow-node-ports-in">
          <span className="flow-node-port-label">In</span>
          <Handle type="target" position={Position.Left} id="default" />
        </div>

        <div className="flow-node-body">
          <div className="flow-node-title-row">
            <NodeIcon nodeType={d.nodeType} manifest={d.manifest} />
            <div className="flow-node-title-text">
              <div className="flow-node-header">{d.label}</div>
              <div className="flow-node-meta">
                <span className="flow-node-badge agent-badge">Agent</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flow-node-ports-out">
          <div className="flow-node-port-wrap" onMouseEnter={(e) => showPreview('onSuccess', e.currentTarget)} onMouseLeave={hidePreview}>
            <span className="flow-node-port-label">OK</span>
            <Handle type="source" position={Position.Right} id="onSuccess" style={{ top: '40%' }} />
          </div>
          <div className="flow-node-port-wrap" onMouseEnter={(e) => showPreview('onError', e.currentTarget)} onMouseLeave={hidePreview}>
            <span className="flow-node-port-label err">Err</span>
            <Handle type="source" position={Position.Right} id="onError" style={{ top: '70%' }} />
          </div>
        </div>
      </div>

      <div className="agent-attachment-ports">
        <div className="agent-port">
          <span className="agent-port-label">Chat Model *</span>
          <Handle
            type="target"
            position={Position.Bottom}
            id="chatModel"
            className="agent-port-handle agent-port-handle--chatModel"
          />
        </div>
        <div className="agent-port">
          <span className="agent-port-label">Memory</span>
          <Handle
            type="target"
            position={Position.Bottom}
            id="memory"
            className="agent-port-handle agent-port-handle--memory"
          />
        </div>
        <div className="agent-port">
          <span className="agent-port-label">Tool</span>
          <Handle
            type="target"
            position={Position.Bottom}
            id="tool"
            className="agent-port-handle agent-port-handle--tool"
          />
        </div>
      </div>

      {previewHandle && anchorRect && (
        <NodeOutputPreview
          nodeId={d.nodeId}
          handleId={previewHandle}
          cachedResult={d.cachedResult}
          manifest={d.manifest}
          anchorRect={anchorRect}
        />
      )}
    </div>
  );
}

export const AgentFlowNode = memo(AgentFlowNodeComponent);

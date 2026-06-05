import { memo, useCallback, useRef, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import type { NodeExecutionStatus } from '../store/canvasStore';
import { NodeOutputPreview, schedulePreviewHide } from './NodeOutputPreview';
import { NodeIcon } from './NodeIcon';
import { AgentFlowNode } from './AgentFlowNode';
import { AttachmentFlowNode } from './AttachmentFlowNode';

export interface FlowNodeData {
  label: string;
  nodeType: string;
  nodeId: string;
  isEntrypoint?: boolean;
  isTrigger?: boolean;
  isOpened?: boolean;
  isListening?: boolean;
  cachedResult?: NodeExecutionOutput | null;
  executionStatus?: NodeExecutionStatus;
  manifest?: PluginManifest;
  [key: string]: unknown;
}

const STATUS_LABELS: Record<NodeExecutionStatus, string | null> = {
  idle: null,
  pending: 'Pending',
  running: 'Running…',
  success: 'Done',
  error: 'Failed',
};

function FlowNodeComponent({ id, data, selected }: NodeProps) {
  const d = data as FlowNodeData;
  const isTrigger = d.isTrigger ?? d.nodeType.startsWith('trigger.');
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

  const onOutputEnter = (handleId: string) => (e: React.MouseEvent<HTMLDivElement>) => {
    showPreview(handleId, e.currentTarget);
  };

  const execStatus = (d.executionStatus ?? 'idle') as NodeExecutionStatus;
  const statusLabel = STATUS_LABELS[execStatus];

  return (
    <div
      className={`flow-node ${selected ? 'selected' : ''} ${d.isOpened ? 'opened' : ''} ${d.isListening ? 'flow-node-listening' : ''} flow-node-exec-${execStatus}`}
    >
      {!isTrigger && (
        <div className="flow-node-ports-in">
          <span className="flow-node-port-label">In</span>
          <Handle type="target" position={Position.Left} id="default" />
        </div>
      )}

      <div className="flow-node-body">
        <div className="flow-node-title-row">
          <NodeIcon nodeType={d.nodeType} manifest={d.manifest} />
          <div className="flow-node-title-text">
            <div className="flow-node-header">{d.label}</div>
            <div className="flow-node-meta">
              {d.isEntrypoint && <span className="flow-node-badge">Entry</span>}
              {d.isListening && <span className="flow-node-badge flow-node-badge-listening">Listening</span>}
              {statusLabel && (
                <span className={`flow-node-status flow-node-status-${execStatus}`}>{statusLabel}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flow-node-ports-out">
        <div
          className="flow-node-output-port flow-node-output-success"
          onMouseEnter={onOutputEnter('onSuccess')}
          onMouseLeave={hidePreview}
        >
          <span className="flow-node-port-label">Out</span>
          <Handle type="source" position={Position.Right} id="onSuccess" style={{ top: '40%' }} />
        </div>
        <div
          className="flow-node-output-port flow-node-output-error"
          onMouseEnter={onOutputEnter('onError')}
          onMouseLeave={hidePreview}
        >
          <span className="flow-node-port-label">Err</span>
          <Handle
            type="source"
            position={Position.Right}
            id="onError"
            style={{ top: '70%', background: '#e55' }}
          />
        </div>
      </div>

      {previewHandle && (
        <NodeOutputPreview
          nodeId={id}
          handleId={previewHandle}
          cachedResult={d.cachedResult}
          manifest={d.manifest}
          anchorRect={anchorRect}
        />
      )}
    </div>
  );
}

export const FlowNode = memo(FlowNodeComponent);

export const nodeTypes = {
  flowNode: FlowNode,
  agentNode: AgentFlowNode,
  attachmentNode: AttachmentFlowNode,
};

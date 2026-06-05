import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { FlowNodeData } from './FlowNode';
import { NodeIcon } from './NodeIcon';

function AttachmentFlowNodeComponent({ data, selected }: NodeProps) {
  const d = data as FlowNodeData;

  return (
    <div className={`flow-node attachment-flow-node ${selected ? 'selected' : ''} ${d.isOpened ? 'opened' : ''}`}>
      <Handle type="source" position={Position.Top} id="attachment" className="attachment-source-handle" />

      <div className="flow-node-body compact">
        <div className="flow-node-title-row">
          <NodeIcon nodeType={d.nodeType} manifest={d.manifest} size={20} />
          <div className="flow-node-title-text">
            <div className="flow-node-header">{d.label}</div>
            <div className="flow-node-meta">
              <span className="flow-node-badge attachment-badge">Component</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export const AttachmentFlowNode = memo(AttachmentFlowNodeComponent);

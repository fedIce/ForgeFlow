import { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
} from '@xyflow/react';
import type { CanvasStoreApi } from '../store/canvasStore';

export interface DeletableEdgeData {
  store?: CanvasStoreApi;
  isAttachment?: boolean;
  [key: string]: unknown;
}

function DeletableEdgeComponent(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    selected,
    data,
    style,
  } = props;

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const edgeData = data as DeletableEdgeData | undefined;
  const store = edgeData?.store;
  const isAttachment = edgeData?.isAttachment ?? false;

  const onDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    store?.getState().removeEdge(id);
  };

  const isError = style?.stroke === '#e55' || style?.stroke === 'rgb(238, 85, 85)';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          ...style,
          strokeWidth: selected ? 2.5 : 1.5,
          stroke: isAttachment ? '#8957e5' : isError ? '#e55' : style?.stroke ?? '#484f58',
          strokeDasharray: isAttachment ? '6 4' : undefined,
        }}
        className={`deletable-edge ${selected ? 'selected' : ''} ${isAttachment ? 'attachment-edge' : ''}`}
      />
      <EdgeLabelRenderer>
        <button
          type="button"
          className={`edge-delete-btn nodrag nopan ${selected ? 'visible' : ''}`}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
          aria-label="Delete connection"
          onClick={onDelete}
        >
          ×
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

export const DeletableEdge = memo(DeletableEdgeComponent);

export const edgeTypes = { deletable: DeletableEdge };

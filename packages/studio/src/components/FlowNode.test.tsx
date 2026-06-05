import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { FlowNode } from './FlowNode';

function renderNode(data: Parameters<typeof FlowNode>[0]['data']) {
  return render(
    <ReactFlowProvider>
      <FlowNode
        id="node_1"
        type="flowNode"
        selected={false}
        dragging={false}
        zIndex={0}
        selectable
        deletable
        draggable
        isConnectable
        positionAbsoluteX={0}
        positionAbsoluteY={0}
        data={data}
      />
    </ReactFlowProvider>
  );
}

describe('FlowNode', () => {
  it('renders no input handle for trigger nodes', () => {
    const { container } = renderNode({
      label: 'Webhook Trigger',
      nodeType: 'trigger.webhook',
      nodeId: 'node_1',
      isTrigger: true,
      isEntrypoint: true,
    });
    expect(container.querySelector('.react-flow__handle-left')).toBeNull();
    expect(container.querySelector('.react-flow__handle-right')).toBeTruthy();
    expect(screen.getByText('Webhook Trigger')).toBeTruthy();
    expect(screen.getByText('Entry')).toBeTruthy();
    expect(screen.queryByText('trigger.webhook')).toBeNull();
    expect(container.querySelector('.flow-node-icon')).toBeTruthy();
  });

  it('renders left input and right outputs for action nodes', () => {
    const { container } = renderNode({
      label: 'Transform Data',
      nodeType: 'action.transform',
      nodeId: 'node_2',
      isTrigger: false,
    });
    expect(container.querySelector('.react-flow__handle-left')).toBeTruthy();
    expect(container.querySelectorAll('.react-flow__handle-right')).toHaveLength(2);
    expect(screen.getByText('Transform Data')).toBeTruthy();
    expect(screen.queryByText('action.transform')).toBeNull();
  });
});

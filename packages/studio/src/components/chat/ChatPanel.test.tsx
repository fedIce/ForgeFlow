import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChatPanel } from './ChatPanel';
import { createCanvasStore } from '../../store/canvasStore';

vi.mock('../../api', () => ({
  compileWorkflow: vi.fn().mockResolvedValue({
    script: {
      schemaVersion: '1.0.0',
      id: 'wf-1',
      name: 'Test',
      entrypoints: ['node_trigger_1'],
      nodes: [{ id: 'node_trigger_1', type: 'trigger.webhook' }],
      edges: [],
    },
    explanation: 'Built workflow',
    matchedPlugins: ['trigger.webhook'],
  }),
}));

describe('ChatPanel', () => {
  it('renders and sends a compile request', async () => {
    const store = createCanvasStore('wf-1', 'Test');
    const { compileWorkflow } = await import('../../api');

    render(<ChatPanel store={store} workflowId="wf-1" workflowName="Test" />);

    expect(screen.getByText('Build workflow')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Workflow prompt'), {
      target: { value: 'When someone books, notify me' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(compileWorkflow).toHaveBeenCalled();
    });
  });
});

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

describe('WorkflowsPanel', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('renders workflow list header', async () => {
    vi.doMock('../../api', () => ({
      fetchWorkflows: vi.fn().mockResolvedValue({ workflows: [] }),
      createWorkflow: vi.fn(),
    }));

    const { WorkflowsPanel } = await import('./WorkflowsPanel');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <WorkflowsPanel />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Your workflows')).toBeTruthy();
  });
});

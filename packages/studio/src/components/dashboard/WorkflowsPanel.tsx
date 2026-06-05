import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createWorkflow, deleteWorkflow, fetchWorkflows } from '../../api';
import { DeleteWorkflowDialog } from './DeleteWorkflowDialog';

export function WorkflowsPanel() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['workflows'],
    queryFn: fetchWorkflows,
  });

  const createMutation = useMutation({
    mutationFn: (name: string) => createWorkflow(name),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['workflows'] });
      navigate(`/workflows/${created.id}`);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteWorkflow(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workflows'] });
      setDeleteTarget(null);
    },
  });

  const workflows = data?.workflows ?? [];

  return (
    <div className="workflows-panel">
      <div className="workflows-panel-header">
        <h2>Your workflows</h2>
        <button
          type="button"
          className="btn-execute"
          disabled={createMutation.isPending}
          onClick={() => createMutation.mutate(`Workflow ${workflows.length + 1}`)}
        >
          {createMutation.isPending ? 'Creating…' : 'New workflow'}
        </button>
      </div>

      {isLoading && <p className="muted">Loading workflows…</p>}
      {error && <p className="auth-error">{error instanceof Error ? error.message : String(error)}</p>}
      {createMutation.error && (
        <p className="auth-error">
          {createMutation.error instanceof Error ? createMutation.error.message : String(createMutation.error)}
        </p>
      )}

      {!isLoading && workflows.length === 0 && (
        <div className="workflows-empty">
          <p>No workflows yet.</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => createMutation.mutate('My first workflow')}
          >
            Create your first workflow
          </button>
        </div>
      )}

      <ul className="workflows-list">
        {workflows.map((wf) => (
          <li key={wf.id} className="workflows-list-row">
            <button type="button" className="workflows-list-item" onClick={() => navigate(`/workflows/${wf.id}`)}>
              <span className="workflows-list-name">{wf.name}</span>
              <span className="workflows-list-meta">
                {wf.published && <span className="workflow-badge published">Published</span>}
                {wf.hasDraft && <span className="workflow-badge draft">Draft</span>}
                {wf.updatedAt && (
                  <span className="muted">{new Date(wf.updatedAt).toLocaleString()}</span>
                )}
              </span>
            </button>
            <button
              type="button"
              className="btn-danger-text workflows-delete-btn"
              onClick={(event) => {
                event.stopPropagation();
                setDeleteTarget({ id: wf.id, name: wf.name });
              }}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>

      <DeleteWorkflowDialog
        key={deleteTarget?.id ?? 'closed'}
        workflowName={deleteTarget?.name ?? ''}
        open={Boolean(deleteTarget)}
        pending={deleteMutation.isPending}
        error={
          deleteMutation.error instanceof Error
            ? deleteMutation.error.message
            : deleteMutation.error
              ? String(deleteMutation.error)
              : null
        }
        onCancel={() => {
          if (!deleteMutation.isPending) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget.id);
          }
        }}
      />
    </div>
  );
}

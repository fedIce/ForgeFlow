import { useState } from 'react';

interface DeleteWorkflowDialogProps {
  workflowName: string;
  open: boolean;
  pending?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteWorkflowDialog({
  workflowName,
  open,
  pending = false,
  error,
  onCancel,
  onConfirm,
}: DeleteWorkflowDialogProps) {
  const [confirmation, setConfirmation] = useState('');

  if (!open) {
    return null;
  }

  const canDelete = confirmation === workflowName;

  return (
    <div className="modal-overlay" role="presentation" onClick={onCancel}>
      <div
        className="modal-dialog delete-workflow-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-workflow-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="delete-workflow-title">Delete workflow</h3>
        <p>
          This permanently deletes <strong>{workflowName}</strong>, including drafts, published
          versions, and listen sessions. This cannot be undone.
        </p>
        <label className="form-field">
          <span>Type the workflow name to confirm</span>
          <input
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder={workflowName}
            autoFocus
          />
        </label>
        {error && <p className="auth-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" disabled={pending} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-danger"
            disabled={!canDelete || pending}
            onClick={onConfirm}
          >
            {pending ? 'Deleting…' : 'Delete workflow'}
          </button>
        </div>
      </div>
    </div>
  );
}

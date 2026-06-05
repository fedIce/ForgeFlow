-- FlowForge Layer 3: Canvas layout persistence (separate from engine script)

ALTER TABLE workflow_versions ADD COLUMN IF NOT EXISTS layout JSONB;

CREATE INDEX IF NOT EXISTS idx_workflow_versions_layout ON workflow_versions USING GIN (layout jsonb_path_ops);

-- Draft canvas storage on workflow entity (latest unsaved editor state)
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS draft_script JSONB;
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS draft_layout JSONB;

import {
  fromWorkflowScript,
  mergeCanvasWithWorkflowScript,
  mergeWorkflowScriptDefaults,
  type CanvasDocument,
  type CanvasLayoutSnapshot,
} from '@flowforge/canvas-core';
import type { WorkflowScript } from '@flowforge/contracts';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import branchWorkflow from '../../contracts/fixtures/branch-workflow.json' with { type: 'json' };
import fanoutWorkflow from '../../contracts/fixtures/fanout-workflow.json' with { type: 'json' };

const FIXTURE_BY_ID = new Map<string, WorkflowScript>([
  [linearWorkflow.id, linearWorkflow as WorkflowScript],
  [branchWorkflow.id, branchWorkflow as WorkflowScript],
  [fanoutWorkflow.id, fanoutWorkflow as WorkflowScript],
]);

export function withFixtureDefaults(workflowId: string, script: WorkflowScript): WorkflowScript {
  const fixture = FIXTURE_BY_ID.get(workflowId);
  if (!fixture) return script;
  return mergeWorkflowScriptDefaults(script, fixture);
}

export function canvasFromPersisted(
  workflowId: string,
  script: WorkflowScript,
  layout?: CanvasLayoutSnapshot | Record<string, unknown> | null
): CanvasDocument {
  const merged = withFixtureDefaults(workflowId, script);
  return fromWorkflowScript(merged, layout as CanvasLayoutSnapshot | undefined);
}

export function prepareCanvasForExecution(
  workflowId: string,
  canvas: CanvasDocument,
  persistedScript?: WorkflowScript | null
): CanvasDocument {
  if (!persistedScript) {
    const fixture = FIXTURE_BY_ID.get(workflowId);
    if (fixture) {
      return mergeCanvasWithWorkflowScript(canvas, fixture);
    }
    return canvas;
  }

  const merged = withFixtureDefaults(workflowId, persistedScript);
  return mergeCanvasWithWorkflowScript(canvas, merged);
}

import { useMemo, useState } from 'react';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import { buildSampleOutput } from '../lib/nodeGraph';

type OutputView = 'schema' | 'table' | 'json';

interface OutputDataPanelProps {
  manifest?: PluginManifest;
  nodeId: string;
  executionResult?: NodeExecutionOutput | null;
  executing?: boolean;
  onExecute?: () => void;
  isTrigger?: boolean;
}

function outputData(result: NodeExecutionOutput | null | undefined): Record<string, unknown> | null {
  if (!result || result.status !== 'success' || !result.output) return null;
  return result.output as Record<string, unknown>;
}

export function OutputDataPanel({
  manifest,
  nodeId,
  executionResult,
  executing,
  onExecute,
  isTrigger,
}: OutputDataPanelProps) {
  const [view, setView] = useState<OutputView>('schema');
  const sample = buildSampleOutput(manifest);
  const live = outputData(executionResult);
  const display = live ?? null;

  const rows = useMemo(() => {
    const source = display ?? sample;
    return Object.entries(source).map(([key, value]) => ({
      key,
      type: Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value,
      value,
    }));
  }, [display, sample]);

  return (
    <div className="node-panel node-panel-output">
      <div className="node-panel-header">
        <div className="panel-header-row">
          <h3>Output</h3>
          <div className="view-toggle view-toggle-compact" role="tablist">
            {(['schema', 'table', 'json'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                className={`view-toggle-btn ${view === mode ? 'active' : ''}`}
                onClick={() => setView(mode)}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="node-panel-body">
        {!display && !executing && (
          <div className="output-empty">
            <div className="output-empty-icon">⚡</div>
            <p>{isTrigger ? 'No trigger output yet.' : 'No execution output yet.'}</p>
            {onExecute && (
              <button type="button" className="btn-execute btn-execute-block" onClick={onExecute}>
                {isTrigger ? 'Test this trigger' : 'Execute node'}
              </button>
            )}
            <p className="panel-hint muted">Or set mock data in the Input panel for triggers.</p>
          </div>
        )}

        {executing && (
          <div className="output-empty">
            <p className="muted">Running node…</p>
          </div>
        )}

        {executionResult?.status === 'error' && (
          <div className="output-error">
            <strong>Execution failed</strong>
            <p>{executionResult.error?.message ?? 'Unknown error'}</p>
          </div>
        )}

        {display && view === 'schema' && (
          <ul className="io-field-list io-field-list-readonly">
            {rows.map((row) => (
              <li key={row.key}>
                <div className="io-field">
                  <span className="io-field-name">{row.key}</span>
                  <span className="io-field-type">{row.type}</span>
                  <span className="io-field-token">{`{{${nodeId}.output.${row.key}}}`}</span>
                </div>
              </li>
            ))}
          </ul>
        )}

        {display && view === 'table' && (
          <table className="io-table">
            <thead>
              <tr>
                <th>Field</th>
                <th>Type</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>{row.key}</td>
                  <td>{row.type}</td>
                  <td className="io-table-sample">{formatCell(row.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {display && view === 'json' && (
          <pre className="io-json-block io-json-block-large">{JSON.stringify(display, null, 2)}</pre>
        )}
      </div>
    </div>
  );
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

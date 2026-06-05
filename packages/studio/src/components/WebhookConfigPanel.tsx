import { useMemo, useState, useEffect } from 'react';
import { KeyValueEditor } from './KeyValueEditor';
import { ExpressionInput } from './ExpressionInput';
import { createWorkflowWidget, fetchWorkflowWidget, getPublicApiOrigin } from '../api';

export interface WebhookNodeConfig {
  method?: string;
  path?: string;
  customBaseUrl?: string;
  authentication?: string;
  responseMode?: string;
  headers?: Record<string, string>;
}

interface WebhookConfigPanelProps {
  workflowId: string;
  nodeId: string;
  config: WebhookNodeConfig;
  onChange: (config: WebhookNodeConfig) => void;
}

function normalizeHeaders(headers: unknown): Record<string, string> {
  if (!headers || typeof headers !== 'object') return {};
  return Object.fromEntries(
    Object.entries(headers as Record<string, unknown>).map(([k, v]) => [k, String(v ?? '')])
  );
}

export function buildWebhookUrls(
  workflowId: string,
  nodeId: string,
  config: WebhookNodeConfig,
  apiOrigin = getPublicApiOrigin()
) {
  const pathSuffix = (String(config.path ?? '').trim() || nodeId).replace(/^\//, '');
  const base = (config.customBaseUrl ?? apiOrigin).replace(/\/$/, '');
  return {
    test: `${base}/api/hooks/test/${workflowId}/${pathSuffix}`,
    production: `${base}/api/hooks/${workflowId}/${pathSuffix}`,
  };
}

export function WebhookConfigPanel({ workflowId, nodeId, config, onChange }: WebhookConfigPanelProps) {
  const [urlMode, setUrlMode] = useState<'test' | 'production'>('test');
  const [widgetSnippet, setWidgetSnippet] = useState<string | null>(null);
  const [widgetLoading, setWidgetLoading] = useState(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const urls = useMemo(() => buildWebhookUrls(workflowId, nodeId, config), [workflowId, nodeId, config]);
  const headers = normalizeHeaders(config.headers);

  const patch = (updates: Partial<WebhookNodeConfig>) => onChange({ ...config, ...updates });

  useEffect(() => {
    let cancelled = false;
    void fetchWorkflowWidget(workflowId)
      .then((data) => {
        if (!cancelled) setWidgetSnippet(data.snippet);
      })
      .catch(() => {
        if (!cancelled) setWidgetSnippet(null);
      });
    return () => {
      cancelled = true;
    };
  }, [workflowId]);

  async function generateWidgetEmbed() {
    setWidgetLoading(true);
    setWidgetError(null);
    try {
      const data = await createWorkflowWidget(workflowId, { entrypointNodeId: nodeId });
      setWidgetSnippet(data.snippet);
    } catch (err) {
      setWidgetError(err instanceof Error ? err.message : 'Failed to create widget embed');
    } finally {
      setWidgetLoading(false);
    }
  }

  return (
    <div className="webhook-config">
      <section className="node-config-section">
        <h4>Webhook URLs</h4>
        <div className="url-mode-toggle">
          <button
            type="button"
            className={urlMode === 'test' ? 'active' : ''}
            onClick={() => setUrlMode('test')}
          >
            Test URL
          </button>
          <button
            type="button"
            className={urlMode === 'production' ? 'active' : ''}
            onClick={() => setUrlMode('production')}
          >
            Production URL
          </button>
        </div>
        <div className="webhook-url-display">
          <span className="method-badge">{config.method ?? 'POST'}</span>
          <code>{urlMode === 'test' ? urls.test : urls.production}</code>
        </div>
        <p className="panel-hint muted">
          Test URL captures events while the editor is open. Production URL is used after publish.
        </p>
      </section>

      <section className="node-config-section">
        <h4>HTTP</h4>
        <label className="form-field">
          <span>HTTP Method</span>
          <select
            value={config.method ?? 'POST'}
            onChange={(e) => patch({ method: e.target.value })}
          >
            {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Path</span>
          <ExpressionInput
            value={config.path ?? ''}
            placeholder="Custom path suffix (e.g. bookings/inbound)"
            onChange={(path) => patch({ path })}
            rows={2}
          />
        </label>
        <label className="form-field">
          <span>Custom Base URL</span>
          <ExpressionInput
            value={config.customBaseUrl ?? ''}
            placeholder="Optional — defaults to API origin"
            onChange={(customBaseUrl) => patch({ customBaseUrl })}
            rows={2}
          />
        </label>
      </section>

      <section className="node-config-section">
        <h4>Authentication</h4>
        <label className="form-field">
          <span>Authentication Type</span>
          <select
            value={config.authentication ?? 'none'}
            onChange={(e) => patch({ authentication: e.target.value })}
          >
            <option value="none">None</option>
            <option value="basic">Basic Auth</option>
            <option value="header">Header Auth</option>
            <option value="query">Query Auth</option>
          </select>
        </label>
      </section>

      <section className="node-config-section">
        <h4>Response</h4>
        <label className="form-field">
          <span>Respond</span>
          <select
            value={config.responseMode ?? 'immediate'}
            onChange={(e) => patch({ responseMode: e.target.value })}
          >
            <option value="immediate">Immediately</option>
            <option value="lastNode">When last node finishes</option>
          </select>
        </label>
      </section>

      <section className="node-config-section">
        <h4>Booking widget embed</h4>
        <p className="panel-hint muted">
          Generate a script-tag embed for public booking submissions via Layer 5 ingress. Widget
          submissions run the published workflow and appear on this webhook node when Listen for
          test event is active.
        </p>
        <button type="button" onClick={() => void generateWidgetEmbed()} disabled={widgetLoading}>
          {widgetLoading ? 'Generating…' : widgetSnippet ? 'Regenerate embed' : 'Generate embed'}
        </button>
        {widgetError && <p className="panel-hint error">{widgetError}</p>}
        {widgetSnippet && (
          <div className="webhook-url-display">
            <code>{widgetSnippet}</code>
          </div>
        )}
      </section>

      <section className="node-config-section">
        <h4>Custom Headers</h4>
        <KeyValueEditor
          value={headers}
          onChange={(next) => patch({ headers: next })}
          addLabel="Add header"
        />
      </section>
    </div>
  );
}

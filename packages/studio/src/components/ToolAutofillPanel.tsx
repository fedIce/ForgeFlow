import type { PluginManifest } from '@flowforge/plugin-sdk';
import type { ToolFieldPolicy } from '@flowforge/contracts';
import { getAttachmentEdges } from '@flowforge/canvas-core';
import type { CanvasDocument } from '@flowforge/canvas-core';

interface ToolAutofillPanelProps {
  node: { id: string; type: string; config?: Record<string, unknown> };
  canvas: CanvasDocument;
  manifest?: PluginManifest;
  onChange: (config: Record<string, unknown>) => void;
}

function isAttachedAsTool(canvas: CanvasDocument, nodeId: string): boolean {
  return getAttachmentEdges(canvas.edges).some(
    (e) => e.sourceNode === nodeId && e.targetHandle === 'tool'
  );
}

export function ToolAutofillPanel({ node, canvas, manifest, onChange }: ToolAutofillPanelProps) {
  if (!manifest?.agentCapabilities?.toolCapable || !isAttachedAsTool(canvas, node.id)) {
    return null;
  }

  const config = node.config ?? {};
  const fieldPolicies = (config.fieldPolicies ?? {}) as Record<string, ToolFieldPolicy>;
  const schema = manifest.configSchema as
    | { properties?: Record<string, Record<string, unknown>> }
    | undefined;

  function setPolicy(field: string, policy: ToolFieldPolicy) {
    onChange({
      ...config,
      fieldPolicies: { ...fieldPolicies, [field]: policy },
    });
  }

  function toggleAutofill(checked: boolean) {
    onChange({ ...config, allowAgentAutofill: checked });
  }

  return (
    <div className="tool-autofill-panel">
      <h4>Agent tool settings</h4>
      <label className="form-field checkbox-field">
        <input
          type="checkbox"
          checked={config.allowAgentAutofill !== false}
          onChange={(e) => toggleAutofill(e.target.checked)}
        />
        <span>Allow agent to configure this tool</span>
      </label>

      <p className="panel-hint muted">
        Lock fields the agent must never change. Auto fields may be filled at runtime when autofill is enabled.
      </p>

      <ul className="tool-field-policy-list">
        {Object.entries(schema?.properties ?? {}).map(([field, prop]) => {
          if (prop['x-forgeflow-agentFill'] === false || field === 'credentialRef') {
            return (
              <li key={field} className="tool-field-policy locked">
                <span>{String(prop.title ?? field)}</span>
                <span className="policy-badge">Locked (credential)</span>
              </li>
            );
          }
          const policy = fieldPolicies[field] ?? 'auto';
          return (
            <li key={field} className={`tool-field-policy ${policy}`}>
              <span>{String(prop.title ?? field)}</span>
              <select
                value={policy}
                onChange={(e) => setPolicy(field, e.target.value as ToolFieldPolicy)}
              >
                <option value="auto">Agent may set</option>
                <option value="locked">Locked</option>
                <option value="required-user">Required (user)</option>
              </select>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

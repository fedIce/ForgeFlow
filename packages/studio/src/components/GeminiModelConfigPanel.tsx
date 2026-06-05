import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { CredentialPicker } from './credentials/CredentialPicker';
import { GEMINI_MODEL_PLUGIN_ID } from '../lib/credentialTypes';

export interface GeminiModelConfig {
  credentialRef?: string;
  model?: string;
  temperature?: number;
}

interface GeminiModelConfigPanelProps {
  config: GeminiModelConfig;
  onChange: (config: GeminiModelConfig) => void;
}

export function GeminiModelConfigPanel({ config, onChange }: GeminiModelConfigPanelProps) {
  const location = useLocation();
  const returnTo = useMemo(
    () => `${location.pathname}${location.search}`,
    [location.pathname, location.search]
  );
  const patch = (updates: Partial<GeminiModelConfig>) => onChange({ ...config, ...updates });

  return (
    <div className="gemini-model-config">
      <section className="node-config-section">
        <h4>Connection</h4>
        <CredentialPicker
          pluginId={GEMINI_MODEL_PLUGIN_ID}
          value={config.credentialRef}
          onChange={(credentialRef) => patch({ credentialRef })}
          label="Google Gemini API account"
          returnTo={returnTo}
        />
        <p className="panel-hint muted">
          Attach this node to an agent&apos;s Chat Model port. Create a Gemini API credential with your key from
          Google AI Studio.
        </p>
      </section>

      <section className="node-config-section">
        <h4>Model</h4>
        <label className="form-field">
          <span>Model</span>
          <input
            value={config.model ?? 'gemini-2.5-flash'}
            onChange={(e) => patch({ model: e.target.value })}
            placeholder="gemini-2.5-flash"
          />
        </label>
        <label className="form-field">
          <span>Temperature</span>
          <input
            type="number"
            min={0}
            max={2}
            step={0.1}
            value={config.temperature ?? 0.2}
            onChange={(e) => patch({ temperature: Number(e.target.value) })}
          />
        </label>
      </section>
    </div>
  );
}

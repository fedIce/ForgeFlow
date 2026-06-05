import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { CredentialPicker } from './credentials/CredentialPicker';
import { GoogleSheetsResourcePicker } from './GoogleSheetsResourcePicker';
import { GOOGLE_INTEGRATION_PLUGIN_ID } from '../lib/credentialTypes';

export interface GoogleActionConfig {
  credentialRef?: string;
  operation?: 'read' | 'append';
  documentMode?: 'list' | 'id';
  spreadsheetId?: string;
  spreadsheetName?: string;
  sheetMode?: 'list' | 'name';
  sheetName?: string;
  range?: string;
}

interface GoogleActionConfigPanelProps {
  nodeType: 'action.gmail.send' | 'action.google.sheets';
  config: GoogleActionConfig;
  onChange: (config: GoogleActionConfig) => void;
}

export function GoogleActionConfigPanel({ nodeType, config, onChange }: GoogleActionConfigPanelProps) {
  const location = useLocation();
  const returnTo = useMemo(
    () => `${location.pathname}${location.search}`,
    [location.pathname, location.search]
  );
  const patch = (updates: Partial<GoogleActionConfig>) => onChange({ ...config, ...updates });
  const operation = config.operation ?? 'read';

  return (
    <div className="google-action-config">
      <section className="node-config-section">
        <h4>Connection</h4>
        <CredentialPicker
          pluginId={GOOGLE_INTEGRATION_PLUGIN_ID}
          value={config.credentialRef}
          onChange={(credentialRef) => patch({ credentialRef })}
          returnTo={returnTo}
        />
      </section>

      {nodeType === 'action.google.sheets' && (
        <>
          <section className="node-config-section">
            <h4>Operation</h4>
            <label className="form-field">
              <span>Mode</span>
              <select
                value={operation}
                onChange={(e) => patch({ operation: e.target.value as 'read' | 'append' })}
              >
                <option value="read">Read rows</option>
                <option value="append">Append row</option>
              </select>
            </label>
          </section>

          <section className="node-config-section">
            <h4>Document &amp; sheet</h4>
            <GoogleSheetsResourcePicker
              credentialRef={config.credentialRef}
              spreadsheetId={config.spreadsheetId}
              spreadsheetName={config.spreadsheetName}
              sheetName={config.sheetName}
              documentMode={config.documentMode ?? 'list'}
              sheetMode={config.sheetMode ?? 'list'}
              returnTo={returnTo}
              onChange={(updates) => patch(updates)}
            />
            <label className="form-field">
              <span>Range</span>
              <input
                value={config.range ?? (config.sheetName ? `${config.sheetName}!A:Z` : 'Sheet1!A:Z')}
                onChange={(e) => patch({ range: e.target.value })}
              />
            </label>
          </section>

          {operation === 'read' && (
            <section className="node-config-section">
              <p className="panel-hint muted">
                To listen for new rows, use the Google Sheets Trigger node instead of this action.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

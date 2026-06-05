import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { CredentialPicker } from './credentials/CredentialPicker';
import { GoogleSheetsResourcePicker } from './GoogleSheetsResourcePicker';
import { GOOGLE_INTEGRATION_PLUGIN_ID } from '../lib/credentialTypes';

export interface GoogleTriggerConfig {
  credentialRef?: string;
  query?: string;
  documentMode?: 'list' | 'id';
  spreadsheetId?: string;
  spreadsheetName?: string;
  sheetMode?: 'list' | 'name';
  sheetName?: string;
  range?: string;
  pollMode?: 'manual' | 'every_minute' | 'every_5_minutes' | 'every_15_minutes' | 'every_hour' | 'every_day';
  triggerOn?: 'manual' | 'row_added';
  rowScope?: 'all' | 'latest';
  dateColumn?: string;
}

interface GoogleTriggerConfigPanelProps {
  nodeType: 'trigger.gmail.inbound' | 'trigger.google.sheets';
  config: GoogleTriggerConfig;
  onChange: (config: GoogleTriggerConfig) => void;
}

const POLL_OPTIONS: Array<{ value: GoogleTriggerConfig['pollMode']; label: string }> = [
  { value: 'manual', label: 'Manual / on workflow run' },
  { value: 'every_minute', label: 'Every minute' },
  { value: 'every_5_minutes', label: 'Every 5 minutes' },
  { value: 'every_15_minutes', label: 'Every 15 minutes' },
  { value: 'every_hour', label: 'Every hour' },
  { value: 'every_day', label: 'Every day' },
];

export function GoogleTriggerConfigPanel({
  nodeType,
  config,
  onChange,
}: GoogleTriggerConfigPanelProps) {
  const location = useLocation();
  const returnTo = useMemo(
    () => `${location.pathname}${location.search}`,
    [location.pathname, location.search]
  );
  const patch = (updates: Partial<GoogleTriggerConfig>) => onChange({ ...config, ...updates });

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
        <p className="panel-hint muted">
          Connect Google with Gmail read access for inbound mail, or Sheets + Drive for spreadsheet
          triggers.
        </p>
      </section>

      {nodeType === 'trigger.gmail.inbound' && (
        <section className="node-config-section">
          <h4>Inbox filter</h4>
          <label className="form-field">
            <span>Gmail search query</span>
            <input
              value={config.query ?? 'is:unread'}
              onChange={(event) => patch({ query: event.target.value })}
              placeholder="is:unread"
            />
          </label>
          <p className="panel-hint muted">
            Uses Gmail search syntax. While listening, ForgeFlow polls for messages matching this
            query that arrived after listen started.
          </p>
        </section>
      )}

      {nodeType === 'trigger.google.sheets' && (
        <>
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
                onChange={(event) => patch({ range: event.target.value })}
              />
            </label>
          </section>

          <section className="node-config-section">
            <h4>Trigger condition</h4>
            <label className="form-field">
              <span>Trigger on</span>
              <select
                value={config.triggerOn ?? 'row_added'}
                onChange={(event) =>
                  patch({ triggerOn: event.target.value as GoogleTriggerConfig['triggerOn'] })
                }
              >
                <option value="row_added">Row added</option>
                <option value="manual">Manual fetch only</option>
              </select>
            </label>
            <label className="form-field">
              <span>Rows to emit</span>
              <select
                value={config.rowScope ?? 'all'}
                onChange={(event) =>
                  patch({ rowScope: event.target.value as GoogleTriggerConfig['rowScope'] })
                }
              >
                <option value="all">All rows</option>
                <option value="latest">Latest row only</option>
              </select>
            </label>
            {(config.rowScope ?? 'all') === 'latest' && (
              <label className="form-field">
                <span>Date column (optional)</span>
                <input
                  value={config.dateColumn ?? ''}
                  onChange={(event) => patch({ dateColumn: event.target.value })}
                  placeholder="Date or column letter (e.g. B)"
                />
              </label>
            )}
            <p className="panel-hint muted">
              Latest row uses the bottom row by default, or the row with the newest value in the date
              column when the first row looks like headers.
            </p>
          </section>
        </>
      )}

      <section className="node-config-section">
        <h4>Poll interval</h4>
        <label className="form-field">
          <span>Mode</span>
          <select
            value={config.pollMode ?? 'every_minute'}
            onChange={(event) =>
              patch({ pollMode: event.target.value as GoogleTriggerConfig['pollMode'] })
            }
          >
            {POLL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <p className="panel-hint muted">
          While listening in Studio, ForgeFlow polls on a short interval. Published workflows use this
          setting for scheduled polling.
        </p>
      </section>
    </div>
  );
}

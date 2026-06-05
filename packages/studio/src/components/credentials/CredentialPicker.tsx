import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCredentials } from '../../api';
import { CredentialEditorOverlay } from './CredentialEditorOverlay';
import { GEMINI_MODEL_PLUGIN_ID, GOOGLE_INTEGRATION_PLUGIN_ID } from '../../lib/credentialTypes';

interface CredentialPickerProps {
  pluginId: string;
  value?: string;
  onChange: (credentialRef: string) => void;
  label?: string;
  returnTo?: string;
}

export function CredentialPicker({
  pluginId,
  value,
  onChange,
  label = 'Credential',
  returnTo,
}: CredentialPickerProps) {
  const [overlayMode, setOverlayMode] = useState<'create' | 'edit' | null>(null);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['credentials', pluginId],
    queryFn: () => fetchCredentials(pluginId),
  });

  const credentials = data?.credentials ?? [];
  const selected = credentials.find((c) => c.credentialRef === value);

  return (
    <div className="credential-picker">
      <label className="form-field">
        <span>{label}</span>
        <div className="credential-picker-row">
          <select
            value={value ?? ''}
            onChange={(e) => onChange(e.target.value)}
            disabled={isLoading}
          >
            <option value="">{isLoading ? 'Loading credentials…' : 'Select a credential…'}</option>
            {credentials.map((cred) => (
              <option key={cred.credentialRef} value={cred.credentialRef}>
                {cred.name}
                {cred.connected ? (cred.email ? ` (${cred.email})` : ' (connected)') : ' (not connected)'}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-icon credential-picker-edit"
            title={value ? 'Edit credential' : 'Create credential'}
            aria-label={value ? 'Edit credential' : 'Create credential'}
            onClick={() => setOverlayMode(value ? 'edit' : 'create')}
          >
            {value ? '✎' : '+'}
          </button>
        </div>
      </label>

      <div className="credential-picker-actions">
        <button type="button" className="btn-link" onClick={() => setOverlayMode('create')}>
          Create new
        </button>
        <button type="button" className="btn-link" onClick={() => void refetch()}>
          Refresh
        </button>
      </div>

      {selected && (
        <p className="panel-hint muted">
          {pluginId === GOOGLE_INTEGRATION_PLUGIN_ID
            ? selected.needsDriveReauth
              ? 'Drive access missing — click ✎ then Sign in with Google to enable spreadsheet search.'
              : selected.connected
                ? `Connected${selected.email ? ` as ${selected.email}` : ''}.`
                : 'Not connected — click ✎ to add Client ID/Secret and sign in.'
            : pluginId === GEMINI_MODEL_PLUGIN_ID
              ? selected.connected
                ? 'API key configured — click ✎ to test or update the connection.'
                : 'Not connected — click ✎ to add your Gemini API key.'
              : selected.connected
                ? `Connected${selected.email ? ` as ${selected.email}` : ''}.`
                : 'Not connected — click ✎ to configure.'}
        </p>
      )}

      {overlayMode && (
        <CredentialEditorOverlay
          pluginId={pluginId}
          credentialRef={overlayMode === 'edit' ? value : undefined}
          returnTo={returnTo}
          onClose={() => setOverlayMode(null)}
          onSaved={(ref) => {
            if (ref) onChange(ref);
            setOverlayMode(null);
          }}
        />
      )}
    </div>
  );
}

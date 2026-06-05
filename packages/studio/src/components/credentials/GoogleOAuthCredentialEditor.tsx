import { useEffect, useState } from 'react';
import {
  fetchGoogleOAuthRedirectUri,
  googleWorkspaceConnectUrl,
  saveCredential,
  type CredentialSummary,
} from '../../api';
import { GOOGLE_INTEGRATION_PLUGIN_ID, slugifyCredentialRef } from '../../lib/credentialTypes';

interface GoogleOAuthCredentialEditorProps {
  credential?: CredentialSummary;
  returnTo?: string;
  onSaved?: () => void;
  onCreated?: (credentialRef: string) => void;
}

export function GoogleOAuthCredentialEditor({
  credential,
  returnTo = '/dashboard/credentials',
  onSaved,
  onCreated,
}: GoogleOAuthCredentialEditorProps) {
  const isEdit = Boolean(credential);
  const [name, setName] = useState(credential?.name ?? '');
  const [credentialRef, setCredentialRef] = useState(credential?.credentialRef ?? '');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [redirectUri, setRedirectUri] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetchGoogleOAuthRedirectUri().then(setRedirectUri).catch(() => setRedirectUri(''));
  }, []);

  useEffect(() => {
    if (!isEdit && name && !credentialRef) {
      setCredentialRef(slugifyCredentialRef(name));
    }
  }, [name, credentialRef, isEdit]);

  async function handleSave() {
    const ref = (credentialRef || slugifyCredentialRef(name)).trim();
    if (!name.trim() || !ref || !clientId.trim() || !clientSecret.trim()) {
      setStatus('Name, Client ID, and Client Secret are required.');
      return;
    }

    setBusy(true);
    setStatus(null);
    try {
      await saveCredential({
        pluginId: GOOGLE_INTEGRATION_PLUGIN_ID,
        credentialRef: ref,
        credentialType: 'oauth2',
        name: name.trim(),
        data: {
          name: name.trim(),
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
        },
      });
      setCredentialRef(ref);
      setStatus('Saved. You can now sign in with Google.');
      if (isEdit) {
        onSaved?.();
      } else {
        onCreated?.(ref);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Failed to save credential');
    } finally {
      setBusy(false);
    }
  }

  function handleSignIn() {
    const ref = credentialRef.trim();
    if (!ref) {
      setStatus('Save the credential first.');
      return;
    }
    window.location.href = googleWorkspaceConnectUrl(ref, returnTo);
  }

  return (
    <div className="credential-editor">
      <label className="form-field">
        <span>Account name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My Google account" />
      </label>

      <label className="form-field">
        <span>Credential ID</span>
        <input
          value={credentialRef}
          onChange={(e) => setCredentialRef(e.target.value)}
          placeholder="my-google-account"
          disabled={isEdit}
        />
      </label>

      <label className="form-field">
        <span>OAuth Redirect URL</span>
        <input value={redirectUri} readOnly />
        <span className="panel-hint muted">
          Add this URL to your Google Cloud OAuth client authorized redirect URIs.
        </span>
      </label>

      <label className="form-field">
        <span>Client ID</span>
        <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="….apps.googleusercontent.com" />
      </label>

      <label className="form-field">
        <span>Client Secret</span>
        <input
          type="password"
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
          placeholder={isEdit ? 'Enter again to update' : ''}
        />
      </label>

      {credential?.connected && (
        <div className="credential-connected-banner">
          Account connected{credential.email ? ` as ${credential.email}` : ''}.
        </div>
      )}

      <div className="credential-editor-actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void handleSave()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn-execute" onClick={handleSignIn}>
          Sign in with Google
        </button>
      </div>

      {status && <p className="panel-hint muted">{status}</p>}
      <p className="panel-hint muted">
        Enable Gmail API, Google Sheets API, and Google Drive API in Google Cloud Console.
        Sign in again if spreadsheet search reports missing Drive permission.
      </p>
    </div>
  );
}

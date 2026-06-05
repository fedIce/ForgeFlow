import { useState } from 'react';
import { saveCredential, type CredentialTypeDefinition } from '../../api';
import { slugifyCredentialRef } from '../../lib/credentialTypes';

interface ProviderApiKeyCredentialEditorProps {
  typeDef: CredentialTypeDefinition;
  credentialRef?: string;
  credentialName?: string;
  onSaved?: () => void;
  onCreated?: (credentialRef: string) => void;
}

export function ProviderApiKeyCredentialEditor({
  typeDef,
  credentialRef: initialRef,
  credentialName: initialName,
  onSaved,
  onCreated,
}: ProviderApiKeyCredentialEditorProps) {
  const isEdit = Boolean(initialRef);
  const [name, setName] = useState(initialName ?? '');
  const [credentialRef, setCredentialRef] = useState(initialRef ?? '');
  const [authToken, setAuthToken] = useState('');
  const [accountSid, setAccountSid] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    const ref = (credentialRef || slugifyCredentialRef(name)).trim();
    if (!name.trim() || !ref || !authToken.trim()) {
      setStatus('Name and auth token are required.');
      return;
    }

    setBusy(true);
    setStatus(null);
    try {
      await saveCredential({
        pluginId: typeDef.pluginId,
        credentialRef: ref,
        credentialType: 'api_key',
        name: name.trim(),
        data: {
          name: name.trim(),
          authToken: authToken.trim(),
          ...(accountSid.trim() ? { accountSid: accountSid.trim() } : {}),
        },
      });
      setCredentialRef(ref);
      setStatus('Credential saved.');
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

  return (
    <div className="credential-editor">
      <label className="form-field">
        <span>Account name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="form-field">
        <span>Credential ID</span>
        <input
          value={credentialRef}
          onChange={(e) => setCredentialRef(e.target.value)}
          disabled={isEdit}
        />
      </label>
      <label className="form-field">
        <span>Auth token / secret</span>
        <input type="password" value={authToken} onChange={(e) => setAuthToken(e.target.value)} />
      </label>
      {typeDef.pluginId.includes('twilio') && (
        <label className="form-field">
          <span>Account SID (optional)</span>
          <input value={accountSid} onChange={(e) => setAccountSid(e.target.value)} />
        </label>
      )}
      <div className="credential-editor-actions">
        <button type="button" className="btn-execute" disabled={busy} onClick={() => void handleSave()}>
          {busy ? 'Saving…' : 'Save credential'}
        </button>
      </div>
      {status && <p className="panel-hint muted">{status}</p>}
    </div>
  );
}

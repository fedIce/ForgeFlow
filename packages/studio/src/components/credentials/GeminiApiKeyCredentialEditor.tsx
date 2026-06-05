import { useEffect, useState } from 'react';
import { saveCredential, testGeminiConnection, type CredentialSummary } from '../../api';
import {
  DEFAULT_GEMINI_API_HOST,
  GEMINI_MODEL_PLUGIN_ID,
  slugifyCredentialRef,
} from '../../lib/credentialTypes';

interface GeminiApiKeyCredentialEditorProps {
  credential?: CredentialSummary;
  onSaved?: () => void;
  onCreated?: (credentialRef: string) => void;
}

export function GeminiApiKeyCredentialEditor({
  credential,
  onSaved,
  onCreated,
}: GeminiApiKeyCredentialEditorProps) {
  const isEdit = Boolean(credential);
  const [name, setName] = useState(credential?.name ?? '');
  const [credentialRef, setCredentialRef] = useState(credential?.credentialRef ?? '');
  const [host, setHost] = useState(DEFAULT_GEMINI_API_HOST);
  const [apiKey, setApiKey] = useState('');
  const [testStatus, setTestStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!isEdit && name && !credentialRef) {
      setCredentialRef(slugifyCredentialRef(name));
    }
  }, [name, credentialRef, isEdit]);

  async function handleSave() {
    const ref = (credentialRef || slugifyCredentialRef(name)).trim();
    if (!name.trim() || !ref) {
      setStatus('Account name is required.');
      return;
    }
    if (!isEdit && !apiKey.trim()) {
      setStatus('API key is required for new credentials.');
      return;
    }

    setBusy(true);
    setStatus(null);
    try {
      await saveCredential({
        pluginId: GEMINI_MODEL_PLUGIN_ID,
        credentialRef: ref,
        credentialType: 'api_key',
        name: name.trim(),
        data: {
          name: name.trim(),
          host: host.trim() || DEFAULT_GEMINI_API_HOST,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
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

  async function handleTest() {
    const ref = credentialRef.trim();
    setTesting(true);
    setTestStatus('idle');
    setTestMessage(null);
    try {
      const result = await testGeminiConnection({
        credentialRef: ref && !apiKey.trim() ? ref : undefined,
        apiKey: apiKey.trim() || undefined,
        host: host.trim() || DEFAULT_GEMINI_API_HOST,
      });
      setTestStatus('success');
      setTestMessage(`Connection tested successfully (${result.model}).`);
    } catch (err) {
      setTestStatus('error');
      setTestMessage(err instanceof Error ? err.message : 'Connection test failed');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="credential-editor">
      <p className="panel-hint muted">
        Need help? Create an API key in{' '}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
          Google AI Studio
        </a>
        .
      </p>

      <label className="form-field">
        <span>Account name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My Gemini account" />
      </label>

      <label className="form-field">
        <span>Credential ID</span>
        <input
          value={credentialRef}
          onChange={(e) => setCredentialRef(e.target.value)}
          placeholder="my-gemini-account"
          disabled={isEdit}
        />
      </label>

      <label className="form-field">
        <span>Host</span>
        <input
          value={host}
          onChange={(e) => setHost(e.target.value)}
          placeholder={DEFAULT_GEMINI_API_HOST}
        />
      </label>

      <label className="form-field">
        <span>API Key</span>
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={isEdit ? 'Enter again to update' : 'AIza…'}
        />
      </label>

      {testStatus === 'success' && (
        <div className="credential-connected-banner">{testMessage ?? 'Connection tested successfully.'}</div>
      )}
      {testStatus === 'error' && testMessage && (
        <p className="auth-error">{testMessage}</p>
      )}

      <div className="credential-editor-actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void handleSave()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          className="btn-execute"
          disabled={testing || (!apiKey.trim() && !credentialRef.trim())}
          onClick={() => void handleTest()}
        >
          {testing ? 'Testing…' : 'Test connection'}
        </button>
      </div>

      {status && <p className="panel-hint muted">{status}</p>}
      {credential?.connected && testStatus !== 'success' && (
        <p className="panel-hint muted">API key on file. Enter it again to replace or click Test connection.</p>
      )}
    </div>
  );
}

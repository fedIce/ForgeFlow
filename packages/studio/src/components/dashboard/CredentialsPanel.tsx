import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  deleteCredential,
  fetchCredentials,
  fetchCredentialTypes,
  type CredentialSummary,
  type CredentialTypeDefinition,
} from '../../api';
import { GOOGLE_INTEGRATION_PLUGIN_ID, GEMINI_MODEL_PLUGIN_ID } from '../../lib/credentialTypes';
import { GoogleOAuthCredentialEditor } from '../credentials/GoogleOAuthCredentialEditor';
import { GeminiApiKeyCredentialEditor } from '../credentials/GeminiApiKeyCredentialEditor';
import { ProviderApiKeyCredentialEditor } from '../credentials/ProviderApiKeyCredentialEditor';

export function CredentialsPanel() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [editorType, setEditorType] = useState<CredentialTypeDefinition | null>(null);
  const [editingCredential, setEditingCredential] = useState<CredentialSummary | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const { data: typesData } = useQuery({
    queryKey: ['credential-types'],
    queryFn: fetchCredentialTypes,
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['credentials'],
    queryFn: () => fetchCredentials(),
  });

  const deleteMutation = useMutation({
    mutationFn: ({ pluginId, credentialRef }: { pluginId: string; credentialRef: string }) =>
      deleteCredential(pluginId, credentialRef),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['credentials'] });
      setEditingCredential(null);
      setEditorType(null);
    },
  });

  const credentials = data?.credentials ?? [];
  const types = typesData?.types ?? [];

  useEffect(() => {
    const oauthStatus = searchParams.get('google_oauth');
    if (oauthStatus === 'connected') {
      setStatus('Google account connected successfully.');
      void queryClient.invalidateQueries({ queryKey: ['credentials'] });
      searchParams.delete('google_oauth');
      searchParams.delete('ref');
      setSearchParams(searchParams, { replace: true });
    } else if (oauthStatus) {
      setStatus(`Google OAuth failed (${oauthStatus}). Check Client ID, Secret, and redirect URL.`);
      searchParams.delete('google_oauth');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, queryClient]);

  useEffect(() => {
    const pluginId = searchParams.get('pluginId');
    const editRef = searchParams.get('edit');
    const create = searchParams.get('create');

    if (editRef && credentials.length) {
      const match = credentials.find((c) => c.credentialRef === editRef);
      if (match) {
        setEditingCredential(match);
        setEditorType(types.find((t) => t.pluginId === match.pluginId) ?? null);
      }
    } else if (create && pluginId) {
      const typeDef = types.find((t) => t.pluginId === pluginId);
      if (typeDef) {
        setEditorType(typeDef);
        setEditingCredential(null);
      }
    } else if (create) {
      const googleType = types.find((t) => t.pluginId === GOOGLE_INTEGRATION_PLUGIN_ID);
      if (googleType) {
        setEditorType(googleType);
        setEditingCredential(null);
      }
    }
  }, [searchParams, credentials, types]);

  const grouped = useMemo(() => {
    return credentials.reduce<Record<string, CredentialSummary[]>>((acc, cred) => {
      const key = cred.pluginId;
      acc[key] = acc[key] ?? [];
      acc[key].push(cred);
      return acc;
    }, {});
  }, [credentials]);

  function openCreate(typeDef: CredentialTypeDefinition) {
    setEditorType(typeDef);
    setEditingCredential(null);
  }

  function openEdit(cred: CredentialSummary) {
    setEditingCredential(cred);
    setEditorType(types.find((t) => t.pluginId === cred.pluginId) ?? null);
  }

  function closeEditor() {
    setEditorType(null);
    setEditingCredential(null);
  }

  function refreshList() {
    void queryClient.invalidateQueries({ queryKey: ['credentials'] });
  }

  return (
    <div className="credentials-panel">
      <div className="credentials-panel-header">
        <h2>Your credentials</h2>
        <div className="credentials-create-buttons">
          {types.map((typeDef) => (
            <button
              key={typeDef.pluginId}
              type="button"
              className="btn-secondary"
              onClick={() => openCreate(typeDef)}
            >
              + {typeDef.label}
            </button>
          ))}
        </div>
      </div>

      {status && <p className="panel-hint">{status}</p>}
      {isLoading && <p className="muted">Loading credentials…</p>}
      {error && <p className="auth-error">{error instanceof Error ? error.message : String(error)}</p>}

      {!isLoading && credentials.length === 0 && (
        <div className="credentials-empty">
          <p>No credentials yet. Create one to connect Gmail, Sheets, Gemini, or provider webhooks.</p>
        </div>
      )}

      <div className="credentials-list">
        {Object.entries(grouped).map(([pluginId, items]) => {
          const typeDef = types.find((t) => t.pluginId === pluginId);
          return (
            <section key={pluginId} className="credentials-group">
              <h3>{typeDef?.label ?? pluginId}</h3>
              <ul>
                {items.map((cred) => (
                  <li key={cred.credentialRef} className="credentials-list-item">
                    <button type="button" className="credentials-list-main" onClick={() => openEdit(cred)}>
                      <strong>{cred.name}</strong>
                      <span className="muted">{cred.credentialRef}</span>
                      <span className={`credential-status ${cred.connected ? 'connected' : 'disconnected'}`}>
                        {cred.connected
                          ? cred.email
                            ? `Connected · ${cred.email}`
                            : 'Connected'
                          : 'Not connected'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn-danger-text"
                      onClick={() => {
                        if (confirm(`Delete credential "${cred.name}"?`)) {
                          deleteMutation.mutate({
                            pluginId: cred.pluginId,
                            credentialRef: cred.credentialRef,
                          });
                        }
                      }}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {editorType && (
        <div className="credential-modal-backdrop" onClick={closeEditor}>
          <div className="credential-modal" onClick={(e) => e.stopPropagation()}>
            <header className="credential-modal-header">
              <div>
                <h3>{editingCredential ? editingCredential.name : `New ${editorType.label}`}</h3>
                <p className="muted">{editorType.description}</p>
              </div>
              <button type="button" className="btn-icon" onClick={closeEditor} aria-label="Close">
                ×
              </button>
            </header>

            {editorType.pluginId === GOOGLE_INTEGRATION_PLUGIN_ID ? (
              <GoogleOAuthCredentialEditor
                credential={editingCredential ?? undefined}
                onSaved={refreshList}
              />
            ) : editorType.pluginId === GEMINI_MODEL_PLUGIN_ID ? (
              <GeminiApiKeyCredentialEditor
                credential={editingCredential ?? undefined}
                onSaved={refreshList}
              />
            ) : (
              <ProviderApiKeyCredentialEditor
                typeDef={editorType}
                credentialRef={editingCredential?.credentialRef}
                credentialName={editingCredential?.name}
                onSaved={refreshList}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchCredentialTypes,
  fetchCredentials,
  type CredentialSummary,
  type CredentialTypeDefinition,
} from '../../api';
import { GOOGLE_INTEGRATION_PLUGIN_ID, GEMINI_MODEL_PLUGIN_ID, FALLBACK_CREDENTIAL_TYPES } from '../../lib/credentialTypes';
import { GoogleOAuthCredentialEditor } from './GoogleOAuthCredentialEditor';
import { GeminiApiKeyCredentialEditor } from './GeminiApiKeyCredentialEditor';
import { ProviderApiKeyCredentialEditor } from './ProviderApiKeyCredentialEditor';

interface CredentialEditorOverlayProps {
  pluginId: string;
  credentialRef?: string;
  returnTo?: string;
  onClose: () => void;
  onSaved: (credentialRef: string) => void;
}

export function CredentialEditorOverlay({
  pluginId,
  credentialRef,
  returnTo,
  onClose,
  onSaved,
}: CredentialEditorOverlayProps) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(credentialRef);

  const {
    data: typesData,
    isLoading: typesLoading,
    isError: typesError,
    error: typesFetchError,
  } = useQuery({
    queryKey: ['credential-types'],
    queryFn: fetchCredentialTypes,
  });

  const typeDef =
    typesData?.types.find((t) => t.pluginId === pluginId) ??
    FALLBACK_CREDENTIAL_TYPES.find((t) => t.pluginId === pluginId);

  const { data: credentialsData } = useQuery({
    queryKey: ['credentials', pluginId],
    queryFn: () => fetchCredentials(pluginId),
    enabled: isEdit,
  });

  const credential = credentialsData?.credentials.find(
    (c) => c.credentialRef === credentialRef
  );

  function handleSaved(ref: string) {
    void queryClient.invalidateQueries({ queryKey: ['credentials', pluginId] });
    onSaved(ref);
  }

  return (
    <div className="credential-inline-overlay-backdrop" onClick={onClose}>
      <div className="credential-inline-overlay" onClick={(e) => e.stopPropagation()}>
        <header className="credential-inline-overlay-header">
          <div>
            <h4>{isEdit ? credential?.name ?? 'Edit credential' : `New ${typeDef?.label ?? 'credential'}`}</h4>
            {typeDef?.description && <p className="muted">{typeDef.description}</p>}
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        {typesLoading && !typeDef ? (
          <p className="muted">Loading credential types…</p>
        ) : typesError && !typeDef ? (
          <p className="muted">
            Could not load credential types:{' '}
            {typesFetchError instanceof Error ? typesFetchError.message : 'Request failed'}.
            Log in again if you are using an HTTPS tunnel.
          </p>
        ) : pluginId === GOOGLE_INTEGRATION_PLUGIN_ID ? (
          <GoogleOAuthCredentialEditor
            credential={credential}
            returnTo={returnTo}
            onSaved={() => credentialRef && handleSaved(credentialRef)}
            onCreated={handleSaved}
          />
        ) : pluginId === GEMINI_MODEL_PLUGIN_ID ? (
          <GeminiApiKeyCredentialEditor
            credential={credential}
            onSaved={() => credentialRef && handleSaved(credentialRef)}
            onCreated={handleSaved}
          />
        ) : typeDef ? (
          <ProviderApiKeyCredentialEditor
            typeDef={typeDef}
            credentialRef={credentialRef}
            credentialName={credential?.name}
            onSaved={() => credentialRef && handleSaved(credentialRef)}
            onCreated={handleSaved}
          />
        ) : (
          <p className="muted">Unknown credential type.</p>
        )}
      </div>
    </div>
  );
}

export function resolveCredentialType(
  types: CredentialTypeDefinition[] | undefined,
  pluginId: string
): CredentialTypeDefinition | undefined {
  return types?.find((t) => t.pluginId === pluginId);
}

export type { CredentialSummary };

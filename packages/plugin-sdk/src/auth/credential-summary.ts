import type { CredentialSummary, PluginCredential } from '../types.js';

function readScopes(data: Record<string, unknown>): string[] {
  return Array.isArray(data.scopes) ? data.scopes.map(String) : [];
}

function hasDriveScope(scopes: string[]): boolean {
  return scopes.some((scope) => scope.includes('drive'));
}

export function summarizeCredential(
  pluginId: string,
  credentialRef: string,
  credential: PluginCredential,
  updatedAt?: string
): CredentialSummary {
  const data = credential.data;
  const scopes = readScopes(data);
  const name =
    typeof data.name === 'string' && data.name.trim()
      ? data.name.trim()
      : credentialRef;
  const hasTokens =
    typeof data.accessToken === 'string' &&
    data.accessToken.length > 0 &&
    typeof data.refreshToken === 'string' &&
    data.refreshToken.length > 0;
  const hasApiSecret =
    typeof data.authToken === 'string' ||
    typeof data.appSecret === 'string' ||
    typeof data.publicKey === 'string' ||
    (typeof data.apiKey === 'string' && data.apiKey.length > 0);
  const connected =
    credential.type === 'oauth2'
      ? hasTokens
      : credential.type === 'api_key'
        ? hasApiSecret
        : Object.keys(data).length > 0;
  const driveScopeGranted = hasDriveScope(scopes);
  const needsDriveReauth =
    pluginId === 'integration.google' && credential.type === 'oauth2' && connected && !driveScopeGranted;

  return {
    pluginId,
    credentialRef,
    credentialType: credential.type,
    name,
    connected,
    email: typeof data.email === 'string' ? data.email : undefined,
    updatedAt,
    hasDriveScope: driveScopeGranted,
    needsDriveReauth,
  };
}

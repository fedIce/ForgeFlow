export const GOOGLE_INTEGRATION_PLUGIN_ID = 'integration.google';

export const GOOGLE_DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  GOOGLE_DRIVE_READONLY_SCOPE,
  'openid',
  'email',
  'profile',
] as const;

export function googleWorkspaceScopeString(): string {
  return GOOGLE_WORKSPACE_SCOPES.join(' ');
}

export function credentialHasDriveScope(scopes: unknown): boolean {
  if (!Array.isArray(scopes)) return false;
  return scopes.some((scope) => {
    const value = String(scope);
    return (
      value === GOOGLE_DRIVE_READONLY_SCOPE ||
      value === 'https://www.googleapis.com/auth/drive' ||
      value.includes('drive.readonly') ||
      value.includes('drive.metadata.readonly')
    );
  });
}

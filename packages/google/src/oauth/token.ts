export interface GoogleOAuthCredentialData {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  email?: string;
  scopes?: string[];
}

export interface GoogleOAuthClientConfig {
  clientId: string;
  clientSecret: string;
}

export function readGoogleCredentialData(
  data: Record<string, unknown> | undefined
): GoogleOAuthCredentialData | null {
  if (!data) return null;
  const accessToken = String(data.accessToken ?? '');
  const refreshToken = String(data.refreshToken ?? '');
  const expiresAt = String(data.expiresAt ?? '');
  if (!accessToken || !refreshToken) return null;
  return {
    accessToken,
    refreshToken,
    expiresAt,
    email: data.email ? String(data.email) : undefined,
    scopes: Array.isArray(data.scopes) ? data.scopes.map(String) : undefined,
  };
}

export function isAccessTokenExpired(expiresAt: string, skewMs = 60_000): boolean {
  if (!expiresAt) return true;
  const expires = Date.parse(expiresAt);
  if (Number.isNaN(expires)) return true;
  return Date.now() + skewMs >= expires;
}

export async function refreshGoogleAccessToken(
  refreshToken: string,
  config: GoogleOAuthClientConfig
): Promise<{ accessToken: string; expiresAt: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google token refresh failed: ${err}`);
  }

  const body = (await res.json()) as { access_token: string; expires_in?: number };
  const expiresIn = body.expires_in ?? 3600;
  return {
    accessToken: body.access_token,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

export async function resolveGoogleAccessToken(input: {
  credentialData: Record<string, unknown> | undefined;
  clientConfig: GoogleOAuthClientConfig;
  persist?: (updated: GoogleOAuthCredentialData) => Promise<void>;
}): Promise<string> {
  const parsed = readGoogleCredentialData(input.credentialData);
  if (!parsed) {
    throw new Error('Google Workspace is not connected. Connect Google in the node settings.');
  }

  if (!isAccessTokenExpired(parsed.expiresAt)) {
    return parsed.accessToken;
  }

  const refreshed = await refreshGoogleAccessToken(parsed.refreshToken, input.clientConfig);
  const updated: GoogleOAuthCredentialData = {
    ...parsed,
    accessToken: refreshed.accessToken,
    expiresAt: refreshed.expiresAt,
  };

  if (input.persist) {
    await input.persist(updated);
  }

  return updated.accessToken;
}

export function getGoogleOAuthClientConfig(): GoogleOAuthClientConfig {
  const clientId =
    process.env.GOOGLE_WORKSPACE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID ?? '';
  const clientSecret =
    process.env.GOOGLE_WORKSPACE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET ?? '';
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth client is not configured');
  }
  return { clientId, clientSecret };
}

export function resolveGoogleOAuthClientConfigFromCredential(
  data: Record<string, unknown> | undefined
): GoogleOAuthClientConfig | null {
  const clientId = String(data?.clientId ?? '').trim();
  const clientSecret = String(data?.clientSecret ?? '').trim();
  if (clientId && clientSecret) {
    return { clientId, clientSecret };
  }
  try {
    return getGoogleOAuthClientConfig();
  } catch {
    return null;
  }
}

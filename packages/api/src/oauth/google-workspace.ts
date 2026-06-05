import { randomBytes } from 'node:crypto';
import { googleWorkspaceScopeString } from '@flowforge/google';

const WORKSPACE_STATE_TTL_MS = 10 * 60 * 1000;

interface WorkspaceOAuthState {
  tenantId: string;
  credentialRef: string;
  userId: string;
  returnTo: string;
  expiresAt: number;
}

const pendingWorkspaceStates = new Map<string, WorkspaceOAuthState>();

export function createWorkspaceOAuthState(input: {
  tenantId: string;
  credentialRef: string;
  userId: string;
  returnTo?: string;
}): string {
  const state = randomBytes(16).toString('hex');
  pendingWorkspaceStates.set(state, {
    ...input,
    returnTo: input.returnTo ?? '/dashboard/credentials',
    expiresAt: Date.now() + WORKSPACE_STATE_TTL_MS,
  });
  return state;
}

export function consumeWorkspaceOAuthState(state: string): WorkspaceOAuthState | null {
  const entry = pendingWorkspaceStates.get(state);
  pendingWorkspaceStates.delete(state);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) return null;
  return entry;
}

export function getWorkspaceOAuthApiBase(): string {
  return process.env.OAUTH_API_BASE ?? 'http://localhost:3001';
}

export function getWorkspaceOAuthRedirectBase(): string {
  return process.env.OAUTH_REDIRECT_BASE ?? 'http://localhost:5173';
}

export function getWorkspaceOAuthRedirectUri(): string {
  return `${getWorkspaceOAuthApiBase()}/api/oauth/google/workspace/callback`;
}

export function getWorkspaceOAuthClientConfig(): { clientId: string; clientSecret: string } | null {
  const clientId =
    process.env.GOOGLE_WORKSPACE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID ?? '';
  const clientSecret =
    process.env.GOOGLE_WORKSPACE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET ?? '';
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function getGoogleWorkspaceAuthUrl(
  state: string,
  config: { clientId: string; clientSecret: string }
): string {
  const redirectUri = getWorkspaceOAuthRedirectUri();
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: googleWorkspaceScopeString(),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleWorkspaceCode(
  code: string,
  config: { clientId: string; clientSecret: string }
): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  email?: string;
  scopes: string[];
}> {
  const redirectUri = getWorkspaceOAuthRedirectUri();
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed: ${await tokenRes.text()}`);
  }

  const tokenBody = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  let email: string | undefined;
  try {
    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    });
    if (profileRes.ok) {
      const profile = (await profileRes.json()) as { email?: string };
      email = profile.email;
    }
  } catch {
    /* optional profile lookup */
  }

  const expiresIn = tokenBody.expires_in ?? 3600;
  return {
    accessToken: tokenBody.access_token,
    refreshToken: tokenBody.refresh_token ?? '',
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    email,
    scopes: tokenBody.scope?.split(' ') ?? googleWorkspaceScopeString().split(' '),
  };
}

export function resolveOAuthClientConfigFromCredentialData(
  data: Record<string, unknown> | undefined
): { clientId: string; clientSecret: string } | null {
  const clientId = String(data?.clientId ?? '').trim();
  const clientSecret = String(data?.clientSecret ?? '').trim();
  if (clientId && clientSecret) {
    return { clientId, clientSecret };
  }
  return getWorkspaceOAuthClientConfig();
}

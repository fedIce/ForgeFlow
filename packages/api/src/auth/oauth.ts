import { randomBytes } from 'node:crypto';

export type OAuthProvider = 'google' | 'github';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const pendingStates = new Map<string, { provider: OAuthProvider; expiresAt: number }>();

export function createOAuthState(provider: OAuthProvider): string {
  const state = randomBytes(16).toString('hex');
  pendingStates.set(state, { provider, expiresAt: Date.now() + OAUTH_STATE_TTL_MS });
  return state;
}

export function consumeOAuthState(state: string, provider: OAuthProvider): boolean {
  const entry = pendingStates.get(state);
  pendingStates.delete(state);
  if (!entry) return false;
  if (entry.provider !== provider) return false;
  if (entry.expiresAt < Date.now()) return false;
  return true;
}

export function getOAuthRedirectBase(): string {
  return process.env.OAUTH_REDIRECT_BASE ?? 'http://localhost:5173';
}

export function getOAuthApiBase(): string {
  return process.env.OAUTH_API_BASE ?? 'http://localhost:3001';
}

export function getGoogleAuthUrl(state: string): string | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return null;
  const redirectUri = `${getOAuthApiBase()}/api/auth/oauth/google/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function getGitHubAuthUrl(state: string): string | null {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) return null;
  const redirectUri = `${getOAuthApiBase()}/api/auth/oauth/github/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'user:email',
    state,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export async function exchangeGoogleCode(code: string): Promise<{
  sub: string;
  email: string;
  name?: string;
} | null> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const redirectUri = `${getOAuthApiBase()}/api/auth/oauth/google/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) return null;
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return null;

  const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!profileRes.ok) return null;
  const profile = (await profileRes.json()) as { sub?: string; email?: string; name?: string };
  if (!profile.sub || !profile.email) return null;
  return { sub: profile.sub, email: profile.email, name: profile.name };
}

export async function exchangeGitHubCode(code: string): Promise<{
  sub: string;
  email: string;
  name?: string;
} | null> {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const redirectUri = `${getOAuthApiBase()}/api/auth/oauth/github/callback`;
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!tokenRes.ok) return null;
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) return null;

  const profileRes = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: 'application/vnd.github+json',
    },
  });
  if (!profileRes.ok) return null;
  const profile = (await profileRes.json()) as { id?: number; login?: string; email?: string; name?: string };

  let email = profile.email;
  if (!email) {
    const emailRes = await fetch('https://api.github.com/user/emails', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
      },
    });
    if (emailRes.ok) {
      const emails = (await emailRes.json()) as Array<{ email: string; primary?: boolean }>;
      email = emails.find((e) => e.primary)?.email ?? emails[0]?.email;
    }
  }

  if (!profile.id || !email) return null;
  return { sub: String(profile.id), email, name: profile.name ?? profile.login };
}

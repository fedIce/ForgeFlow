import { SignJWT, jwtVerify } from 'jose';

export interface AuthTokenPayload {
  sub: string;
  tenantId: string;
  email: string;
  role: string;
  displayName?: string;
}

const COOKIE_NAME = 'flowforge_token';
const TOKEN_TTL = '7d';

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET ?? 'dev-jwt-secret-change-in-production';
  return new TextEncoder().encode(secret);
}

export function getAuthCookieName(): string {
  return COOKIE_NAME;
}

export async function signAuthToken(payload: AuthTokenPayload): Promise<string> {
  return new SignJWT({
    tenantId: payload.tenantId,
    email: payload.email,
    role: payload.role,
    displayName: payload.displayName,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(TOKEN_TTL)
    .sign(getSecret());
}

export async function verifyAuthToken(token: string): Promise<AuthTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    const sub = payload.sub;
    if (!sub || typeof sub !== 'string') return null;
    return {
      sub,
      tenantId: String(payload.tenantId ?? ''),
      email: String(payload.email ?? ''),
      role: String(payload.role ?? 'member'),
      displayName: payload.displayName ? String(payload.displayName) : undefined,
    };
  } catch {
    return null;
  }
}

export function authCookieOptions(): {
  httpOnly: boolean;
  sameSite: 'lax';
  secure: boolean;
  maxAge: number;
  path: string;
} {
  const studioOrigin = process.env.STUDIO_ORIGIN ?? '';
  const secure =
    process.env.NODE_ENV === 'production' ||
    process.env.AUTH_COOKIE_SECURE === 'true' ||
    studioOrigin.startsWith('https://');

  return {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

import { Router, type Request, type Response } from 'express';
import type { AuthStore } from './store.js';
import { authCookieOptions, getAuthCookieName, signAuthToken } from './jwt.js';
import { requireAuth } from './middleware.js';
import {
  consumeOAuthState,
  createOAuthState,
  exchangeGitHubCode,
  exchangeGoogleCode,
  getGitHubAuthUrl,
  getGoogleAuthUrl,
  type OAuthProvider,
} from './oauth.js';

function serializeUser(user: {
  id: string;
  tenantId: string;
  email: string;
  displayName?: string;
  role: string;
  oauthProviders?: string[];
}) {
  return {
    id: user.id,
    tenantId: user.tenantId,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    oauthProviders: user.oauthProviders ?? [],
  };
}

async function setAuthCookie(res: Response, user: {
  id: string;
  tenantId: string;
  email: string;
  displayName?: string;
  role: string;
}): Promise<void> {
  const token = await signAuthToken({
    sub: user.id,
    tenantId: user.tenantId,
    email: user.email,
    role: user.role,
    displayName: user.displayName,
  });
  res.cookie(getAuthCookieName(), token, authCookieOptions());
}

export function createAuthRouter(authStore: AuthStore): Router {
  const router = Router();

  router.post('/register', async (req: Request, res: Response) => {
    try {
      const { email, password, displayName } = req.body as {
        email?: string;
        password?: string;
        displayName?: string;
      };
      if (!email || !password || password.length < 6) {
        res.status(400).json({ error: 'Email and password (min 6 chars) required' });
        return;
      }
      const user = await authStore.register({ email, password, displayName });
      await setAuthCookie(res, user);
      res.status(201).json({ user: serializeUser(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password required' });
        return;
      }
      const user = await authStore.login({ email, password });
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }
      await setAuthCookie(res, user);
      res.json({ user: serializeUser(user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/logout', (_req, res) => {
    res.clearCookie(getAuthCookieName(), { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, async (req: Request, res: Response) => {
    const user = await authStore.getUser(req.auth!.sub);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }
    res.json({ user: serializeUser(user) });
  });

  router.patch('/me', requireAuth, async (req: Request, res: Response) => {
    const { displayName } = req.body as { displayName?: string };
    const user = await authStore.updateProfile(req.auth!.sub, { displayName });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    await setAuthCookie(res, user);
    res.json({ user: serializeUser(user) });
  });

  router.get('/oauth/:provider', (req: Request, res: Response) => {
    const provider = req.params.provider as OAuthProvider;
    if (provider !== 'google' && provider !== 'github') {
      res.status(400).json({ error: 'Unsupported OAuth provider' });
      return;
    }
    const state = createOAuthState(provider);
    const url =
      provider === 'google' ? getGoogleAuthUrl(state) : getGitHubAuthUrl(state);
    if (!url) {
      res.status(503).json({
        error: `${provider} OAuth is not configured. Set ${provider.toUpperCase()}_CLIENT_ID and SECRET.`,
      });
      return;
    }
    res.redirect(url);
  });

  router.get('/oauth/:provider/callback', async (req: Request, res: Response) => {
    const provider = req.params.provider as OAuthProvider;
    const code = String(req.query.code ?? '');
    const state = String(req.query.state ?? '');
    const base = process.env.OAUTH_REDIRECT_BASE ?? 'http://localhost:5173';

    if (!code || !consumeOAuthState(state, provider)) {
      res.redirect(`${base}/login?error=oauth_state`);
      return;
    }

    const profile =
      provider === 'google'
        ? await exchangeGoogleCode(code)
        : await exchangeGitHubCode(code);

    if (!profile) {
      res.redirect(`${base}/login?error=oauth_exchange`);
      return;
    }

    const user = await authStore.findOrCreateOAuthUser({
      provider,
      providerSubject: profile.sub,
      email: profile.email,
      displayName: profile.name,
    });
    await setAuthCookie(res, user);
    res.redirect(`${base}/dashboard`);
  });

  return router;
}

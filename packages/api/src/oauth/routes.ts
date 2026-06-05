import { Router, type Request, type Response } from 'express';
import { GOOGLE_INTEGRATION_PLUGIN_ID } from '@flowforge/google';
import type { CredentialStore } from '@flowforge/plugin-sdk';
import {
  consumeWorkspaceOAuthState,
  createWorkspaceOAuthState,
  exchangeGoogleWorkspaceCode,
  getGoogleWorkspaceAuthUrl,
  getWorkspaceOAuthRedirectBase,
  getWorkspaceOAuthRedirectUri,
  resolveOAuthClientConfigFromCredentialData,
} from './google-workspace.js';

export function createGoogleWorkspaceOAuthRouter(deps: {
  credentialStore: CredentialStore;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}): Router {
  const router = Router();

  router.get('/redirect-uri', (_req: Request, res: Response) => {
    res.json({ redirectUri: getWorkspaceOAuthRedirectUri() });
  });

  router.get('/connect', deps.requireAuth, async (req: Request, res: Response) => {
    const tenantId = req.auth?.tenantId;
    const userId = req.auth?.sub;
    if (!tenantId || !userId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const credentialRef = String(req.query.credentialRef ?? 'default').trim() || 'default';
    const returnTo = String(req.query.returnTo ?? '/dashboard/credentials').trim() || '/dashboard/credentials';

    const credential = await deps.credentialStore.get(
      tenantId,
      GOOGLE_INTEGRATION_PLUGIN_ID,
      credentialRef
    );
    const clientConfig = resolveOAuthClientConfigFromCredentialData(credential?.data);
    if (!clientConfig) {
      res.status(400).json({
        error:
          'Save Client ID and Client Secret on this credential first (Credentials dashboard), then sign in with Google.',
      });
      return;
    }

    const state = createWorkspaceOAuthState({ tenantId, credentialRef, userId, returnTo });
    const url = getGoogleWorkspaceAuthUrl(state, clientConfig);
    res.redirect(url);
  });

  router.get('/callback', async (req: Request, res: Response) => {
    try {
      const code = String(req.query.code ?? '');
      const state = String(req.query.state ?? '');
      const base = getWorkspaceOAuthRedirectBase();

      if (!code || !state) {
        res.redirect(`${base}/dashboard/credentials?google_oauth=error`);
        return;
      }

      const pending = consumeWorkspaceOAuthState(state);
      if (!pending) {
        res.redirect(`${base}/dashboard/credentials?google_oauth=state`);
        return;
      }

      const existing = await deps.credentialStore.get(
        pending.tenantId,
        GOOGLE_INTEGRATION_PLUGIN_ID,
        pending.credentialRef
      );
      const clientConfig = resolveOAuthClientConfigFromCredentialData(existing?.data);
      if (!clientConfig) {
        res.redirect(`${base}${pending.returnTo}?google_oauth=config`);
        return;
      }

      const tokens = await exchangeGoogleWorkspaceCode(code, clientConfig);
      if (!tokens.refreshToken) {
        res.redirect(`${base}${pending.returnTo}?google_oauth=no_refresh`);
        return;
      }

      await deps.credentialStore.set(
        pending.tenantId,
        GOOGLE_INTEGRATION_PLUGIN_ID,
        pending.credentialRef,
        {
          ref: pending.credentialRef,
          type: 'oauth2',
          data: {
            ...(existing?.data ?? {}),
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            expiresAt: tokens.expiresAt,
            email: tokens.email,
            scopes: tokens.scopes,
          },
        }
      );

      res.redirect(`${base}${pending.returnTo}?google_oauth=connected&ref=${encodeURIComponent(pending.credentialRef)}`);
    } catch {
      res.redirect(`${getWorkspaceOAuthRedirectBase()}/dashboard/credentials?google_oauth=error`);
    }
  });

  return router;
}

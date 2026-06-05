import { Router, type Request, type Response } from 'express';
import {
  GOOGLE_INTEGRATION_PLUGIN_ID,
  credentialHasDriveScope,
  listSpreadsheetTabs,
  listSpreadsheets,
  normalizeSpreadsheetId,
  resolveGoogleAccessToken,
  resolveGoogleOAuthClientConfigFromCredential,
} from '@flowforge/google';
import type { CredentialStore } from '@flowforge/plugin-sdk';

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

async function resolveGoogleTokenForTenant(
  credentialStore: CredentialStore,
  tenantId: string,
  credentialRef: string
): Promise<string> {
  const credential = await credentialStore.get(
    tenantId,
    GOOGLE_INTEGRATION_PLUGIN_ID,
    credentialRef
  );
  const clientConfig = resolveGoogleOAuthClientConfigFromCredential(credential?.data);
  if (!clientConfig) {
    throw new Error('Google credential is missing Client ID and Secret.');
  }

  return resolveGoogleAccessToken({
    credentialData: credential?.data,
    clientConfig,
    persist: async (updated) => {
      await credentialStore.set(tenantId, GOOGLE_INTEGRATION_PLUGIN_ID, credentialRef, {
        ref: credentialRef,
        type: 'oauth2',
        data: {
          ...(credential?.data ?? {}),
          ...updated,
        },
      });
    },
  });
}

export function createGoogleWorkspaceRouter(deps: {
  credentialStore: CredentialStore;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}): Router {
  const router = Router();

  router.get('/spreadsheets', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const credentialRef = String(req.query.credentialRef ?? '').trim();
      if (!credentialRef) {
        res.status(400).json({ error: 'credentialRef is required' });
        return;
      }

      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const prefetch = req.query.prefetch === 'true';
      const accessToken = await resolveGoogleTokenForTenant(
        deps.credentialStore,
        tenantId,
        credentialRef
      );

      const credential = await deps.credentialStore.get(
        tenantId,
        GOOGLE_INTEGRATION_PLUGIN_ID,
        credentialRef
      );
      if (credential && !credentialHasDriveScope(credential.data.scopes)) {
        res.status(403).json({
          error:
            'Google Drive access is not authorized for this credential. Click Sign in with Google again to grant Drive read access for spreadsheet search.',
          code: 'INSUFFICIENT_DRIVE_SCOPE',
        });
        return;
      }

      const spreadsheets = await listSpreadsheets({
        accessToken,
        query: prefetch ? undefined : q,
        pageSize: prefetch ? 100 : 25,
        maxResults: prefetch ? 500 : 25,
      });
      res.json({ spreadsheets });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/spreadsheets/:spreadsheetId/sheets', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const credentialRef = String(req.query.credentialRef ?? '').trim();
      const spreadsheetId = normalizeSpreadsheetId(paramId(req.params.spreadsheetId));
      if (!credentialRef || !spreadsheetId) {
        res.status(400).json({ error: 'credentialRef and spreadsheetId are required' });
        return;
      }

      const accessToken = await resolveGoogleTokenForTenant(
        deps.credentialStore,
        tenantId,
        credentialRef
      );
      const sheets = await listSpreadsheetTabs({ accessToken, spreadsheetId });
      res.json({ sheets });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

import { Router, type Request, type Response } from 'express';
import { GOOGLE_INTEGRATION_PLUGIN_ID } from '@flowforge/google';
import type { CredentialStore } from '@flowforge/plugin-sdk';
import { summarizeCredential } from '@flowforge/plugin-sdk';
import { handleGeminiTestConnection } from '../gemini/test-connection.js';

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0]! : value;
}

export const CREDENTIAL_TYPE_CATALOG = [
  {
    pluginId: GOOGLE_INTEGRATION_PLUGIN_ID,
    label: 'Google OAuth2',
    description: 'Gmail send and Google Sheets read/append',
    credentialType: 'oauth2',
    oauthRedirectPath: '/api/oauth/google/workspace/callback',
    compatibleNodeTypes: ['action.gmail.send', 'action.google.sheets'],
  },
  {
    pluginId: 'trigger.sms.twilio',
    label: 'Twilio SMS',
    description: 'Auth token for inbound SMS webhooks',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.sms.twilio'],
  },
  {
    pluginId: 'trigger.voice.twilio',
    label: 'Twilio Voice',
    description: 'Auth token for inbound voice webhooks',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.voice.twilio'],
  },
  {
    pluginId: 'trigger.whatsapp',
    label: 'WhatsApp',
    description: 'App secret for Meta webhook verification; optional accessToken field for outbound replies',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.whatsapp'],
  },
  {
    pluginId: 'trigger.email.inbound',
    label: 'SendGrid Inbound',
    description: 'Webhook verification key for inbound email',
    credentialType: 'api_key',
    compatibleNodeTypes: ['trigger.email.inbound'],
  },
  {
    pluginId: 'ai_model.gemini',
    label: 'Google Gemini API',
    description: 'API key for Gemini chat models used by AI agents',
    credentialType: 'api_key',
    compatibleNodeTypes: ['ai_model.gemini'],
  },
] as const;

export function createCredentialsRouter(deps: {
  credentialStore: CredentialStore;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
  apiOrigin: string;
}): Router {
  const router = Router();

  router.get('/types', deps.requireAuth, (_req: Request, res: Response) => {
    res.json({
      types: CREDENTIAL_TYPE_CATALOG.map((entry) => ({
        ...entry,
        oauthRedirectUrl:
          'oauthRedirectPath' in entry && entry.oauthRedirectPath
            ? `${deps.apiOrigin}${entry.oauthRedirectPath}`
            : undefined,
      })),
    });
  });

  router.get('/', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const pluginId = typeof req.query.pluginId === 'string' ? req.query.pluginId : undefined;
      const credentials = await deps.credentialStore.list(tenantId, pluginId);
      res.json({ credentials });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const { pluginId, credentialRef, credentialType, data, name } = req.body as {
        pluginId?: string;
        credentialRef?: string;
        credentialType?: string;
        data?: Record<string, unknown>;
        name?: string;
      };

      if (!pluginId?.trim() || !credentialRef?.trim() || !data) {
        res.status(400).json({ error: 'pluginId, credentialRef, and data are required' });
        return;
      }

      const ref = credentialRef.trim();
      const existing = await deps.credentialStore.get(tenantId, pluginId.trim(), ref);
      const mergedData = {
        ...(existing?.data ?? {}),
        ...data,
        ...(name?.trim() ? { name: name.trim() } : {}),
      };

      await deps.credentialStore.set(tenantId, pluginId.trim(), ref, {
        ref,
        type: credentialType ?? existing?.type ?? 'api_key',
        data: mergedData,
      });

      const saved = await deps.credentialStore.get(tenantId, pluginId.trim(), ref);
      res.status(existing ? 200 : 201).json({
        ok: true,
        pluginId: pluginId.trim(),
        credentialRef: ref,
        summary: saved
          ? summarizeCredential(pluginId.trim(), ref, saved)
          : undefined,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/gemini/test', deps.requireAuth, (req, res) =>
    handleGeminiTestConnection(deps, req, res)
  );

  router.get('/:pluginId/:credentialRef', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const pluginId = paramId(req.params.pluginId);
      const credentialRef = paramId(req.params.credentialRef);
      const credential = await deps.credentialStore.get(tenantId, pluginId, credentialRef);
      if (!credential) {
        res.status(404).json({ error: 'Credential not found' });
        return;
      }

      const summary = summarizeCredential(pluginId, credentialRef, credential);
      res.json({
        pluginId,
        credentialRef,
        credentialType: credential.type,
        configured: true,
        name: summary.name,
        connected: summary.connected,
        email: summary.email,
        hasClientId: Boolean(String(credential.data.clientId ?? '').trim()),
        hasClientSecret: Boolean(String(credential.data.clientSecret ?? '').trim()),
        hasApiKey: Boolean(String(credential.data.apiKey ?? '').trim()),
        hasDriveScope: summary.hasDriveScope ?? false,
        needsDriveReauth: summary.needsDriveReauth ?? false,
        fields: Object.keys(credential.data).filter(
          (key) =>
            !['clientSecret', 'accessToken', 'refreshToken', 'authToken', 'appSecret', 'apiKey'].includes(key)
        ),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete('/:pluginId/:credentialRef', deps.requireAuth, async (req: Request, res: Response) => {
    try {
      const tenantId = req.auth?.tenantId;
      if (!tenantId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const pluginId = paramId(req.params.pluginId);
      const credentialRef = paramId(req.params.credentialRef);
      await deps.credentialStore.delete(tenantId, pluginId, credentialRef);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

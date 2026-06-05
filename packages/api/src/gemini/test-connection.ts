import type { Request, Response } from 'express';
import type { CredentialStore } from '@flowforge/plugin-sdk';
import { DEFAULT_GEMINI_API_HOST, GEMINI_MODEL_PLUGIN_ID, testGeminiConnection } from './client.js';

export async function handleGeminiTestConnection(
  deps: { credentialStore: CredentialStore },
  req: Request,
  res: Response
): Promise<void> {
  try {
    const tenantId = req.auth?.tenantId;
    if (!tenantId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const body = req.body as {
      credentialRef?: string;
      apiKey?: string;
      host?: string;
      model?: string;
    };

    let apiKey = String(body.apiKey ?? '').trim();
    let host = String(body.host ?? DEFAULT_GEMINI_API_HOST).trim() || DEFAULT_GEMINI_API_HOST;

    const credentialRef = String(body.credentialRef ?? '').trim();
    if (credentialRef) {
      const credential = await deps.credentialStore.get(
        tenantId,
        GEMINI_MODEL_PLUGIN_ID,
        credentialRef
      );
      if (!credential) {
        res.status(404).json({ error: 'Credential not found' });
        return;
      }
      if (!apiKey) {
        apiKey = String(credential.data.apiKey ?? '').trim();
      }
      if (!body.host) {
        host =
          String(credential.data.host ?? DEFAULT_GEMINI_API_HOST).trim() ||
          DEFAULT_GEMINI_API_HOST;
      }
    }

    if (!apiKey) {
      res.status(400).json({ error: 'apiKey or credentialRef with stored API key is required' });
      return;
    }

    const result = await testGeminiConnection({
      apiKey,
      host,
      model: body.model,
    });

    res.json({ ok: true, model: result.model, host });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
}

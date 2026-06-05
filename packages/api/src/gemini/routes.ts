import { Router, type Request, type Response } from 'express';
import type { CredentialStore } from '@flowforge/plugin-sdk';
import { handleGeminiTestConnection } from './test-connection.js';

export function createGeminiRouter(deps: {
  credentialStore: CredentialStore;
  requireAuth: (req: Request, res: Response, next: () => void) => void;
}): Router {
  const router = Router();

  router.post('/test', deps.requireAuth, (req, res) =>
    handleGeminiTestConnection(deps, req, res)
  );

  return router;
}

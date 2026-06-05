import type { CredentialStore } from '@flowforge/plugin-sdk';
import type { CredentialReader } from '@flowforge/ingress';

export function createCredentialReader(store: CredentialStore): CredentialReader {
  return {
    async getAuthToken(tenantId, pluginId, credentialRef) {
      const credential = await store.get(tenantId, pluginId, credentialRef);
      if (!credential) return null;
      const authToken = credential.data.authToken ?? credential.data.appSecret ?? credential.data.publicKey;
      return typeof authToken === 'string' ? authToken : null;
    },
    async getSecret(tenantId, pluginId, secretRef) {
      const credential = await store.get(tenantId, pluginId, secretRef);
      if (!credential) return null;
      const secret = credential.data.verifyToken ?? credential.data.webhookSecret;
      return typeof secret === 'string' ? secret : null;
    },
    async getAccessToken(tenantId, pluginId, credentialRef) {
      const credential = await store.get(tenantId, pluginId, credentialRef);
      if (!credential) return null;
      const accessToken = credential.data.accessToken ?? credential.data.token;
      return typeof accessToken === 'string' && accessToken.trim() ? accessToken.trim() : null;
    },
  };
}

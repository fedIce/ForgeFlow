import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import type pg from 'pg';
import type { CredentialStore, CredentialSummary, PluginCredential } from '../types.js';
import { summarizeCredential } from './credential-summary.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function deriveKey(secret: string): Buffer {
  return scryptSync(secret, 'flowforge-credentials', 32);
}

export function encryptCredential(data: Record<string, unknown>, secret: string): string {
  const key = deriveKey(secret);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const plaintext = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptCredential(blob: string, secret: string): Record<string, unknown> {
  const key = deriveKey(secret);
  const buffer = Buffer.from(blob, 'base64');
  const iv = buffer.subarray(0, IV_LENGTH);
  const tag = buffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = buffer.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as Record<string, unknown>;
}

/** Returns null when the blob cannot be decrypted (wrong key or corrupted data). */
export function tryDecryptCredential(blob: string, secret: string): Record<string, unknown> | null {
  try {
    return decryptCredential(blob, secret);
  } catch {
    return null;
  }
}

export class InMemoryCredentialStore implements CredentialStore {
  private readonly store = new Map<string, PluginCredential>();

  private key(tenantId: string, pluginId: string, ref: string): string {
    return `${tenantId}:${pluginId}:${ref}`;
  }

  async get(tenantId: string, pluginId: string, ref: string): Promise<PluginCredential | null> {
    return this.store.get(this.key(tenantId, pluginId, ref)) ?? null;
  }

  async set(
    tenantId: string,
    pluginId: string,
    ref: string,
    credential: PluginCredential
  ): Promise<void> {
    this.store.set(this.key(tenantId, pluginId, ref), credential);
  }

  async delete(tenantId: string, pluginId: string, ref: string): Promise<void> {
    this.store.delete(this.key(tenantId, pluginId, ref));
  }

  async list(tenantId: string, pluginId?: string): Promise<CredentialSummary[]> {
    const prefix = `${tenantId}:`;
    const summaries: CredentialSummary[] = [];
    for (const [key, credential] of this.store.entries()) {
      if (!key.startsWith(prefix)) continue;
      const parts = key.slice(prefix.length).split(':');
      const credPluginId = parts[0]!;
      const credRef = parts.slice(1).join(':');
      if (pluginId && credPluginId !== pluginId) continue;
      summaries.push(summarizeCredential(credPluginId, credRef, credential));
    }
    return summaries.sort((a, b) => a.name.localeCompare(b.name));
  }
}

export class PostgresCredentialStore implements CredentialStore {
  constructor(
    private readonly pool: pg.Pool,
    private readonly encryptionKey: string
  ) {}

  private async ensurePluginRegistered(pluginId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO plugins (id, publisher, status) VALUES ($1, 'flowforge', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [pluginId]
    );
  }

  async get(tenantId: string, pluginId: string, ref: string): Promise<PluginCredential | null> {
    const result = await this.pool.query<{ credential_type: string; encrypted_data: string }>(
      `SELECT credential_type, encrypted_data FROM plugin_credentials
       WHERE tenant_id = $1 AND plugin_id = $2 AND credential_ref = $3`,
      [tenantId, pluginId, ref]
    );
    const row = result.rows[0];
    if (!row) return null;
    const data = tryDecryptCredential(row.encrypted_data, this.encryptionKey);
    if (!data) {
      console.warn(
        `[credentials] Could not decrypt ${pluginId}/${ref} — encryption key may have changed; re-save this credential.`
      );
      return null;
    }
    return {
      ref,
      type: row.credential_type,
      data,
    };
  }

  async set(
    tenantId: string,
    pluginId: string,
    ref: string,
    credential: PluginCredential
  ): Promise<void> {
    await this.ensurePluginRegistered(pluginId);
    const encrypted = encryptCredential(credential.data, this.encryptionKey);
    await this.pool.query(
      `INSERT INTO plugin_credentials (tenant_id, plugin_id, credential_ref, credential_type, encrypted_data)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, plugin_id, credential_ref)
       DO UPDATE SET credential_type = $4, encrypted_data = $5, updated_at = NOW()`,
      [tenantId, pluginId, ref, credential.type, encrypted]
    );
  }

  async delete(tenantId: string, pluginId: string, ref: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM plugin_credentials WHERE tenant_id = $1 AND plugin_id = $2 AND credential_ref = $3`,
      [tenantId, pluginId, ref]
    );
  }

  async list(tenantId: string, pluginId?: string): Promise<CredentialSummary[]> {
    const result = pluginId
      ? await this.pool.query<{
          plugin_id: string;
          credential_ref: string;
          credential_type: string;
          encrypted_data: string;
          updated_at: Date;
        }>(
          `SELECT plugin_id, credential_ref, credential_type, encrypted_data, updated_at
           FROM plugin_credentials
           WHERE tenant_id = $1 AND plugin_id = $2
           ORDER BY updated_at DESC`,
          [tenantId, pluginId]
        )
      : await this.pool.query<{
          plugin_id: string;
          credential_ref: string;
          credential_type: string;
          encrypted_data: string;
          updated_at: Date;
        }>(
          `SELECT plugin_id, credential_ref, credential_type, encrypted_data, updated_at
           FROM plugin_credentials
           WHERE tenant_id = $1
           ORDER BY updated_at DESC`,
          [tenantId]
        );

    return result.rows.flatMap((row) => {
      const data = tryDecryptCredential(row.encrypted_data, this.encryptionKey);
      if (!data) {
        console.warn(
          `[credentials] Skipping ${row.plugin_id}/${row.credential_ref} in list — encryption key may have changed.`
        );
        return [];
      }
      return [
        summarizeCredential(
          row.plugin_id,
          row.credential_ref,
          {
            ref: row.credential_ref,
            type: row.credential_type,
            data,
          },
          row.updated_at.toISOString()
        ),
      ];
    });
  }
}

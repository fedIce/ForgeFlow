import type pg from 'pg';
import type { PluginCatalogEntry, PluginCatalogStore, PluginCategory, PluginManifest } from '../types.js';

export class InMemoryPluginCatalogStore implements PluginCatalogStore {
  private readonly entries = new Map<string, PluginCatalogEntry>();
  private readonly installs = new Map<string, Set<string>>();

  async publish(entry: PluginCatalogEntry): Promise<void> {
    const key = `${entry.pluginId}@${entry.version}`;
    this.entries.set(key, entry);
  }

  async get(pluginId: string, version?: string): Promise<PluginCatalogEntry | null> {
    if (version) {
      return this.entries.get(`${pluginId}@${version}`) ?? null;
    }
    const matches = [...this.entries.values()]
      .filter((e) => e.pluginId === pluginId)
      .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
    return matches[0] ?? null;
  }

  install(tenantId: string, pluginId: string): void {
    const set = this.installs.get(tenantId) ?? new Set();
    set.add(pluginId);
    this.installs.set(tenantId, set);
  }

  async listByCategory(tenantId: string, category?: PluginCategory): Promise<PluginCatalogEntry[]> {
    const installed = this.installs.get(tenantId) ?? new Set();
    return [...this.entries.values()].filter(
      (e) =>
        (installed.size === 0 || installed.has(e.pluginId)) &&
        (!category || e.manifest.category === category)
    );
  }

  async listInstalled(tenantId: string): Promise<PluginCatalogEntry[]> {
    const installed = this.installs.get(tenantId) ?? new Set();
    const results: PluginCatalogEntry[] = [];
    for (const pluginId of installed) {
      const entry = await this.get(pluginId);
      if (entry) results.push(entry);
    }
    return results;
  }
}

export class PostgresPluginCatalogStore implements PluginCatalogStore {
  constructor(private readonly pool: pg.Pool) {}

  async publish(entry: PluginCatalogEntry): Promise<void> {
    await this.pool.query(
      `INSERT INTO plugins (id, publisher, status) VALUES ($1, $2, 'active')
       ON CONFLICT (id) DO UPDATE SET updated_at = NOW()`,
      [entry.pluginId, entry.publisher ?? 'local']
    );

    await this.pool.query(
      `INSERT INTO plugin_versions (plugin_id, version, manifest, schema_version, published_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        entry.pluginId,
        entry.version,
        JSON.stringify(entry.manifest),
        '1.0.0',
        entry.publishedAt,
      ]
    );
  }

  async get(pluginId: string, version?: string): Promise<PluginCatalogEntry | null> {
    const result = version
      ? await this.pool.query<{ version: string; manifest: PluginManifest; published_at: Date }>(
          `SELECT version, manifest, published_at FROM plugin_versions
           WHERE plugin_id = $1 AND version = $2`,
          [pluginId, version]
        )
      : await this.pool.query<{ version: string; manifest: PluginManifest; published_at: Date }>(
          `SELECT version, manifest, published_at FROM plugin_versions
           WHERE plugin_id = $1 ORDER BY published_at DESC LIMIT 1`,
          [pluginId]
        );

    const row = result.rows[0];
    if (!row) return null;

    return {
      pluginId,
      version: row.version,
      manifest: row.manifest,
      publishedAt: row.published_at.toISOString(),
    };
  }

  async listByCategory(tenantId: string, category?: PluginCategory): Promise<PluginCatalogEntry[]> {
    const result = await this.pool.query<{ plugin_id: string; version: string; manifest: PluginManifest; published_at: Date }>(
      `SELECT pv.plugin_id, pv.version, pv.manifest, pv.published_at
       FROM plugin_versions pv
       JOIN tenant_plugin_installs tpi ON tpi.plugin_id = pv.plugin_id
       WHERE tpi.tenant_id = $1
       ${category ? `AND pv.manifest->>'category' = $2` : ''}
       ORDER BY pv.published_at DESC`,
      category ? [tenantId, category] : [tenantId]
    );

    return result.rows.map((row) => ({
      pluginId: row.plugin_id,
      version: row.version,
      manifest: row.manifest,
      publishedAt: row.published_at.toISOString(),
    }));
  }

  async listInstalled(tenantId: string): Promise<PluginCatalogEntry[]> {
    const result = await this.pool.query<{ plugin_id: string }>(
      `SELECT plugin_id FROM tenant_plugin_installs WHERE tenant_id = $1`,
      [tenantId]
    );

    const entries: PluginCatalogEntry[] = [];
    for (const row of result.rows) {
      const entry = await this.get(row.plugin_id);
      if (entry) entries.push(entry);
    }
    return entries;
  }

  async install(tenantId: string, pluginId: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO tenant_plugin_installs (tenant_id, plugin_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [tenantId, pluginId]
    );
  }
}

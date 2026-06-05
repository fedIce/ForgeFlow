import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { createPool } from '@flowforge/storage';
import {
  CompositeNodeExecutor,
  InMemoryPluginCatalogStore,
  manifestValidator,
  PluginTestHarness,
  PostgresPluginCatalogStore,
} from '@flowforge/plugin-sdk';
import { createBuiltinRegistry } from '@flowforge/plugins';
import type { PluginManifest } from '@flowforge/plugin-sdk';

export function loadManifest(pluginPath: string): PluginManifest {
  const manifestPath = statSync(pluginPath).isDirectory()
    ? join(pluginPath, 'manifest.json')
    : pluginPath;
  return JSON.parse(readFileSync(manifestPath, 'utf-8')) as PluginManifest;
}

export function cmdValidate(pluginPath: string): { ok: boolean; errors?: string[] } {
  try {
    const manifest = loadManifest(pluginPath);
    manifestValidator.validateManifest(manifest);
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [message] };
  }
}

export function cmdTest(pluginPath: string): { ok: boolean; message: string } {
  const result = cmdValidate(pluginPath);
  if (!result.ok) {
    return { ok: false, message: result.errors?.join('; ') ?? 'Validation failed' };
  }
  const manifest = loadManifest(pluginPath);
  if (!manifest.inputs.properties || !manifest.outputs.properties) {
    return { ok: false, message: 'Manifest missing I/O schema properties' };
  }
  return { ok: true, message: `Manifest ${manifest.id}@${manifest.version} is valid` };
}

export async function cmdRun(options: {
  fixture: string;
  databaseUrl?: string;
}): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const registry = createBuiltinRegistry();
  const executor = new CompositeNodeExecutor({ registry });
  const harness = new PluginTestHarness({ executor });

  const payloads: Record<string, Record<string, unknown>> = {
    'linear-workflow': { customer_name: 'Alice', party_size: 4 },
    'branch-workflow': { amount: 100 },
    'fanout-workflow': { event_type: 'signup' },
  };

  const payload = payloads[options.fixture] ?? { test: true };

  try {
    const result = await harness.runFixture(options.fixture, payload);
    return { ok: result.status === 'completed', result };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function cmdPack(pluginPath: string, outDir: string): { ok: boolean; path?: string; checksum?: string; error?: string } {
  try {
    const dir = statSync(pluginPath).isDirectory() ? pluginPath : resolve(pluginPath, '..');
    const manifest = loadManifest(dir);
    manifestValidator.validateManifest(manifest);

    mkdirSync(outDir, { recursive: true });
    const tarballName = `${manifest.id.replace(/\./g, '-')}-${manifest.version}.json`;
    const outPath = join(outDir, tarballName);

    const files: Record<string, string> = {
      'manifest.json': readFileSync(join(dir, 'manifest.json'), 'utf-8'),
    };

    try {
      files[manifest.entry] = readFileSync(join(dir, manifest.entry.replace(/^\.\//, '')), 'utf-8');
    } catch {
      // entry may not exist for manifest-only packs in tests
    }

    const bundle = JSON.stringify({ manifest, files }, null, 2);
    writeFileSync(outPath, bundle);
    const checksum = createHash('sha256').update(bundle).digest('hex');

    return { ok: true, path: outPath, checksum };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function cmdPublish(
  pluginPath: string,
  databaseUrl?: string
): Promise<{ ok: boolean; message?: string; error?: string }> {
  const dir = statSync(pluginPath).isDirectory() ? pluginPath : resolve(pluginPath, '..');
  const manifest = loadManifest(dir);
  manifestValidator.validateManifest(manifest);

  const entry = {
    pluginId: manifest.id,
    version: manifest.version,
    manifest,
    publisher: 'local',
    publishedAt: new Date().toISOString(),
  };

  if (databaseUrl) {
    const pool = createPool({ connectionString: databaseUrl });
    const store = new PostgresPluginCatalogStore(pool);
    await store.publish(entry);
    await pool.end();
    return { ok: true, message: `Published ${manifest.id}@${manifest.version} to Postgres catalog` };
  }

  const store = new InMemoryPluginCatalogStore();
  await store.publish(entry);
  return { ok: true, message: `Published ${manifest.id}@${manifest.version} to in-memory catalog` };
}

export function printHelp(): void {
  console.log(`FlowForge CLI — Layer 2 Plugin Developer Tools

Usage:
  flowforge plugin validate <path>           Validate plugin manifest
  flowforge plugin test <path>               Test manifest I/O conformance
  flowforge plugin run --fixture <name>      Run workflow fixture with built-in plugins
  flowforge plugin pack <path> [--out dir]   Bundle plugin for publishing
  flowforge plugin publish <path>            Publish to plugin catalog

Options:
  --database-url <url>   Postgres URL for publish command
  --out <dir>              Output directory for pack (default: ./dist/plugins)
  --fixture <name>         Fixture name: linear-workflow, branch-workflow, fanout-workflow
`);
}

export async function runCli(argv: string[]): Promise<number> {
  const args = argv.slice(2);

  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    printHelp();
    return 0;
  }

  const command = args[0];
  if (command !== 'plugin') {
    console.error(`Unknown command: ${command}`);
    printHelp();
    return 1;
  }

  const sub = args[1];
  const pathArg = args[2];

  switch (sub) {
    case 'validate': {
      if (!pathArg) {
        console.error('Missing plugin path');
        return 1;
      }
      const result = cmdValidate(pathArg);
      if (result.ok) {
        console.log('Manifest valid');
        return 0;
      }
      console.error('Validation failed:', result.errors?.join('; '));
      return 1;
    }
    case 'test': {
      if (!pathArg) {
        console.error('Missing plugin path');
        return 1;
      }
      const result = cmdTest(pathArg);
      console.log(result.message);
      return result.ok ? 0 : 1;
    }
    case 'run': {
      const fixtureIdx = args.indexOf('--fixture');
      const fixture = fixtureIdx >= 0 ? args[fixtureIdx + 1] : 'linear-workflow';
      if (!fixture) {
        console.error('Missing --fixture name');
        return 1;
      }
      const dbIdx = args.indexOf('--database-url');
      const databaseUrl = dbIdx >= 0 ? args[dbIdx + 1] : undefined;
      const result = await cmdRun({ fixture, databaseUrl });
      if (result.ok) {
        console.log(JSON.stringify(result.result, null, 2));
        return 0;
      }
      console.error(result.error ?? 'Run failed');
      return 1;
    }
    case 'pack': {
      if (!pathArg) {
        console.error('Missing plugin path');
        return 1;
      }
      const outIdx = args.indexOf('--out');
      const outDir = outIdx >= 0 ? args[outIdx + 1]! : join(process.cwd(), 'dist', 'plugins');
      const result = cmdPack(pathArg, outDir);
      if (result.ok) {
        console.log(`Packed to ${result.path} (sha256: ${result.checksum})`);
        return 0;
      }
      console.error(result.error);
      return 1;
    }
    case 'publish': {
      if (!pathArg) {
        console.error('Missing plugin path');
        return 1;
      }
      const dbIdx = args.indexOf('--database-url');
      const databaseUrl = dbIdx >= 0 ? args[dbIdx + 1] : process.env.DATABASE_URL;
      const result = await cmdPublish(pathArg, databaseUrl);
      if (result.ok) {
        console.log(result.message);
        return 0;
      }
      console.error(result.error);
      return 1;
    }
    default:
      console.error(`Unknown plugin subcommand: ${sub}`);
      printHelp();
      return 1;
  }
}

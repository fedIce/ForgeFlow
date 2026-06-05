import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPool,
  FileBackedWorkflowStore,
  InMemoryWorkflowStore,
  PostgresWorkflowStore,
} from '@flowforge/storage';
import {
  InMemoryChannelRegistry,
  InMemoryProviderBindingRegistry,
  PostgresChannelRegistry,
  PostgresProviderBindingRegistry,
  type ChannelRegistry,
  type ProviderBindingRegistry,
} from '@flowforge/ingress';
import {
  createApiContext,
  createServer,
  DEFAULT_TENANT_ID,
  DEV_USER_EMAIL,
  DEV_USER_PASSWORD,
} from './app.js';
import { createIngressRateLimiter } from './ingress/rate-limiter.js';
import { fromWorkflowScript } from '@flowforge/canvas-core';
import { withFixtureDefaults } from './workflow-resolution.js';
import linearWorkflow from '../../contracts/fixtures/linear-workflow.json' with { type: 'json' };
import type { WorkflowScript } from '@flowforge/contracts';
import { InMemoryAuthStore, type AuthStore } from './auth/store.js';
import { PostgresAuthStore } from './auth/postgres-store.js';
import { InMemoryCredentialStore, PostgresCredentialStore, type CredentialStore } from '@flowforge/plugin-sdk';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
loadEnv({ path: resolve(repoRoot, '.env') });

const DEV_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  tenantId: DEFAULT_TENANT_ID,
  email: DEV_USER_EMAIL,
  password: DEV_USER_PASSWORD,
  displayName: 'Dev User',
};

async function createAuthStore(): Promise<{ store: AuthStore; persistent: boolean }> {
  if (process.env.AUTH_STORE === 'memory') {
    const store = new InMemoryAuthStore();
    store.seedDevUser(DEV_USER);
    return { store, persistent: false };
  }

  try {
    const pool = createPool();
    await pool.query('SELECT 1');
    await pool.query('SELECT 1 FROM user_credentials LIMIT 1');
    const store = new PostgresAuthStore(pool);
    await store.ensureDevUser(DEV_USER);
    console.log('Auth store: PostgreSQL (accounts persist across API restarts)');
    return { store, persistent: true };
  } catch (err) {
    console.warn(
      'PostgreSQL auth unavailable — using in-memory auth. Run `npm run migrate` and restart the API for persistent login.',
      err instanceof Error ? err.message : err
    );
    const store = new InMemoryAuthStore();
    store.seedDevUser(DEV_USER);
    return { store, persistent: false };
  }
}

async function createIngressStores(): Promise<{
  channelRegistry: ChannelRegistry;
  bindingRegistry: ProviderBindingRegistry;
  credentialStore: CredentialStore;
}> {
  if (process.env.INGRESS_REGISTRY === 'memory') {
    const channelRegistry = new InMemoryChannelRegistry();
    return {
      channelRegistry,
      bindingRegistry: new InMemoryProviderBindingRegistry(channelRegistry),
      credentialStore: new InMemoryCredentialStore(),
    };
  }

  try {
    const pool = createPool();
    await pool.query('SELECT 1');
    await pool.query('SELECT 1 FROM ingress_channels LIMIT 1');
    await pool.query('SELECT 1 FROM provider_channel_bindings LIMIT 1');
    const channelRegistry = new PostgresChannelRegistry(pool);
    console.log('Ingress channel registry: PostgreSQL');
    const encryptionKey = process.env.CREDENTIAL_ENCRYPTION_KEY ?? 'dev-credential-key-change-me';
    return {
      channelRegistry,
      bindingRegistry: new PostgresProviderBindingRegistry(pool, channelRegistry),
      credentialStore: new PostgresCredentialStore(pool, encryptionKey),
    };
  } catch (err) {
    console.warn(
      'PostgreSQL ingress registry unavailable — using in-memory channel registry.',
      err instanceof Error ? err.message : err
    );
    const channelRegistry = new InMemoryChannelRegistry();
    return {
      channelRegistry,
      bindingRegistry: new InMemoryProviderBindingRegistry(channelRegistry),
      credentialStore: new InMemoryCredentialStore(),
    };
  }
}

async function createWorkflowStore(): Promise<
  InMemoryWorkflowStore | PostgresWorkflowStore | FileBackedWorkflowStore
> {
  if (process.env.WORKFLOW_STORE === 'memory') {
    console.warn(
      'Workflow store: in-memory only (WORKFLOW_STORE=memory). Data is lost when the API restarts.'
    );
    return new InMemoryWorkflowStore();
  }

  try {
    const pool = createPool();
    await pool.query('SELECT 1');
    await pool.query('SELECT 1 FROM workflows LIMIT 1');
    console.log('Workflow store: PostgreSQL');
    return new PostgresWorkflowStore(pool);
  } catch (err) {
    const dataDir = process.env.FLOWFORGE_DATA_DIR ?? resolve(repoRoot, 'data');
    const filePath = resolve(dataDir, 'workflows.json');
    console.warn(
      'PostgreSQL workflow store unavailable — using file-backed storage at',
      filePath,
      err instanceof Error ? err.message : err
    );
    const store = new FileBackedWorkflowStore(filePath);
    await store.init();
    console.log('Workflow store: file-backed (persists across API restarts)');
    return store;
  }
}

async function seedDefaultWorkflowIfMissing(
  store: InMemoryWorkflowStore | PostgresWorkflowStore | FileBackedWorkflowStore,
  tenantId: string,
  script: WorkflowScript,
  layout: Record<string, unknown>
): Promise<void> {
  const existing =
    (await store.getDraft(tenantId, script.id)) ??
    (await store.getActiveVersion(tenantId, script.id)) ??
    (await store.getWorkflowMeta(tenantId, script.id));

  if (existing) {
    console.log('Default workflow fixture already present — skipping seed');
    return;
  }

  await store.createWorkflow(tenantId, script.id, script.name, script.description);
  await store.saveDraft(tenantId, script.id, script, layout);
  console.log('Seeded default linear workflow fixture');
}

async function main() {
  const port = Number(process.env.PORT ?? 3001);
  const { store: authStore } = await createAuthStore();
  const workflowStore = await createWorkflowStore();
  const { channelRegistry, bindingRegistry, credentialStore } = await createIngressStores();
  if (
    workflowStore instanceof InMemoryWorkflowStore &&
    !(workflowStore instanceof FileBackedWorkflowStore) &&
    channelRegistry instanceof PostgresChannelRegistry
  ) {
    console.warn(
      'Workflow store is in-memory but ingress channels use PostgreSQL. Set WORKFLOW_STORE=postgres or unset WORKFLOW_STORE to avoid widget embed FK errors.'
    );
  }
  const ctx = createApiContext({
    authStore,
    seedDevUser: false,
    workflowStore,
    channelRegistry,
    bindingRegistry,
    credentialStore,
    ingressRateLimiter: createIngressRateLimiter(),
  });

  const script = withFixtureDefaults(linearWorkflow.id, linearWorkflow as WorkflowScript);
  const canvas = fromWorkflowScript(script);
  await seedDefaultWorkflowIfMissing(ctx.workflowStore, ctx.tenantId, script, {
    viewport: canvas.viewport,
    nodePositions: Object.fromEntries(canvas.nodes.map((n) => [n.id, n.position])),
  });

  if (workflowStore instanceof PostgresWorkflowStore) {
    const listed = await workflowStore.listWorkflows(ctx.tenantId);
    console.log(`PostgreSQL connected — ${listed.length} workflow(s) for tenant ${ctx.tenantId}`);
  }

  createServer(ctx, port);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

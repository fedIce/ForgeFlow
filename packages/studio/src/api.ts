import { readApiError, readApiJson } from './lib/apiResponse';

/** Same-origin /api — required for session cookies through the Vite proxy (local or HTTPS tunnel). */
const API_BASE = '/api';

/** Public API base URL for webhook URLs (Twilio, etc.) — never use the Vite dev port. */
export function getPublicApiOrigin(): string {
  const configured = import.meta.env.VITE_PUBLIC_API_ORIGIN?.trim();
  if (configured) return configured.replace(/\/$/, '');

  if (typeof window !== 'undefined') {
    const { hostname, origin } = window.location;
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
    if (!isLocal) return origin;
  }

  return 'http://localhost:3001';
}

export interface FetchOptions {
  signal?: AbortSignal;
}

function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    credentials: 'include',
    ...init,
  });
}

export async function fetchPlugins(category?: string) {
  const url = category ? `${API_BASE}/plugins?category=${category}` : `${API_BASE}/plugins`;
  const res = await apiFetch(url);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson<{ plugins: ShelfPlugin[] }>(res);
}

export interface WorkflowSummary {
  id: string;
  name: string;
  description?: string;
  status: string;
  updatedAt?: string;
  hasDraft?: boolean;
  published?: boolean;
}

export async function fetchWorkflows(): Promise<{ workflows: WorkflowSummary[] }> {
  const res = await apiFetch(`${API_BASE}/workflows`);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function createWorkflow(name: string): Promise<{ id: string; name: string }> {
  const res = await apiFetch(`${API_BASE}/workflows`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function deleteWorkflow(id: string): Promise<void> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
}

export async function fetchWorkflow(id: string) {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson<{
    canvas: import('@flowforge/canvas-core').CanvasDocument;
    meta?: { name: string; status?: string; updatedAt?: string };
    draft?: boolean;
    published?: boolean;
  }>(res);
}

export async function saveDraft(
  id: string,
  canvas: import('@flowforge/canvas-core').CanvasDocument,
  options?: FetchOptions
) {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(id)}/draft`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ canvas }),
    signal: options?.signal,
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function publishWorkflow(
  id: string,
  canvas: import('@flowforge/canvas-core').CanvasDocument,
  options?: FetchOptions
) {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(id)}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ canvas }),
    signal: options?.signal,
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function autoLayoutWorkflow(id: string, canvas: import('@flowforge/canvas-core').CanvasDocument) {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(id)}/auto-layout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ canvas }),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  const data = await readApiJson<{ canvas: import('@flowforge/canvas-core').CanvasDocument }>(res);
  return data.canvas;
}

export interface TriggerListenSession {
  nodeId: string;
  published: boolean;
  startedAt?: string;
}

export interface TriggerListenStatus {
  listening: boolean;
  sessions: TriggerListenSession[];
  /** Present when exactly one session is active (legacy compat) */
  nodeId?: string;
  published?: boolean;
  startedAt?: string;
  session?: TriggerListenSession;
}

export async function fetchTriggerListen(
  workflowId: string,
  options?: FetchOptions
): Promise<TriggerListenStatus> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(workflowId)}/trigger-listen`, {
    signal: options?.signal,
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function startTriggerListen(
  workflowId: string,
  nodeId: string,
  published: boolean,
  options?: FetchOptions
): Promise<TriggerListenStatus> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/trigger-listen`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ published }),
      signal: options?.signal,
    }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function stopTriggerListenApi(
  workflowId: string,
  nodeId?: string,
  options?: FetchOptions
): Promise<TriggerListenStatus> {
  const url = nodeId
    ? `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/trigger-listen`
    : `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/trigger-listen`;
  const res = await apiFetch(url, {
    method: 'DELETE',
    signal: options?.signal,
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function executeNode(
  workflowId: string,
  nodeId: string,
  body: {
    canvas: import('@flowforge/canvas-core').CanvasDocument;
    mockPayload?: Record<string, unknown>;
    upstreamOutputs?: Record<string, Record<string, unknown>>;
    singleNodeOnly?: boolean;
    triggerNodeId?: string;
  },
  options?: FetchOptions
) {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/execute`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: options?.signal,
    }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson<
    import('@flowforge/contracts').NodeExecutionOutput & {
      chain?: Record<string, import('@flowforge/contracts').NodeExecutionOutput>;
    }
  >(res);
}

export interface CallLogLiveResponse {
  sessionId: string;
  sessionKey: string;
  notes: Array<{ id: string; text: string; createdAt: string; updatedAt: string }>;
  summary: string;
  count: number;
}

export async function fetchCallLog(
  workflowId: string,
  sessionId: string,
  options?: FetchOptions
): Promise<CallLogLiveResponse> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/call-log?sessionId=${encodeURIComponent(sessionId)}`,
    { signal: options?.signal }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function mutateCallLog(
  workflowId: string,
  body: {
    sessionId: string;
    operation: 'append' | 'update' | 'delete' | 'list' | 'clear';
    note?: string;
    noteId?: string;
  },
  options?: FetchOptions
): Promise<CallLogLiveResponse> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(workflowId)}/call-log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: options?.signal,
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function runWorkflow(
  id: string,
  payload: Record<string, unknown>,
  entrypointNodeId?: string,
  options?: FetchOptions
): Promise<{
  status: string;
  completedNodes?: string[];
  runId?: string;
  chain?: Record<string, import('@flowforge/contracts').NodeExecutionOutput>;
}> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(id)}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload, entrypointNodeId }),
    signal: options?.signal,
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function waitForWebhookTestEvent(
  workflowId: string,
  nodeId: string,
  options?: FetchOptions & { timeoutMs?: number }
): Promise<{
  nodeId: string;
  method: string;
  payload: Record<string, unknown>;
  output: Record<string, unknown>;
  receivedAt: string;
} | null> {
  const timeout = Math.min(Math.max(options?.timeoutMs ?? 120_000, 1_000), 120_000);
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/webhook/wait?timeout=${timeout}`,
    { signal: options?.signal }
  );
  if (res.status === 204) {
    return null;
  }
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function waitForGooglePollEvent(
  workflowId: string,
  nodeId: string,
  options?: FetchOptions & { timeoutMs?: number }
): Promise<{
  nodeId: string;
  method: string;
  payload: Record<string, unknown>;
  output: Record<string, unknown>;
  receivedAt: string;
} | null> {
  const timeout = Math.min(Math.max(options?.timeoutMs ?? 120_000, 1_000), 120_000);
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/google-poll/wait?timeout=${timeout}`,
    { signal: options?.signal }
  );
  if (res.status === 204) {
    return null;
  }
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export interface WhatsAppWebSessionStatus {
  sessionKey: string;
  status: 'idle' | 'qr' | 'connecting' | 'connected' | 'disconnected' | 'error';
  qr?: string;
  phone?: string;
  error?: string;
}

export async function connectWhatsAppWeb(
  workflowId: string,
  nodeId: string,
  options?: { resetAuth?: boolean }
): Promise<WhatsAppWebSessionStatus> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/whatsapp-web/connect`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetAuth: options?.resetAuth ?? false }),
    }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function fetchWhatsAppWebStatus(
  workflowId: string,
  nodeId: string
): Promise<WhatsAppWebSessionStatus> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/whatsapp-web/status`
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function disconnectWhatsAppWeb(
  workflowId: string,
  nodeId: string
): Promise<{ ok: boolean }> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/whatsapp-web/disconnect`,
    { method: 'DELETE' }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function sendWhatsAppWebReply(
  workflowId: string,
  nodeId: string,
  body: { to: string; message: string }
): Promise<{ ok: boolean; messageId?: string }> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/whatsapp-web/send-reply`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export interface AuthUser {
  id: string;
  email: string;
  displayName?: string;
  role: string;
  tenantId: string;
  oauthProviders?: string[];
}

export async function authRegister(body: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ user: AuthUser }> {
  const res = await apiFetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function authLogin(body: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser }> {
  const res = await apiFetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function authLogout(): Promise<void> {
  const res = await apiFetch(`${API_BASE}/auth/logout`, { method: 'POST' });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
}

export async function authMe(): Promise<{ user: AuthUser } | null> {
  const res = await apiFetch(`${API_BASE}/auth/me`);
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function authUpdateProfile(body: {
  displayName?: string;
}): Promise<{ user: AuthUser }> {
  const res = await apiFetch(`${API_BASE}/auth/me`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export function oauthStartUrl(provider: 'google' | 'github'): string {
  return `${API_BASE}/auth/oauth/${provider}`;
}

export async function compileWorkflow(body: {
  prompt: string;
  workflowId: string;
  mode?: 'replace' | 'patch';
  workflowName?: string;
}): Promise<{
  script: import('@flowforge/contracts').WorkflowScript;
  explanation: string;
  matchedPlugins: string[];
}> {
  const res = await apiFetch(`${API_BASE}/ai/compile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function fetchWorkflowWidget(workflowId: string): Promise<{
  token: string;
  entrypointNodeId: string;
  snippet: string;
  config: Record<string, unknown> | null;
}> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(workflowId)}/widget`);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function createWorkflowWidget(
  workflowId: string,
  body: {
    entrypointNodeId: string;
    title?: string;
    submitLabel?: string;
    allowedOrigins?: string[];
  }
): Promise<{
  token: string;
  entrypointNodeId: string;
  snippet: string;
  config: Record<string, unknown>;
}> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(workflowId)}/widget`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function fetchWorkflowWebhookUrls(workflowId: string): Promise<{
  publicApiOrigin?: string;
  webhookUrls: Array<{
    nodeId: string;
    nodeType: string;
    provider: string;
    resourceId: string;
    webhookUrl: string;
  }>;
}> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(workflowId)}/ingress/webhook-urls`);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function saveProviderCredential(body: {
  pluginId: string;
  credentialRef: string;
  credentialType?: string;
  data: Record<string, unknown>;
}): Promise<{ ok: boolean }> {
  const res = await apiFetch(`${API_BASE}/credentials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function simulateProviderTrigger(
  workflowId: string,
  nodeId: string,
  message: string,
  options?: { callSid?: string }
): Promise<{
  ok: boolean;
  status: number;
  contentType?: string;
  body?: Record<string, unknown>;
  rawBody?: string;
  callSid?: string;
}> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/simulate-provider`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, callSid: options?.callSid }),
    }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function simulateChatTrigger(
  workflowId: string,
  nodeId: string,
  message: string,
  options?: { sessionId?: string; userId?: string }
): Promise<{
  ok: boolean;
  sessionId?: string;
  userId?: string;
  output?: Record<string, unknown>;
}> {
  const res = await apiFetch(
    `${API_BASE}/workflows/${encodeURIComponent(workflowId)}/nodes/${encodeURIComponent(nodeId)}/simulate-chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        sessionId: options?.sessionId,
        userId: options?.userId,
      }),
    }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function sendWorkflowChat(
  workflowId: string,
  message: string,
  options?: { sessionId?: string; userId?: string; entrypointNodeId?: string }
): Promise<{
  ok: boolean;
  sessionId?: string;
  reply?: string | null;
  status?: string;
  needsPublish?: boolean;
  output?: Record<string, unknown>;
  chain?: Record<string, import('@flowforge/contracts').NodeExecutionOutput>;
}> {
  const res = await apiFetch(`${API_BASE}/workflows/${encodeURIComponent(workflowId)}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      sessionId: options?.sessionId,
      userId: options?.userId,
      entrypointNodeId: options?.entrypointNodeId,
    }),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export function buildProviderWebhookUrl(apiOrigin: string, provider: string, subpath?: string): string {
  const origin = apiOrigin.replace(/\/$/, '');
  if (subpath) return `${origin}/api/ingress/webhook/${provider}/${subpath}`;
  return `${origin}/api/ingress/webhook/${provider}`;
}

export interface CredentialSummary {
  pluginId: string;
  credentialRef: string;
  credentialType: string;
  name: string;
  connected: boolean;
  email?: string;
  updatedAt?: string;
  hasDriveScope?: boolean;
  needsDriveReauth?: boolean;
}

export interface CredentialTypeDefinition {
  pluginId: string;
  label: string;
  description: string;
  credentialType: string;
  oauthRedirectPath?: string;
  oauthRedirectUrl?: string;
  compatibleNodeTypes: string[];
}

export async function fetchCredentialTypes(): Promise<{ types: CredentialTypeDefinition[] }> {
  const res = await apiFetch(`${API_BASE}/credentials/types`);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function fetchCredentials(pluginId?: string): Promise<{ credentials: CredentialSummary[] }> {
  const url = pluginId
    ? `${API_BASE}/credentials?pluginId=${encodeURIComponent(pluginId)}`
    : `${API_BASE}/credentials`;
  const res = await apiFetch(url);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function saveCredential(body: {
  pluginId: string;
  credentialRef: string;
  credentialType?: string;
  name?: string;
  data: Record<string, unknown>;
}): Promise<{ ok: boolean; credentialRef: string; summary?: CredentialSummary }> {
  const res = await apiFetch(`${API_BASE}/credentials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function deleteCredential(pluginId: string, credentialRef: string): Promise<void> {
  const res = await apiFetch(
    `${API_BASE}/credentials/${encodeURIComponent(pluginId)}/${encodeURIComponent(credentialRef)}`,
    { method: 'DELETE' }
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
}

export async function fetchCredentialDetail(
  pluginId: string,
  credentialRef: string
): Promise<{
  pluginId: string;
  credentialRef: string;
  name: string;
  connected: boolean;
  email?: string;
  hasClientId: boolean;
  hasClientSecret: boolean;
}> {
  const res = await apiFetch(
    `${API_BASE}/credentials/${encodeURIComponent(pluginId)}/${encodeURIComponent(credentialRef)}`
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function fetchGoogleOAuthRedirectUri(): Promise<string> {
  const res = await apiFetch(`${API_BASE}/oauth/google/workspace/redirect-uri`);
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  const data = await readApiJson<{ redirectUri: string }>(res);
  return data.redirectUri;
}

export function googleWorkspaceConnectUrl(
  credentialRef: string,
  returnTo = '/dashboard/credentials'
): string {
  const params = new URLSearchParams({
    credentialRef,
    returnTo,
  });
  return `${API_BASE}/oauth/google/workspace/connect?${params.toString()}`;
}

export async function fetchGoogleCredentialStatus(credentialRef = 'default'): Promise<{
  configured: boolean;
  connected?: boolean;
  email?: string;
  name?: string;
}> {
  const res = await apiFetch(
    `${API_BASE}/credentials/integration.google/${encodeURIComponent(credentialRef)}`
  );
  if (res.status === 404) return { configured: false };
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  const data = await readApiJson<{
    configured: boolean;
    connected: boolean;
    email?: string;
    name?: string;
  }>(res);
  return { configured: data.connected, connected: data.connected, email: data.email, name: data.name };
}

export async function fetchGoogleSpreadsheets(
  credentialRef: string,
  options?: { q?: string; prefetch?: boolean }
): Promise<{ spreadsheets: Array<{ id: string; name: string }> }> {
  const params = new URLSearchParams({ credentialRef });
  if (options?.prefetch) params.set('prefetch', 'true');
  else if (options?.q?.trim()) params.set('q', options.q.trim());
  const res = await apiFetch(`${API_BASE}/google/workspace/spreadsheets?${params.toString()}`);
  const text = await res.text();
  if (!res.ok) {
    try {
      const body = JSON.parse(text) as { error?: string; code?: string };
      const err = new Error(body.error ?? `Request failed (${res.status})`) as Error & {
        code?: string;
      };
      if (body.code) err.code = body.code;
      throw err;
    } catch (e) {
      if (e instanceof Error && 'code' in e) throw e;
      throw new Error(text || `Request failed (${res.status})`);
    }
  }
  return JSON.parse(text) as { spreadsheets: Array<{ id: string; name: string }> };
}

export async function fetchGoogleSpreadsheetSheets(
  credentialRef: string,
  spreadsheetId: string
): Promise<{ sheets: Array<{ sheetId: number; title: string }> }> {
  const params = new URLSearchParams({ credentialRef });
  const res = await apiFetch(
    `${API_BASE}/google/workspace/spreadsheets/${encodeURIComponent(spreadsheetId)}/sheets?${params.toString()}`
  );
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export async function testGeminiConnection(body: {
  credentialRef?: string;
  apiKey?: string;
  host?: string;
  model?: string;
}): Promise<{ ok: boolean; model: string; host: string }> {
  const res = await apiFetch(`${API_BASE}/credentials/gemini/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, res.url));
  return readApiJson(res);
}

export interface ShelfPlugin {
  pluginId: string;
  version: string;
  manifest: import('@flowforge/plugin-sdk').PluginManifest;
  source: 'builtin' | 'catalog';
}

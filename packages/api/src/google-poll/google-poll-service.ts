import {
  detectSheetRowChanges,
  getGmailMessage,
  GOOGLE_INTEGRATION_PLUGIN_ID,
  listGmailMessageIds,
  normalizeSpreadsheetId,
  pollGmailInboundMessages,
  readSheetRange,
  resolveGoogleAccessToken,
  resolveGoogleOAuthClientConfigFromCredential,
  type GoogleOAuthCredentialData,
} from '@flowforge/google';
import type { CredentialStore } from '@flowforge/plugin-sdk';
import type { GooglePollCursorStore } from './google-poll-cursor-store.js';

async function resolveAccessToken(
  credentialStore: CredentialStore,
  tenantId: string,
  credentialRef: string
): Promise<string> {
  const credential = await credentialStore.get(tenantId, GOOGLE_INTEGRATION_PLUGIN_ID, credentialRef);
  const clientConfig = resolveGoogleOAuthClientConfigFromCredential(credential?.data);
  if (!clientConfig) {
    throw new Error(
      'Google credential is missing Client ID and Secret. Configure it in Credentials dashboard.'
    );
  }

  return resolveGoogleAccessToken({
    credentialData: credential?.data,
    clientConfig,
    persist: async (updated: GoogleOAuthCredentialData) => {
      await credentialStore.set(tenantId, GOOGLE_INTEGRATION_PLUGIN_ID, credentialRef, {
        ref: credentialRef,
        type: 'oauth2',
        data: {
          ...(credential?.data ?? {}),
          ...updated,
        } as unknown as Record<string, unknown>,
      });
    },
  });
}

export interface PollGoogleTriggerInput {
  tenantId: string;
  workflowId: string;
  nodeId: string;
  nodeType: string;
  config: Record<string, unknown>;
  credentialStore: CredentialStore;
  cursorStore: GooglePollCursorStore;
  seedCursor?: boolean;
}

export async function pollGoogleTriggerOnce(
  input: PollGoogleTriggerInput
): Promise<Record<string, unknown> | null> {
  const credentialRef = String(input.config.credentialRef ?? 'default');
  const accessToken = await resolveAccessToken(input.credentialStore, input.tenantId, credentialRef);
  const cursor = input.cursorStore.get(input.workflowId, input.nodeId);

  if (input.nodeType === 'trigger.gmail.inbound') {
    const query = String(input.config.query ?? 'is:unread');
    const seen = new Set(cursor.gmailMessageIds ?? []);
    if (input.seedCursor && seen.size === 0) {
      const existingIds = await listGmailMessageIds({ accessToken, query, maxResults: 25 });
      input.cursorStore.set(input.workflowId, input.nodeId, { gmailMessageIds: existingIds });
      return null;
    }

    const messages = await pollGmailInboundMessages({
      accessToken,
      query,
      seenMessageIds: seen,
      maxResults: 5,
    });
    if (messages.length === 0) {
      return null;
    }

    const nextSeen = [...seen];
    for (const message of messages) {
      const id = String(message.provider_event_id ?? '');
      if (id) nextSeen.push(id);
    }
    input.cursorStore.set(input.workflowId, input.nodeId, { gmailMessageIds: nextSeen });
    return messages[0] ?? null;
  }

  if (input.nodeType === 'trigger.google.sheets') {
    const spreadsheetId = normalizeSpreadsheetId(String(input.config.spreadsheetId ?? ''));
    const range = String(
      input.config.range ?? (input.config.sheetName ? `${input.config.sheetName}!A:Z` : 'Sheet1!A:Z')
    );
    const triggerOn = (input.config.triggerOn as 'manual' | 'row_added' | undefined) ?? 'row_added';

    if (!spreadsheetId.trim()) {
      throw new Error('spreadsheetId is required in node config');
    }

    const result = await readSheetRange({ accessToken, spreadsheetId, range });
    const previousRowCount = cursor.sheetRowCount ?? 0;

    if (input.seedCursor && cursor.sheetRowCount === undefined) {
      input.cursorStore.set(input.workflowId, input.nodeId, { sheetRowCount: result.rowCount });
      return null;
    }

    const rowScope = (input.config.rowScope as 'all' | 'latest' | undefined) ?? 'all';
    const dateColumn = input.config.dateColumn ? String(input.config.dateColumn) : undefined;
    const change = detectSheetRowChanges({
      previousRowCount,
      rows: result.rows,
      triggerOn,
      rowScope,
      dateColumn,
    });

    input.cursorStore.set(input.workflowId, input.nodeId, { sheetRowCount: change.rowCount });
    if (!change.changed) {
      return null;
    }

    return {
      rows: change.rows,
      newRows: change.newRows,
      latestRow: change.latestRow,
      rowCount: change.rowCount,
      spreadsheetId,
      range,
      rowScope,
      ...(dateColumn ? { dateColumn } : {}),
      provider_event_id: `${spreadsheetId}:${change.rowCount}:${Date.now()}`,
      _ingress: { channel: 'sheets', provider: 'google' },
    };
  }

  return null;
}

export async function waitForGooglePollEvent(input: {
  tenantId: string;
  workflowId: string;
  nodeId: string;
  nodeType: string;
  config: Record<string, unknown>;
  credentialStore: CredentialStore;
  cursorStore: GooglePollCursorStore;
  timeoutMs: number;
  pollIntervalMs?: number;
  signal?: AbortSignal;
}): Promise<Record<string, unknown> | null> {
  const started = Date.now();
  const interval = input.pollIntervalMs ?? 5_000;

  await pollGoogleTriggerOnce({
    tenantId: input.tenantId,
    workflowId: input.workflowId,
    nodeId: input.nodeId,
    nodeType: input.nodeType,
    config: input.config,
    credentialStore: input.credentialStore,
    cursorStore: input.cursorStore,
    seedCursor: true,
  });

  while (Date.now() - started < input.timeoutMs) {
    if (input.signal?.aborted) {
      return null;
    }

    const output = await pollGoogleTriggerOnce({
      tenantId: input.tenantId,
      workflowId: input.workflowId,
      nodeId: input.nodeId,
      nodeType: input.nodeType,
      config: input.config,
      credentialStore: input.credentialStore,
      cursorStore: input.cursorStore,
    });

    if (output) {
      return output;
    }

    await new Promise<void>((resolve) => {
      if (input.signal?.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, interval);
      input.signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    });
  }

  return null;
}

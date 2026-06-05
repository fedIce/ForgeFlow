import {
  GOOGLE_INTEGRATION_PLUGIN_ID,
  appendSheetRow,
  detectSheetRowChanges,
  getGmailMessage,
  listGmailMessageIds,
  normalizeSpreadsheetId,
  readSheetRange,
  resolveGoogleAccessToken,
  resolveGoogleOAuthClientConfigFromCredential,
  sendGmailMessage,
  type GoogleOAuthCredentialData,
} from '@flowforge/google';
import type { PluginContext, PluginHandler } from '@flowforge/plugin-sdk';

async function resolveGoogleToken(ctx: PluginContext, credentialRef: string): Promise<string> {
  const credential = await ctx.credentials.getForPlugin(
    GOOGLE_INTEGRATION_PLUGIN_ID,
    credentialRef
  );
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
      await ctx.credentials.setForPlugin(GOOGLE_INTEGRATION_PLUGIN_ID, credentialRef, {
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

export const actionGmailSendHandler: PluginHandler = async (input, ctx) => {
  const config = input.config ?? {};
  const credentialRef = String(config.credentialRef ?? 'default');
  const to = String(input.inputContext.to ?? '');
  const subject = String(input.inputContext.subject ?? '');
  const body = String(input.inputContext.body ?? '');
  const htmlBody = input.inputContext.htmlBody ? String(input.inputContext.htmlBody) : undefined;

  if (!to.trim() || !subject.trim()) {
    return {
      status: 'error',
      error: {
        code: 'VALIDATION_FAILED',
        message: 'to and subject are required',
        retryable: false,
      },
    };
  }

  const accessToken = await resolveGoogleToken(ctx, credentialRef);
  const result = await sendGmailMessage({
    accessToken,
    to,
    subject,
    body,
    htmlBody,
  });

  return {
    status: 'success',
    output: { sent: true, messageId: result.messageId },
  };
};

export const actionGoogleSheetsHandler: PluginHandler = async (input, ctx) => {
  const config = input.config ?? {};
  const credentialRef = String(config.credentialRef ?? 'default');
  const operation = String(config.operation ?? 'read');
  const spreadsheetId = normalizeSpreadsheetId(String(config.spreadsheetId ?? ''));
  const range = String(
    input.inputContext.range ??
      config.range ??
      (config.sheetName ? `${config.sheetName}!A:Z` : 'Sheet1!A:Z')
  );

  if (!spreadsheetId.trim()) {
    return {
      status: 'error',
      error: {
        code: 'VALIDATION_FAILED',
        message: 'spreadsheetId is required in node config',
        retryable: false,
      },
    };
  }

  const accessToken = await resolveGoogleToken(ctx, credentialRef);

  if (operation === 'append') {
    const valuesInput = input.inputContext.values;
    const values = Array.isArray(valuesInput)
      ? valuesInput
      : typeof valuesInput === 'object' && valuesInput !== null
        ? Object.values(valuesInput as Record<string, unknown>)
        : Object.entries(input.inputContext)
            .filter(([key]) => !['range'].includes(key))
            .map(([, value]) => value);

    const result = await appendSheetRow({
      accessToken,
      spreadsheetId,
      range,
      values,
    });

    return {
      status: 'success',
      output: {
        updatedRange: result.updatedRange,
        updatedRows: result.updatedRows,
      },
    };
  }

  const result = await readSheetRange({
    accessToken,
    spreadsheetId,
    range,
  });

  return {
    status: 'success',
    output: {
      rows: result.rows,
      rowCount: result.rowCount,
    },
  };
};

export const triggerGmailInboundHandler: PluginHandler = async (input, ctx) => {
  const config = input.config ?? {};
  const credentialRef = String(config.credentialRef ?? 'default');
  const accessToken = await resolveGoogleToken(ctx, credentialRef);
  const query = String(config.query ?? 'is:unread');
  const ids = await listGmailMessageIds({ accessToken, query, maxResults: 1 });

  if (ids.length === 0) {
    return {
      status: 'success',
      output: { empty: true, query },
    };
  }

  const output = await getGmailMessage({ accessToken, messageId: ids[0]! });
  return { status: 'success', output };
};

export const triggerGoogleSheetsHandler: PluginHandler = async (input, ctx) => {
  const config = input.config ?? {};
  const credentialRef = String(config.credentialRef ?? 'default');
  const spreadsheetId = normalizeSpreadsheetId(String(config.spreadsheetId ?? ''));
  const range = String(
    config.range ?? (config.sheetName ? `${config.sheetName}!A:Z` : 'Sheet1!A:Z')
  );
  const triggerOn = (config.triggerOn as 'manual' | 'row_added' | undefined) ?? 'row_added';

  if (!spreadsheetId.trim()) {
    return {
      status: 'error',
      error: {
        code: 'VALIDATION_FAILED',
        message: 'spreadsheetId is required in node config',
        retryable: false,
      },
    };
  }

  const accessToken = await resolveGoogleToken(ctx, credentialRef);
  const result = await readSheetRange({ accessToken, spreadsheetId, range });
  const previousRowCount = Number(input.inputContext.previousRowCount ?? 0);
  const rowScope = (config.rowScope as 'all' | 'latest' | undefined) ?? 'all';
  const dateColumn = config.dateColumn ? String(config.dateColumn) : undefined;
  const change = detectSheetRowChanges({
    previousRowCount,
    rows: result.rows,
    triggerOn,
    rowScope,
    dateColumn,
  });

  return {
    status: 'success',
    output: {
      rows: change.rows,
      newRows: change.newRows,
      latestRow: change.latestRow,
      rowCount: change.rowCount,
      spreadsheetId,
      range,
      changed: change.changed,
      rowScope,
      ...(dateColumn ? { dateColumn } : {}),
      provider_event_id: `${spreadsheetId}:${change.rowCount}`,
      _ingress: { channel: 'sheets', provider: 'google' },
    },
  };
};

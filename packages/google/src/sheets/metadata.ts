const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export function normalizeSpreadsheetId(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed.split(/[/?#&]/)[0] ?? trimmed;
}

async function formatGoogleApiError(prefix: string, res: Response): Promise<string> {
  const text = await res.text();
  try {
    const body = JSON.parse(text) as { error?: { message?: string } };
    if (body.error?.message) {
      if (res.status === 404) {
        return `${prefix}: Spreadsheet not found or not accessible with this Google account. Check the spreadsheet ID and sharing settings. (${body.error.message})`;
      }
      return `${prefix}: ${body.error.message}`;
    }
  } catch {
    // HTML or plain-text error body
  }
  if (text.includes('<!DOCTYPE html>') || text.includes('<html')) {
    if (res.status === 404) {
      return `${prefix}: Spreadsheet not found or not accessible with this Google account. Check the spreadsheet ID and sharing settings.`;
    }
    return `${prefix}: Google API request failed (${res.status}).`;
  }
  return `${prefix}: ${text || `Request failed (${res.status})`}`;
}

export async function listSpreadsheets(input: {
  accessToken: string;
  query?: string;
  pageSize?: number;
  maxResults?: number;
  fetchImpl?: typeof fetch;
}): Promise<Array<{ id: string; name: string }>> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const pageSize = input.pageSize ?? 100;
  const maxResults = input.maxResults ?? 500;
  const q = buildSpreadsheetQuery(input.query);
  const results: Array<{ id: string; name: string }> = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken,files(id,name)',
      pageSize: String(pageSize),
      orderBy: 'modifiedTime desc',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetchImpl(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${input.accessToken}` },
    });

    if (!res.ok) {
      throw new Error(`Google Drive list failed: ${await res.text()}`);
    }

    const body = (await res.json()) as {
      files?: Array<{ id?: string; name?: string }>;
      nextPageToken?: string;
    };

    for (const file of body.files ?? []) {
      if (file.id && file.name) {
        results.push({ id: file.id, name: file.name });
      }
    }

    pageToken = body.nextPageToken;
  } while (pageToken && results.length < maxResults);

  return results;
}

function buildSpreadsheetQuery(query?: string): string {
  const base = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  const trimmed = query?.trim();
  if (!trimmed) return base;
  const escaped = trimmed.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `${base} and name contains '${escaped}'`;
}

export async function listSpreadsheetTabs(input: {
  accessToken: string;
  spreadsheetId: string;
  fetchImpl?: typeof fetch;
}): Promise<Array<{ sheetId: number; title: string }>> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const spreadsheetId = normalizeSpreadsheetId(input.spreadsheetId);
  if (!spreadsheetId) {
    throw new Error('Google Sheets metadata failed: spreadsheetId is required');
  }

  const res = await fetchImpl(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties`,
    { headers: { Authorization: `Bearer ${input.accessToken}` } }
  );

  if (!res.ok) {
    throw new Error(await formatGoogleApiError('Google Sheets metadata failed', res));
  }

  const body = (await res.json()) as {
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  return (body.sheets ?? [])
    .map((sheet) => sheet.properties)
    .filter((props): props is { sheetId: number; title: string } =>
      typeof props?.sheetId === 'number' && Boolean(props.title)
    )
    .map((props) => ({ sheetId: props.sheetId, title: props.title }));
}

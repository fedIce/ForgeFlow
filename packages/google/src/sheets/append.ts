import { normalizeSpreadsheetId } from './metadata.js';

export async function appendSheetRow(input: {
  accessToken: string;
  spreadsheetId: string;
  range: string;
  values: unknown[];
  fetchImpl?: typeof fetch;
}): Promise<{ updatedRange: string; updatedRows: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const spreadsheetId = normalizeSpreadsheetId(input.spreadsheetId);
  const url = new URL(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(input.range)}:append`
  );
  url.searchParams.set('valueInputOption', 'USER_ENTERED');
  url.searchParams.set('insertDataOption', 'INSERT_ROWS');

  const res = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [input.values] }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google Sheets append failed: ${err}`);
  }

  const body = (await res.json()) as {
    updates?: { updatedRange?: string; updatedRows?: number };
  };

  return {
    updatedRange: body.updates?.updatedRange ?? input.range,
    updatedRows: body.updates?.updatedRows ?? 1,
  };
}

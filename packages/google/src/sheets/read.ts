import { normalizeSpreadsheetId } from './metadata.js';

export async function readSheetRange(input: {
  accessToken: string;
  spreadsheetId: string;
  range: string;
  fetchImpl?: typeof fetch;
}): Promise<{ rows: unknown[][]; rowCount: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const spreadsheetId = normalizeSpreadsheetId(input.spreadsheetId);
  const url = new URL(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(input.range)}`
  );

  const res = await fetchImpl(url.toString(), {
    headers: { Authorization: `Bearer ${input.accessToken}` },
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google Sheets read failed: ${err}`);
  }

  const body = (await res.json()) as { values?: unknown[][] };
  const rows = body.values ?? [];
  return { rows, rowCount: rows.length };
}

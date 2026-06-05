import { describe, expect, it, vi } from 'vitest';
import { appendSheetRow } from './append.js';
import { readSheetRange } from './read.js';

describe('google sheets client', () => {
  it('reads sheet range values', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ values: [['Name', 'Size'], ['Alice', '2']] }),
    })) as unknown as typeof fetch;

    const result = await readSheetRange({
      accessToken: 'token',
      spreadsheetId: 'sheet-id',
      range: 'Sheet1!A:B',
      fetchImpl,
    });

    expect(result.rowCount).toBe(2);
  });

  it('appends a row', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ updates: { updatedRange: 'Sheet1!A3:B3', updatedRows: 1 } }),
    })) as unknown as typeof fetch;

    const result = await appendSheetRow({
      accessToken: 'token',
      spreadsheetId: 'sheet-id',
      range: 'Sheet1!A:B',
      values: ['Bob', 4],
      fetchImpl,
    });

    expect(result.updatedRows).toBe(1);
  });
});

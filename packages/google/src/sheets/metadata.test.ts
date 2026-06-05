import { describe, expect, it, vi } from 'vitest';
import {
  listSpreadsheetTabs,
  listSpreadsheets,
  normalizeSpreadsheetId,
} from './metadata.js';

describe('google sheets metadata', () => {
  it('lists spreadsheets from drive', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ files: [{ id: 'abc', name: 'Bookings' }] }),
    })) as unknown as typeof fetch;

    const result = await listSpreadsheets({
      accessToken: 'token',
      query: 'Book',
      pageSize: 25,
      maxResults: 25,
      fetchImpl,
    });

    expect(result).toEqual([{ id: 'abc', name: 'Bookings' }]);
    expect(fetchImpl).toHaveBeenCalled();
  });

  it('lists sheet tabs via sheets.googleapis.com', async () => {
    const fetchImpl = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({
        sheets: [{ properties: { sheetId: 0, title: 'Sheet1' } }],
      }),
    })) as unknown as typeof fetch;

    const result = await listSpreadsheetTabs({
      accessToken: 'token',
      spreadsheetId: 'abc',
      fetchImpl,
    });

    expect(result).toEqual([{ sheetId: 0, title: 'Sheet1' }]);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://sheets.googleapis.com/v4/spreadsheets/abc?fields=sheets.properties',
      expect.objectContaining({
        headers: { Authorization: 'Bearer token' },
      })
    );
  });

  it('normalizes spreadsheet id from google sheets url', () => {
    expect(
      normalizeSpreadsheetId(
        'https://docs.google.com/spreadsheets/d/1mQDjE7toqSZzFBjgJ9ZyikVgSjMSyvuskgacNvDyCFA/edit#gid=0'
      )
    ).toBe('1mQDjE7toqSZzFBjgJ9ZyikVgSjMSyvuskgacNvDyCFA');
  });

  it('returns readable error for html 404 responses', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 404,
      text: async () => '<!DOCTYPE html><html><title>Error 404</title></html>',
    })) as unknown as typeof fetch;

    await expect(
      listSpreadsheetTabs({
        accessToken: 'token',
        spreadsheetId: 'missing-id',
        fetchImpl,
      })
    ).rejects.toThrow(/Spreadsheet not found or not accessible/);
  });
});

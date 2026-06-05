import { describe, expect, it } from 'vitest';
import { applySheetRowScope, detectSheetRowChanges, pickLatestSheetRow, pollIntervalMs } from './poll.js';

describe('applySheetRowScope', () => {
  it('returns all rows by default', () => {
    const rows = [['a'], ['b'], ['c']];
    expect(applySheetRowScope(rows)).toEqual({
      rows,
      latestRow: ['c'],
    });
  });

  it('returns only the latest row by index', () => {
    expect(
      applySheetRowScope(
        [
          ['Name', 'Date'],
          ['Alice', '2024-01-01'],
          ['Bob', '2024-03-01'],
        ],
        { rowScope: 'latest' }
      )
    ).toEqual({
      rows: [['Bob', '2024-03-01']],
      latestRow: ['Bob', '2024-03-01'],
    });
  });

  it('returns the row with the latest date column value', () => {
    const rows = [
      ['Name', 'Date'],
      ['Alice', '2024-01-01'],
      ['Bob', '2024-06-01'],
      ['Carol', '2024-03-01'],
    ];

    expect(pickLatestSheetRow(rows, { dateColumn: 'Date' })).toEqual(['Bob', '2024-06-01']);
    expect(applySheetRowScope(rows, { rowScope: 'latest', dateColumn: 'Date' })).toEqual({
      rows: [['Bob', '2024-06-01']],
      latestRow: ['Bob', '2024-06-01'],
    });
  });
});

describe('detectSheetRowChanges', () => {
  it('detects newly added rows', () => {
    expect(
      detectSheetRowChanges({
        previousRowCount: 2,
        rows: [['a'], ['b'], ['c']],
        triggerOn: 'row_added',
      })
    ).toEqual({
      changed: true,
      newRows: [['c']],
      rowCount: 3,
      rows: [['a'], ['b'], ['c']],
      latestRow: ['c'],
    });
  });

  it('scopes added rows to the latest row only', () => {
    expect(
      detectSheetRowChanges({
        previousRowCount: 1,
        rows: [
          ['Name', 'Date'],
          ['Alice', '2024-01-01'],
          ['Bob', '2024-06-01'],
          ['Carol', '2024-03-01'],
        ],
        triggerOn: 'row_added',
        rowScope: 'latest',
        dateColumn: 'Date',
      })
    ).toEqual({
      changed: true,
      newRows: [['Bob', '2024-06-01']],
      rowCount: 4,
      rows: [['Bob', '2024-06-01']],
      latestRow: ['Bob', '2024-06-01'],
    });
  });

  it('returns all rows for manual trigger mode', () => {
    expect(
      detectSheetRowChanges({
        previousRowCount: 0,
        rows: [['a'], ['b']],
        triggerOn: 'manual',
      })
    ).toEqual({
      changed: true,
      newRows: [['a'], ['b']],
      rowCount: 2,
      rows: [['a'], ['b']],
      latestRow: ['b'],
    });
  });
});

describe('pollIntervalMs', () => {
  it('maps poll modes to milliseconds', () => {
    expect(pollIntervalMs('every_minute')).toBe(60_000);
    expect(pollIntervalMs('every_5_minutes')).toBe(300_000);
    expect(pollIntervalMs('manual')).toBe(5_000);
  });
});

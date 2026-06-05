export type SheetRowScope = 'all' | 'latest';

function columnLetterToIndex(letter: string): number {
  let index = 0;
  for (const char of letter.toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index - 1;
}

function parseDateValue(value: unknown): number | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getTime();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1_000_000_000_000 ? value : value * 1000;
  }
  const text = String(value).trim();
  if (!text) return null;
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? null : parsed;
}

function resolveDateColumnIndex(
  rows: unknown[][],
  dateColumn?: string,
  headerRow?: unknown[]
): { index: number; dataRows: unknown[][] } {
  const trimmed = dateColumn?.trim();
  if (!trimmed || rows.length === 0) {
    return { index: -1, dataRows: rows };
  }

  if (/^[A-Z]{1,2}$/.test(trimmed)) {
    return { index: columnLetterToIndex(trimmed), dataRows: rows };
  }

  const header = headerRow ?? rows[0] ?? [];
  const headerIndex = header.findIndex(
    (cell) => String(cell ?? '').trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (headerIndex === -1) {
    return { index: -1, dataRows: rows };
  }

  return { index: headerIndex, dataRows: headerRow ? rows : rows.slice(1) };
}

export function pickLatestSheetRow(
  rows: unknown[][],
  options?: { dateColumn?: string; headerRow?: unknown[] }
): unknown[] | null {
  if (rows.length === 0) {
    return null;
  }

  const { index, dataRows } = resolveDateColumnIndex(rows, options?.dateColumn, options?.headerRow);
  const candidates = dataRows.length > 0 ? dataRows : rows;

  if (index === -1) {
    return candidates[candidates.length - 1] ?? null;
  }

  let bestRow = candidates[0] ?? null;
  let bestTime: number | null = parseDateValue(bestRow?.[index]);

  for (const row of candidates.slice(1)) {
    const time = parseDateValue(row[index]);
    if (time === null) continue;
    if (bestTime === null || time > bestTime) {
      bestTime = time;
      bestRow = row;
    }
  }

  return bestRow ?? candidates[candidates.length - 1] ?? null;
}

export function applySheetRowScope(
  rows: unknown[][],
  options?: { rowScope?: SheetRowScope; dateColumn?: string; headerRow?: unknown[] }
): { rows: unknown[][]; latestRow: unknown[] | null } {
  if ((options?.rowScope ?? 'all') === 'all') {
    return {
      rows,
      latestRow: rows.length > 0 ? (rows[rows.length - 1] ?? null) : null,
    };
  }

  const latestRow = pickLatestSheetRow(rows, {
    dateColumn: options?.dateColumn,
    headerRow: options?.headerRow,
  });
  return {
    rows: latestRow ? [latestRow] : [],
    latestRow,
  };
}

export function detectSheetRowChanges(input: {
  previousRowCount: number;
  rows: unknown[][];
  triggerOn?: 'manual' | 'row_added';
  rowScope?: SheetRowScope;
  dateColumn?: string;
}): {
  changed: boolean;
  newRows: unknown[][];
  rowCount: number;
  rows: unknown[][];
  latestRow: unknown[] | null;
} {
  const rowCount = input.rows.length;
  const triggerOn = input.triggerOn ?? 'row_added';
  const scopeOptions = {
    rowScope: input.rowScope,
    dateColumn: input.dateColumn,
    headerRow: input.rows[0],
  };

  if (triggerOn === 'manual') {
    const scoped = applySheetRowScope(input.rows, scopeOptions);
    return {
      changed: scoped.rows.length > 0,
      newRows: scoped.rows,
      rowCount,
      rows: scoped.rows,
      latestRow: scoped.latestRow,
    };
  }

  if (rowCount <= input.previousRowCount) {
    return { changed: false, newRows: [], rowCount, rows: [], latestRow: null };
  }

  const addedRows = input.rows.slice(input.previousRowCount);
  const scopedAdded = applySheetRowScope(addedRows, scopeOptions);
  const scopedAll = applySheetRowScope(input.rows, scopeOptions);

  return {
    changed: scopedAdded.rows.length > 0,
    newRows: scopedAdded.rows,
    rowCount,
    rows: scopedAll.rows,
    latestRow: scopedAdded.latestRow ?? scopedAll.latestRow,
  };
}

export function pollIntervalMs(
  pollMode?: 'manual' | 'every_minute' | 'every_5_minutes' | 'every_15_minutes' | 'every_hour' | 'every_day'
): number {
  switch (pollMode) {
    case 'every_minute':
      return 60_000;
    case 'every_5_minutes':
      return 5 * 60_000;
    case 'every_15_minutes':
      return 15 * 60_000;
    case 'every_hour':
      return 60 * 60_000;
    case 'every_day':
      return 24 * 60 * 60_000;
    default:
      return 5_000;
  }
}

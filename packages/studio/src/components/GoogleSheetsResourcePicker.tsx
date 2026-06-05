import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchCredentials, fetchGoogleSpreadsheets, fetchGoogleSpreadsheetSheets } from '../api';
import { GOOGLE_INTEGRATION_PLUGIN_ID } from '../lib/credentialTypes';
import { normalizeSpreadsheetId } from '../lib/googleSheets';
import { CredentialEditorOverlay } from './credentials/CredentialEditorOverlay';

interface GoogleSheetsResourcePickerProps {
  credentialRef?: string;
  spreadsheetId?: string;
  spreadsheetName?: string;
  sheetName?: string;
  documentMode?: 'list' | 'id';
  sheetMode?: 'list' | 'name';
  returnTo?: string;
  onChange: (updates: {
    spreadsheetId?: string;
    spreadsheetName?: string;
    sheetName?: string;
    range?: string;
    documentMode?: 'list' | 'id';
    sheetMode?: 'list' | 'name';
  }) => void;
}

function filterSpreadsheets(
  spreadsheets: Array<{ id: string; name: string }>,
  query: string
): Array<{ id: string; name: string }> {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return spreadsheets;
  return spreadsheets.filter((sheet) => sheet.name.toLowerCase().includes(trimmed));
}

function filterSheetTabs(
  sheets: Array<{ sheetId: number; title: string }>,
  query: string
): Array<{ sheetId: number; title: string }> {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return sheets;
  return sheets.filter((sheet) => sheet.title.toLowerCase().includes(trimmed));
}

function isDriveScopeError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ((error as Error & { code?: string }).code === 'INSUFFICIENT_DRIVE_SCOPE') return true;
  return (
    error.message.includes('INSUFFICIENT_DRIVE_SCOPE') ||
    error.message.includes('insufficient authentication scopes') ||
    error.message.includes('Insufficient Permission')
  );
}

export function GoogleSheetsResourcePicker({
  credentialRef,
  spreadsheetId,
  spreadsheetName,
  sheetName,
  documentMode = 'list',
  sheetMode = 'list',
  returnTo,
  onChange,
}: GoogleSheetsResourcePickerProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [sheetSearch, setSheetSearch] = useState('');
  const [showReconnect, setShowReconnect] = useState(false);

  const credentialsQuery = useQuery({
    queryKey: ['credentials', GOOGLE_INTEGRATION_PLUGIN_ID],
    queryFn: () => fetchCredentials(GOOGLE_INTEGRATION_PLUGIN_ID),
    enabled: Boolean(credentialRef),
  });

  const selectedCredential = credentialsQuery.data?.credentials.find(
    (c) => c.credentialRef === credentialRef
  );
  const needsDriveReauth = selectedCredential?.needsDriveReauth ?? false;

  const spreadsheetsQuery = useQuery({
    queryKey: ['google-spreadsheets-prefetch', credentialRef],
    queryFn: () => fetchGoogleSpreadsheets(credentialRef!, { prefetch: true }),
    enabled: Boolean(credentialRef) && documentMode === 'list' && !needsDriveReauth,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const sheetsQuery = useQuery({
    queryKey: ['google-sheets-prefetch', credentialRef, spreadsheetId],
    queryFn: () => fetchGoogleSpreadsheetSheets(credentialRef!, spreadsheetId!),
    enabled: Boolean(credentialRef && spreadsheetId) && sheetMode === 'list' && !needsDriveReauth,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const allSpreadsheets = spreadsheetsQuery.data?.spreadsheets ?? [];
  const filteredSpreadsheets = useMemo(
    () => filterSpreadsheets(allSpreadsheets, search),
    [allSpreadsheets, search]
  );
  const allSheets = sheetsQuery.data?.sheets ?? [];
  const filteredSheets = useMemo(
    () => filterSheetTabs(allSheets, sheetSearch),
    [allSheets, sheetSearch]
  );
  const driveScopeError =
    needsDriveReauth ||
    (spreadsheetsQuery.error != null && isDriveScopeError(spreadsheetsQuery.error));

  useEffect(() => {
    if (!spreadsheetName || search) return;
    setSearch(spreadsheetName);
  }, [spreadsheetName, search]);

  useEffect(() => {
    setSheetSearch('');
  }, [spreadsheetId]);

  useEffect(() => {
    if (!sheetName || sheetSearch) return;
    setSheetSearch(sheetName);
  }, [sheetName, sheetSearch]);

  function handleReconnectSaved(ref: string) {
    void queryClient.invalidateQueries({ queryKey: ['credentials', GOOGLE_INTEGRATION_PLUGIN_ID] });
    void queryClient.invalidateQueries({ queryKey: ['google-spreadsheets-prefetch', ref] });
    void queryClient.invalidateQueries({ queryKey: ['google-sheets-prefetch', ref] });
    setShowReconnect(false);
  }

  const selectedSpreadsheetLabel = useMemo(() => {
    if (spreadsheetName) return spreadsheetName;
    const match = allSpreadsheets.find((s) => s.id === spreadsheetId);
    return match?.name ?? spreadsheetId ?? '';
  }, [spreadsheetName, allSpreadsheets, spreadsheetId]);

  return (
    <div className="google-sheets-resource-picker">
      {driveScopeError && (
        <div className="credential-scope-warning">
          <p>
            Spreadsheet search needs Google Drive access. Your account was connected before Drive
            permission was added — sign in again to grant it.
          </p>
          <button type="button" className="btn-execute" onClick={() => setShowReconnect(true)}>
            Reconnect Google account
          </button>
        </div>
      )}

      <label className="form-field">
        <span>Document</span>
        <div className="resource-mode-row">
          <select
            value={documentMode}
            onChange={(e) => onChange({ documentMode: e.target.value as 'list' | 'id' })}
          >
            <option value="list">From list</option>
            <option value="id">By ID</option>
          </select>
        </div>
      </label>

      {documentMode === 'list' ? (
        <>
          <label className="form-field">
            <span>Search spreadsheets</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                driveScopeError
                  ? 'Reconnect to enable search'
                  : spreadsheetsQuery.isLoading
                    ? 'Loading spreadsheets…'
                    : 'Filter loaded spreadsheets…'
              }
              disabled={!credentialRef || spreadsheetsQuery.isLoading || driveScopeError}
            />
            {credentialRef && !spreadsheetsQuery.isLoading && !driveScopeError && (
              <span className="panel-hint muted">
                {filteredSpreadsheets.length} of {allSpreadsheets.length} spreadsheet
                {allSpreadsheets.length === 1 ? '' : 's'}
                {search.trim() ? ` matching "${search.trim()}"` : ' loaded'}
              </span>
            )}
            {spreadsheetsQuery.isError && !driveScopeError && (
              <span className="panel-hint muted">
                {spreadsheetsQuery.error instanceof Error
                  ? spreadsheetsQuery.error.message
                  : 'Failed to load spreadsheets'}
              </span>
            )}
          </label>
          <label className="form-field">
            <span>Spreadsheet</span>
            <select
              value={spreadsheetId ?? ''}
              disabled={!credentialRef || spreadsheetsQuery.isLoading || driveScopeError}
              onChange={(e) => {
                const match =
                  filteredSpreadsheets.find((s) => s.id === e.target.value) ??
                  allSpreadsheets.find((s) => s.id === e.target.value);
                onChange({
                  spreadsheetId: e.target.value,
                  spreadsheetName: match?.name,
                  sheetName: undefined,
                  range: undefined,
                });
                if (match?.name) setSearch(match.name);
              }}
            >
              <option value="">
                {!credentialRef
                  ? 'Select a credential first'
                  : driveScopeError
                    ? 'Reconnect Google to list spreadsheets'
                    : spreadsheetsQuery.isLoading
                      ? 'Loading spreadsheets…'
                      : filteredSpreadsheets.length === 0
                        ? search.trim()
                          ? 'No spreadsheets match your filter'
                          : 'No spreadsheets found'
                        : 'Choose spreadsheet…'}
              </option>
              {filteredSpreadsheets.map((sheet) => (
                <option key={sheet.id} value={sheet.id}>
                  {sheet.name}
                </option>
              ))}
            </select>
          </label>
          {selectedSpreadsheetLabel && (
            <p className="panel-hint muted">Selected: {selectedSpreadsheetLabel}</p>
          )}
        </>
      ) : (
        <label className="form-field">
          <span>Spreadsheet ID</span>
          <input
            value={spreadsheetId ?? ''}
            onChange={(e) =>
              onChange({
                spreadsheetId: normalizeSpreadsheetId(e.target.value),
                spreadsheetName: undefined,
              })
            }
            placeholder="Paste spreadsheet ID or Google Sheets URL"
          />
        </label>
      )}

      <label className="form-field">
        <span>Sheet</span>
        <div className="resource-mode-row">
          <select
            value={sheetMode}
            onChange={(e) => onChange({ sheetMode: e.target.value as 'list' | 'name' })}
          >
            <option value="list">From list</option>
            <option value="name">By name</option>
          </select>
        </div>
      </label>

      {sheetMode === 'list' ? (
        <>
          <label className="form-field">
            <span>Search sheet tabs</span>
            <input
              value={sheetSearch}
              onChange={(e) => setSheetSearch(e.target.value)}
              placeholder={
                !spreadsheetId
                  ? 'Select a spreadsheet first'
                  : sheetsQuery.isLoading
                    ? 'Loading sheet tabs…'
                    : 'Filter loaded sheet tabs…'
              }
              disabled={!spreadsheetId || sheetsQuery.isLoading}
            />
            {spreadsheetId && !sheetsQuery.isLoading && (
              <span className="panel-hint muted">
                {filteredSheets.length} of {allSheets.length} sheet
                {allSheets.length === 1 ? '' : 's'}
                {sheetSearch.trim() ? ` matching "${sheetSearch.trim()}"` : ' loaded'}
              </span>
            )}
            {sheetsQuery.isError && (
              <span className="panel-hint muted">
                {sheetsQuery.error instanceof Error
                  ? sheetsQuery.error.message
                  : 'Failed to load sheet tabs'}
              </span>
            )}
          </label>
          <label className="form-field">
            <span>Sheet tab</span>
            <select
              value={sheetName ?? ''}
              disabled={!spreadsheetId || sheetsQuery.isLoading}
              onChange={(e) => {
                const title = e.target.value;
                onChange({
                  sheetName: title,
                  range: title ? `${title}!A:Z` : undefined,
                });
                if (title) setSheetSearch(title);
              }}
            >
              <option value="">
                {!spreadsheetId
                  ? 'Select a spreadsheet first'
                  : sheetsQuery.isLoading
                    ? 'Loading sheet tabs…'
                    : filteredSheets.length === 0
                      ? sheetSearch.trim()
                        ? 'No sheet tabs match your filter'
                        : 'No sheet tabs found'
                      : 'Choose sheet tab…'}
              </option>
              {filteredSheets.map((sheet) => (
                <option key={sheet.sheetId} value={sheet.title}>
                  {sheet.title}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <label className="form-field">
          <span>Sheet name</span>
          <input
            value={sheetName ?? ''}
            onChange={(e) => {
              const title = e.target.value;
              onChange({
                sheetName: title,
                range: title ? `${title}!A:Z` : undefined,
              });
            }}
            placeholder="Sheet1"
          />
        </label>
      )}

      {showReconnect && credentialRef && (
        <CredentialEditorOverlay
          pluginId={GOOGLE_INTEGRATION_PLUGIN_ID}
          credentialRef={credentialRef}
          returnTo={returnTo}
          onClose={() => setShowReconnect(false)}
          onSaved={handleReconnectSaved}
        />
      )}
    </div>
  );
}

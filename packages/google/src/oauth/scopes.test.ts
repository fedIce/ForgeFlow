import { describe, expect, it } from 'vitest';
import { credentialHasDriveScope } from './scopes.js';

describe('credentialHasDriveScope', () => {
  it('detects drive.readonly scope', () => {
    expect(
      credentialHasDriveScope(['https://www.googleapis.com/auth/drive.readonly'])
    ).toBe(true);
  });

  it('returns false when drive scope missing', () => {
    expect(
      credentialHasDriveScope([
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/gmail.send',
      ])
    ).toBe(false);
  });
});

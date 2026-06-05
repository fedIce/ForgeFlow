import { describe, expect, it } from 'vitest';
import { isOriginAllowed } from './widget-token.js';

describe('isOriginAllowed', () => {
  it('allows missing origin', () => {
    expect(isOriginAllowed(undefined, ['https://example.com'])).toBe(true);
  });

  it('allows literal null origin from file pages', () => {
    expect(isOriginAllowed('null', ['https://example.com'])).toBe(true);
  });

  it('allows any origin when wildcard configured', () => {
    expect(isOriginAllowed('https://customer-site.com', ['*'])).toBe(true);
  });

  it('enforces allowlist when configured', () => {
    expect(isOriginAllowed('https://allowed.com', ['https://allowed.com'])).toBe(true);
    expect(isOriginAllowed('https://blocked.com', ['https://allowed.com'])).toBe(false);
  });
});

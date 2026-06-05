import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ProviderInboundContext } from '../types.js';

function sortedParamString(params: Record<string, unknown>): string {
  return Object.keys(params)
    .sort()
    .reduce((acc, key) => {
      const value = params[key];
      if (value === undefined || value === null) return acc;
      return acc + key + String(value);
    }, '');
}

export function computeTwilioSignature(url: string, params: Record<string, unknown>, authToken: string): string {
  const payload = url + sortedParamString(params);
  return createHmac('sha1', authToken).update(payload, 'utf8').digest('base64');
}

export function verifyTwilioSignature(
  url: string,
  params: Record<string, unknown>,
  authToken: string,
  signatureHeader: string | undefined
): boolean {
  if (!signatureHeader?.trim()) return false;
  const expected = computeTwilioSignature(url, params, authToken);
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(signatureHeader.trim());
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, actualBuffer);
}

function urlSignatureVariants(url: string): string[] {
  const variants = new Set<string>([url]);
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    variants.add(`${parsed.origin}${path}${parsed.search}`);
    variants.add(`${parsed.origin}${path}/${parsed.search}`.replace('/?/', '/?'));
    if (parsed.pathname.endsWith('/') && parsed.pathname.length > 1) {
      variants.add(`${parsed.origin}${parsed.pathname.slice(0, -1)}${parsed.search}`);
    }
    if (parsed.protocol === 'https:') {
      variants.add(`http://${parsed.host}${parsed.pathname}${parsed.search}`);
    }
  } catch {
    // keep original url only
  }
  return [...variants];
}

export function verifyTwilioSignatureWithCandidates(
  urls: string[],
  params: Record<string, unknown>,
  authToken: string,
  signatureHeader: string | undefined
): boolean {
  const candidates = new Set<string>();
  for (const url of urls) {
    for (const variant of urlSignatureVariants(url)) {
      candidates.add(variant);
    }
  }
  for (const url of candidates) {
    if (verifyTwilioSignature(url, params, authToken, signatureHeader)) {
      return true;
    }
  }
  return false;
}

export function buildTwilioWebhookUrlCandidates(origins: string[], pathWithQuery: string): string[] {
  const candidates = new Set<string>();
  for (const origin of origins) {
    const base = origin.replace(/\/$/, '');
    for (const variant of urlSignatureVariants(`${base}${pathWithQuery}`)) {
      candidates.add(variant);
    }
  }
  return [...candidates];
}

export function readTwilioParams(ctx: ProviderInboundContext): Record<string, unknown> {
  if (Object.keys(ctx.body).length > 0) return ctx.body;
  return ctx.query;
}

export function twilioSignatureFromHeaders(headers: ProviderInboundContext['headers']): string | undefined {
  const header = headers['x-twilio-signature'];
  if (typeof header === 'string') return header;
  if (Array.isArray(header)) return header[0];
  return undefined;
}

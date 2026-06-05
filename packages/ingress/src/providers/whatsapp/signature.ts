import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWhatsAppSignature(
  rawBody: string,
  appSecret: string,
  signatureHeader: string | undefined
): boolean {
  if (!signatureHeader?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  const actual = signatureHeader.slice('sha256='.length);
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, actualBuffer);
}

export function whatsAppSignatureFromHeaders(
  headers: Record<string, string | string[] | undefined>
): string | undefined {
  const header = headers['x-hub-signature-256'];
  if (typeof header === 'string') return header;
  if (Array.isArray(header)) return header[0];
  return undefined;
}

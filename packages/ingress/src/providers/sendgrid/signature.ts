import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifySendGridSignature(
  payload: string,
  publicKey: string,
  signatureHeader: string | undefined,
  timestampHeader: string | undefined
): boolean {
  if (!signatureHeader || !timestampHeader || !publicKey) return false;
  const signed = timestampHeader + payload;
  const expected = createHmac('sha256', publicKey).update(signed, 'utf8').digest('base64');
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(signatureHeader);
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, actualBuffer);
}

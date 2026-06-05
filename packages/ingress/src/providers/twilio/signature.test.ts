import { describe, expect, it } from 'vitest';
import { computeTwilioSignature, verifyTwilioSignature, verifyTwilioSignatureWithCandidates } from './signature.js';

describe('Twilio signature verification', () => {
  const authToken = '12345';
  const url = 'https://example.com/api/ingress/webhook/twilio';
  const params = {
    From: '+15017122661',
    To: '+15558675310',
    Body: 'Hello',
    MessageSid: 'SM123',
  };

  it('accepts valid signatures', () => {
    const signature = computeTwilioSignature(url, params, authToken);
    expect(verifyTwilioSignature(url, params, authToken, signature)).toBe(true);
  });

  it('rejects invalid signatures', () => {
    expect(verifyTwilioSignature(url, params, authToken, 'invalid')).toBe(false);
  });

  it('accepts signatures when the signed URL differs by trailing slash', () => {
    const signedUrl = `${url}/`;
    const signature = computeTwilioSignature(signedUrl, params, authToken);
    expect(
      verifyTwilioSignatureWithCandidates([url, signedUrl], params, authToken, signature)
    ).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { twilioSmsAdapter } from './sms-adapter.js';
import { whatsappAdapter } from '../whatsapp/adapter.js';
import { sendgridAdapter } from '../sendgrid/adapter.js';

describe('provider normalizers', () => {
  it('normalizes Twilio SMS payload', () => {
    const payload = twilioSmsAdapter.normalize({
      req: { method: 'POST', headers: {}, query: {}, body: {}, path: '/' },
      url: 'http://localhost/api/ingress/webhook/twilio',
      body: {
        From: '+15017122661',
        To: '+15558675310',
        Body: 'Table for 2',
        MessageSid: 'SM123',
      },
      query: {},
      headers: {},
    });

    expect(payload.from).toBe('+15017122661');
    expect(payload.body).toBe('Table for 2');
    expect(payload.channel).toBe('sms');
  });

  it('normalizes WhatsApp payload', () => {
    const payload = whatsappAdapter.normalize({
      req: { method: 'POST', headers: {}, query: {}, body: {}, path: '/' },
      url: 'http://localhost/api/ingress/webhook/whatsapp',
      body: {
        entry: [
          {
            changes: [
              {
                value: {
                  metadata: { phone_number_id: '12345', display_phone_number: '+15550001111' },
                  messages: [{ from: '15551234567', id: 'wamid.abc', text: { body: 'Hi' } }],
                },
              },
            ],
          },
        ],
      },
      query: {},
      headers: {},
    });

    expect(payload.body).toBe('Hi');
    expect(payload.provider_event_id).toBe('wamid.abc');
  });

  it('normalizes SendGrid inbound email payload', () => {
    const payload = sendgridAdapter.normalize({
      req: { method: 'POST', headers: {}, query: {}, body: {}, path: '/' },
      url: 'http://localhost/api/ingress/webhook/sendgrid',
      body: {
        from: 'guest@example.com',
        to: 'bookings@example.com',
        subject: 'Reservation',
        text: 'Table for 4 tonight',
        message_id: 'sg-123',
      },
      query: {},
      headers: {},
    });

    expect(payload.subject).toBe('Reservation');
    expect(payload.channel).toBe('email');
  });
});

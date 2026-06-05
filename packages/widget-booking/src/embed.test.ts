import { describe, expect, it, vi } from 'vitest';
import { renderBookingWidget, submitWidgetBooking } from './embed.js';

describe('widget-booking embed', () => {
  it('submits booking fields to ingress API', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ received: true, status: 'completed' }),
    })) as unknown as typeof fetch;

    await submitWidgetBooking(
      'http://localhost:3001',
      'test-token',
      { customer_name: 'Alice', party_size: 2 },
      fetchImpl
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:3001/api/ingress/widget',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'x-flowforge-widget-token': 'test-token',
        }),
      })
    );
  });

  it('renders form fields from config', () => {
    const mount = document.createElement('div');
    renderBookingWidget(
      mount,
      {
        title: 'Book',
        submitLabel: 'Send',
        fields: [{ name: 'customer_name', label: 'Name', type: 'string', required: true }],
        theme: {},
      },
      { token: 't', apiOrigin: 'http://localhost:3001' }
    );

    expect(mount.querySelector('input[name="customer_name"]')).toBeTruthy();
    expect(mount.textContent).toContain('Book');
  });
});

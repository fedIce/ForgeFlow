export async function sendWhatsAppCloudText(input: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  text: string;
}): Promise<{ messageId?: string }> {
  const to = input.to.replace(/\D/g, '');
  if (!to) {
    throw new Error('WhatsApp recipient phone number is required');
  }

  const body = input.text.trim().slice(0, 4096);
  if (!body) {
    throw new Error('WhatsApp message text is required');
  }

  const response = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(input.phoneNumberId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body },
      }),
    }
  );

  const payload = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    messages?: Array<{ id?: string }>;
  };

  if (!response.ok) {
    throw new Error(payload.error?.message ?? `WhatsApp Cloud API send failed (${response.status})`);
  }

  return { messageId: payload.messages?.[0]?.id };
}

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_API_HOST = 'https://generativelanguage.googleapis.com';
export const GEMINI_MODEL_PLUGIN_ID = 'ai_model.gemini';

export async function testGeminiConnection(options: {
  apiKey: string;
  host?: string;
  model?: string;
}): Promise<{ ok: true; model: string }> {
  const host = (options.host?.trim() || DEFAULT_GEMINI_API_HOST).replace(/\/$/, '');
  const model = options.model?.trim() || DEFAULT_GEMINI_MODEL;
  const url = `${host}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(options.apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      generationConfig: { maxOutputTokens: 8 },
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Gemini connection test failed (${res.status}): ${detail.slice(0, 400)}`);
  }

  return { ok: true, model };
}

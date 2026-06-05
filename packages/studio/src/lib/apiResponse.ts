export async function readApiJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) {
    throw new Error(`Empty response from API (${res.status})`);
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    if (text.trimStart().startsWith('<!DOCTYPE') || text.trimStart().startsWith('<html')) {
      throw new Error(
        `API returned HTML instead of JSON (${res.status}). ` +
          'Start the API with `npm run dev:api` on port 3001, then retry.'
      );
    }
    throw new Error(`Invalid API response (${res.status}): ${text.slice(0, 120)}`);
  }
}

export async function readApiError(res: Response, requestUrl?: string): Promise<string> {
  try {
    const body = await readApiJson<{ error?: string }>(res);
    const message = body.error ?? `Request failed (${res.status})`;
    if (
      res.status === 404 &&
      message === 'API route not found' &&
      (requestUrl?.includes('/auth/') ||
        requestUrl?.includes('/ai/') ||
        requestUrl?.includes('/credentials/gemini/') ||
        requestUrl?.includes('/call-log') ||
        requestUrl?.includes('/trigger-listen') ||
        requestUrl?.includes('/whatsapp-web/') ||
        /\/workflows\/[^/]+$/.test(requestUrl ?? ''))
    ) {
      const url = requestUrl ?? '';
      const feature = url.includes('/whatsapp-web/')
        ? 'WhatsApp Web login'
        : url.includes('/call-log')
          ? 'Call log'
          : url.includes('/trigger-listen')
            ? 'Trigger listen'
            : /\/workflows\/[^/]+$/.test(url)
              ? 'Workflow delete'
              : url.includes('/ai/')
                ? 'AI compile'
                : url.includes('/credentials/gemini/')
                  ? 'Gemini credentials'
                  : 'Auth';
      return `${feature} API is unavailable. Restart the API with \`npm run dev:api\` so it picks up the latest routes.`;
    }
    return message;
  } catch (err) {
    return err instanceof Error ? err.message : `Request failed (${res.status})`;
  }
}

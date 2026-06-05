export interface WidgetFieldDefinition {
  name: string;
  label: string;
  type: 'string' | 'number' | 'email' | 'tel' | 'textarea';
  required?: boolean;
  placeholder?: string;
}

export interface WidgetConfigResponse {
  title: string;
  submitLabel: string;
  fields: WidgetFieldDefinition[];
  theme: Record<string, unknown>;
}

export interface WidgetEmbedOptions {
  token: string;
  apiOrigin: string;
  mount?: HTMLElement;
  fetchImpl?: typeof fetch;
}

function readScriptAttributes(script: HTMLScriptElement): { token: string; apiOrigin: string } {
  const token = script.getAttribute('data-token')?.trim() ?? '';
  const apiOrigin =
    script.getAttribute('data-api-origin')?.trim() ??
    `${window.location.protocol}//${window.location.host}`;
  return { token, apiOrigin };
}

export async function fetchWidgetConfig(
  apiOrigin: string,
  token: string,
  fetchImpl: typeof fetch = fetch
): Promise<WidgetConfigResponse> {
  const origin = apiOrigin.replace(/\/$/, '');
  const res = await fetchImpl(`${origin}/api/widgets/config?token=${encodeURIComponent(token)}`);
  if (!res.ok) {
    throw new Error(`Failed to load widget config (${res.status})`);
  }
  return res.json() as Promise<WidgetConfigResponse>;
}

export async function submitWidgetBooking(
  apiOrigin: string,
  token: string,
  fields: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch
): Promise<{ received: boolean; runId?: string; status?: string }> {
  const origin = apiOrigin.replace(/\/$/, '');
  const res = await fetchImpl(`${origin}/api/ingress/widget`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-flowforge-widget-token': token,
    },
    body: JSON.stringify({ token, fields }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `Widget submit failed (${res.status})`);
  }
  return res.json() as Promise<{ received: boolean; runId?: string; status?: string }>;
}

function fieldInputType(type: WidgetFieldDefinition['type']): string {
  if (type === 'textarea') return 'textarea';
  if (type === 'string') return 'text';
  return type;
}

export function renderBookingWidget(
  mount: HTMLElement,
  config: WidgetConfigResponse,
  options: { token: string; apiOrigin: string; fetchImpl?: typeof fetch }
): { form: HTMLFormElement; destroy: () => void } {
  mount.innerHTML = '';
  mount.classList.add('flowforge-booking-widget');

  const theme = config.theme ?? {};
  const primary = String(theme.primaryColor ?? '#2563eb');

  const container = document.createElement('div');
  container.style.fontFamily = 'system-ui, sans-serif';
  container.style.maxWidth = '420px';
  container.style.padding = '16px';
  container.style.border = '1px solid #e5e7eb';
  container.style.borderRadius = '8px';

  const title = document.createElement('h3');
  title.textContent = config.title;
  title.style.margin = '0 0 12px';
  container.appendChild(title);

  const form = document.createElement('form');
  form.style.display = 'grid';
  form.style.gap = '10px';

  const values: Record<string, HTMLInputElement | HTMLTextAreaElement> = {};

  for (const field of config.fields) {
    const label = document.createElement('label');
    label.style.display = 'grid';
    label.style.gap = '4px';
    label.style.fontSize = '14px';

    const span = document.createElement('span');
    span.textContent = field.label + (field.required ? ' *' : '');
    label.appendChild(span);

    const inputType = fieldInputType(field.type);
    const input =
      inputType === 'textarea'
        ? document.createElement('textarea')
        : document.createElement('input');

    if (input instanceof HTMLInputElement) {
      input.type = inputType;
    }
    input.name = field.name;
    input.required = Boolean(field.required);
    if (field.placeholder) input.placeholder = field.placeholder;
    input.style.padding = '8px';
    input.style.border = '1px solid #d1d5db';
    input.style.borderRadius = '4px';

    values[field.name] = input;
    label.appendChild(input);
    form.appendChild(label);
  }

  const status = document.createElement('p');
  status.style.margin = '0';
  status.style.fontSize = '13px';
  status.hidden = true;

  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.textContent = config.submitLabel;
  submit.style.padding = '10px 14px';
  submit.style.background = primary;
  submit.style.color = '#fff';
  submit.style.border = 'none';
  submit.style.borderRadius = '4px';
  submit.style.cursor = 'pointer';

  form.appendChild(status);
  form.appendChild(submit);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    status.hidden = false;
    status.textContent = 'Submitting…';
    submit.disabled = true;

    try {
      const fields: Record<string, unknown> = {};
      for (const [name, input] of Object.entries(values)) {
        const raw = input.value.trim();
        const fieldDef = config.fields.find((f) => f.name === name);
        fields[name] = fieldDef?.type === 'number' ? Number(raw) : raw;
      }

      const result = await submitWidgetBooking(
        options.apiOrigin,
        options.token,
        fields,
        options.fetchImpl
      );
      status.textContent = result.received ? 'Booking submitted. Thank you!' : 'Submitted.';
      status.style.color = '#15803d';
      form.reset();
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Submit failed';
      status.style.color = '#b91c1c';
    } finally {
      submit.disabled = false;
    }
  });

  container.appendChild(form);
  mount.appendChild(container);

  return {
    form,
    destroy: () => {
      mount.innerHTML = '';
      mount.classList.remove('flowforge-booking-widget');
    },
  };
}

export async function mountBookingWidget(options: WidgetEmbedOptions): Promise<{ destroy: () => void }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const config = await fetchWidgetConfig(options.apiOrigin, options.token, fetchImpl);
  const mount = options.mount ?? document.createElement('div');
  if (!options.mount) {
    document.body.appendChild(mount);
  }
  const rendered = renderBookingWidget(mount, config, {
    token: options.token,
    apiOrigin: options.apiOrigin,
    fetchImpl,
  });
  return { destroy: rendered.destroy };
}

function autoBootFromScriptTag(): void {
  const current = document.currentScript;
  if (!(current instanceof HTMLScriptElement)) return;

  const { token, apiOrigin } = readScriptAttributes(current);
  if (!token) return;

  const mount = document.createElement('div');
  current.insertAdjacentElement('afterend', mount);

  void mountBookingWidget({ token, apiOrigin, mount }).catch((err) => {
    mount.textContent = err instanceof Error ? err.message : 'Widget failed to load';
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoBootFromScriptTag);
  } else {
    autoBootFromScriptTag();
  }
}

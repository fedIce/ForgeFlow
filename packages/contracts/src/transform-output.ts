export interface TransformConfig {
  uppercaseAliases?: Record<string, string>;
  trimStrings?: boolean;
  coerceNumbers?: boolean;
}

function normalizeTransformValue(
  value: unknown,
  options: { trimStrings: boolean; coerceNumbers: boolean }
): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    const text = options.trimStrings ? value.trim() : value;
    if (options.coerceNumbers && text !== '' && /^-?\d+(?:\.\d+)?$/.test(text)) {
      const number = Number(text);
      if (Number.isFinite(number)) {
        return number;
      }
    }
    return text;
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalizeTransformValue(item, options));
  }

  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        normalizeTransformValue(item, options),
      ])
    );
  }

  return value;
}

export function buildTransformOutput(
  inputContext: Record<string, unknown>,
  config?: TransformConfig
): Record<string, unknown> {
  const trimStrings = config?.trimStrings !== false;
  const coerceNumbers = config?.coerceNumbers !== false;
  const uppercaseAliases = config?.uppercaseAliases ?? {};

  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(inputContext)) {
    if (key.startsWith('_')) {
      continue;
    }
    output[key] = normalizeTransformValue(value, { trimStrings, coerceNumbers });
  }

  for (const [source, target] of Object.entries(uppercaseAliases)) {
    const sourceValue = output[source];
    if (sourceValue === undefined || sourceValue === null) {
      continue;
    }
    output[target] = String(sourceValue).toUpperCase();
  }

  return output;
}

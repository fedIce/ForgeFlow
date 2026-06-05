import type { PluginManifest } from '@flowforge/plugin-sdk';
import { ExpressionInput } from './ExpressionInput';
import { buildPreviewContext, previewExpression } from '../lib/expressionPreview';
import { enrichSampleFromManifest } from '../lib/outputTree';

interface SchemaFormProps {
  schema?: Record<string, unknown>;
  values: Record<string, unknown>;
  onChange: (values: Record<string, unknown>) => void;
}

export function SchemaForm({ schema, values, onChange }: SchemaFormProps) {
  if (!schema || !schema.properties) {
    return <p className="muted">No configuration schema</p>;
  }

  const properties = schema.properties as Record<string, Record<string, unknown>>;
  const required = (schema.required as string[]) ?? [];

  return (
    <div className="schema-form">
      {Object.entries(properties).map(([key, prop]) => (
        <label key={key} className="form-field">
          <span>{String(prop.title ?? key)}{required.includes(key) ? ' *' : ''}</span>
          <FieldInput
            prop={prop}
            value={values[key]}
            onChange={(val) => onChange({ ...values, [key]: val })}
          />
        </label>
      ))}
    </div>
  );
}

function FieldInput({
  prop,
  value,
  onChange,
}: {
  prop: Record<string, unknown>;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  if (prop.enum) {
    return (
      <select value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {(prop.enum as string[]).map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    );
  }

  if (prop.type === 'number' || prop.type === 'integer') {
    return (
      <input
        type="number"
        value={value === undefined ? '' : String(value)}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
      />
    );
  }

  if (prop.type === 'boolean') {
    return (
      <input
        type="checkbox"
        checked={Boolean(value)}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  }

  if (prop.type === 'string' || prop.format === 'uri') {
    return (
      <ExpressionInput
        value={String(value ?? '')}
        placeholder="Static text or {{node.output.field}} expressions"
        onChange={(val) => onChange(val)}
        rows={2}
      />
    );
  }

  return (
    <input
      type="text"
      value={String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

interface BindingFormProps {
  manifest?: PluginManifest;
  bindings: Record<string, unknown>;
  upstreamNodes: Array<{ id: string; manifest?: PluginManifest; cachedOutput?: Record<string, unknown> }>;
  onChange: (bindings: Record<string, unknown>) => void;
}

export function BindingForm({ manifest, bindings, upstreamNodes, onChange }: BindingFormProps) {
  if (!manifest?.inputs?.properties) {
    return <p className="muted">No input bindings</p>;
  }

  const props = manifest.inputs.properties as Record<string, Record<string, unknown>>;
  const previewContext = buildPreviewContext(
    upstreamNodes.map((node) => ({
      nodeId: node.id,
      sample: node.cachedOutput ?? enrichSampleFromManifest(node.manifest),
    }))
  );

  return (
    <div className="schema-form">
      <p className="expression-hint muted">Anything inside {'{{ }}'} is a token. Drop fields inline at the cursor.</p>
      {Object.entries(props).map(([key, prop]) => {
        const current = String(bindings[key] ?? '');
        return (
          <label key={key} className="form-field">
            <span>{String(prop.title ?? key)}</span>
            <ExpressionInput
              value={current}
              placeholder="Type text or drop output tokens inline…"
              onChange={(val) => onChange({ ...bindings, [key]: val })}
              preview={previewExpression(current, previewContext)}
              rows={3}
            />
          </label>
        );
      })}
    </div>
  );
}

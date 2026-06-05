interface KeyValueEditorProps {
  value: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
  addLabel?: string;
}

export function KeyValueEditor({ value, onChange, addLabel = 'Add header' }: KeyValueEditorProps) {
  const entries = Object.entries(value);

  const updateKey = (index: number, nextKey: string) => {
    const oldKey = entries[index]?.[0];
    if (!oldKey) return;
    const next = { ...value };
    const val = next[oldKey] ?? '';
    delete next[oldKey];
    if (nextKey) next[nextKey] = val;
    onChange(next);
  };

  const updateVal = (key: string, val: string) => {
    onChange({ ...value, [key]: val });
  };

  const remove = (key: string) => {
    const next = { ...value };
    delete next[key];
    onChange(next);
  };

  const add = () => {
    let i = entries.length + 1;
    let key = `header_${i}`;
    while (key in value) {
      i += 1;
      key = `header_${i}`;
    }
    onChange({ ...value, [key]: '' });
  };

  return (
    <div className="kv-editor">
      {entries.length === 0 && <p className="muted kv-empty">No custom headers configured.</p>}
      {entries.map(([key, val], index) => (
        <div key={`${key}-${index}`} className="kv-row">
          <input
            type="text"
            placeholder="Header name"
            value={key}
            onChange={(e) => updateKey(index, e.target.value)}
          />
          <input
            type="text"
            placeholder="Header value"
            value={val}
            onChange={(e) => updateVal(key, e.target.value)}
          />
          <button type="button" className="kv-remove" aria-label="Remove header" onClick={() => remove(key)}>
            ×
          </button>
        </div>
      ))}
      <button type="button" className="btn-secondary btn-sm" onClick={add}>
        + {addLabel}
      </button>
    </div>
  );
}

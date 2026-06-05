import { TOKEN_PATTERN } from '../lib/expressionPreview';
import { FLOWFORGE_TOKEN_MIME, readDroppedToken } from '../lib/nodeGraph';
import { useEffect, useRef, useState } from 'react';

interface ExpressionInputProps {
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  preview?: string;
  rows?: number;
}

function highlightExpression(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return escaped.replace(TOKEN_PATTERN, (match) => `<span class="expr-token">${match}</span>`);
}

export function insertAtSelection(current: string, insertion: string, start: number, end: number): {
  value: string;
  cursor: number;
} {
  const value = current.slice(0, start) + insertion + current.slice(end);
  return { value, cursor: start + insertion.length };
}

export function ExpressionInput({ value, placeholder, onChange, preview, rows = 3 }: ExpressionInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const syncScroll = () => {
    if (textareaRef.current && highlightRef.current) {
      highlightRef.current.scrollTop = textareaRef.current.scrollTop;
      highlightRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };

  useEffect(() => {
    syncScroll();
  }, [value]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const token = readDroppedToken(e.dataTransfer);
    if (!token) return;

    const el = textareaRef.current;
    if (!el) {
      onChange(value ? `${value}${token}` : token);
      return;
    }

    el.focus();
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const { value: next, cursor } = insertAtSelection(value, token, start, end);
    onChange(next);
    requestAnimationFrame(() => {
      el.selectionStart = cursor;
      el.selectionEnd = cursor;
    });
  };

  return (
    <div className={`expression-input-wrap ${dragOver ? 'expression-input-drop-target' : ''}`}>
      <div className="expression-input-editor">
        <div
          ref={highlightRef}
          className="expression-input-highlight"
          aria-hidden
          dangerouslySetInnerHTML={{ __html: `${highlightExpression(value)}\n` }}
        />
        <textarea
          ref={textareaRef}
          className="expression-input"
          value={value}
          rows={rows}
          spellCheck={false}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
        />
      </div>
      {preview !== undefined && (
        <div className="expression-result">
          <span className="expression-result-label">Result</span>
          <pre className="expression-result-value">{preview || '—'}</pre>
        </div>
      )}
    </div>
  );
}

export function setDragToken(e: React.DragEvent, token: string) {
  e.dataTransfer.setData(FLOWFORGE_TOKEN_MIME, token);
  e.dataTransfer.setData('text/plain', token);
  e.dataTransfer.effectAllowed = 'copy';
}

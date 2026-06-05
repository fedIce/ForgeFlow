import { useEffect, useRef, useState } from 'react';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import { buildSampleOutput } from '../lib/nodeGraph';

interface NodeOutputPreviewProps {
  nodeId: string;
  handleId: string;
  cachedResult?: NodeExecutionOutput | null;
  manifest?: PluginManifest;
  anchorRect: DOMRect | null;
}

function previewSnippet(data: Record<string, unknown>, maxFields = 6): string {
  const entries = Object.entries(data).slice(0, maxFields);
  const snippet = Object.fromEntries(entries);
  const json = JSON.stringify(snippet, null, 2);
  if (Object.keys(data).length > maxFields) {
    return `${json.slice(0, -2)}\n  …\n}`;
  }
  return json;
}

export function NodeOutputPreview({
  nodeId,
  handleId,
  cachedResult,
  manifest,
  anchorRect,
}: NodeOutputPreviewProps) {
  const [visible, setVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  if (!visible || !anchorRect) return null;

  const output = cachedResult?.status === 'success' ? cachedResult.output : undefined;
  const sample = output ?? buildSampleOutput(manifest);
  const hasCached = cachedResult?.status === 'success' && !!output;
  const hasSample = Object.keys(sample).length > 0;

  const top = anchorRect.top + window.scrollY;
  const left = anchorRect.right + 12;

  return (
    <div
      className="node-output-preview nopan nodrag"
      style={{ top, left }}
      onMouseEnter={() => {
        if (hideTimer.current) clearTimeout(hideTimer.current);
        setVisible(true);
      }}
      onMouseLeave={() => {
        hideTimer.current = setTimeout(() => setVisible(false), 150);
      }}
      data-node-id={nodeId}
      data-handle-id={handleId}
    >
      <div className="node-output-preview-header">
        {handleId === 'onError' ? 'Error output' : 'Output'}
      </div>
      {cachedResult?.status === 'error' ? (
        <p className="node-output-preview-empty">{cachedResult.error?.message ?? 'Execution failed'}</p>
      ) : hasCached || hasSample ? (
        <pre>{previewSnippet(sample as Record<string, unknown>)}</pre>
      ) : (
        <p className="node-output-preview-empty">No output yet — execute to preview</p>
      )}
      {!hasCached && hasSample && (
        <span className="node-output-preview-hint">Sample from schema</span>
      )}
    </div>
  );
}

export function schedulePreviewHide(setVisible: (v: boolean) => void, delayMs = 150) {
  return setTimeout(() => setVisible(false), delayMs);
}

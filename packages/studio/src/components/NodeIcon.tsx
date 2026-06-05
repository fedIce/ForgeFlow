import type { ReactNode } from 'react';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import { inferCategoryFromType } from '@flowforge/canvas-core';

const CATEGORY_COLORS: Record<string, string> = {
  trigger: '#e86a17',
  action: '#1f6feb',
  ai_agent: '#8957e5',
  utility: '#d29922',
  data_store: '#db6d28',
  other: '#484f58',
};

function iconPaths(nodeType: string): ReactNode {
  switch (nodeType) {
    case 'trigger.webhook':
      return (
        <>
          <path d="M10 14h4v6h-4z" />
          <path d="M8 20h8v2H8z" />
          <path d="M11 8h2v6h-2z" />
          <circle cx="12" cy="6" r="2" />
        </>
      );
    case 'action.transform':
      return (
        <>
          <path d="M7 8h10v2H7zM7 14h10v2H7z" />
          <path d="M15 9l3 3-3 3M9 15l-3-3 3-3" />
        </>
      );
    case 'action.notify':
      return (
        <>
          <path d="M12 4a4 4 0 0 1 4 4v3l2 2v1H6v-1l2-2V8a4 4 0 0 1 4-4z" />
          <path d="M10 18a2 2 0 0 0 4 0" />
        </>
      );
    case 'action.validate':
      return (
        <>
          <path d="M8 12l2.5 2.5L16 9" fill="none" stroke="currentColor" strokeWidth="2" />
          <rect x="5" y="5" width="14" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        </>
      );
    case 'action.log':
      return (
        <>
          <path d="M8 6h8v12H8z" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M10 10h4M10 13h4M10 16h2" />
        </>
      );
    case 'action.gmail.send':
      return (
        <>
          <path d="M4 6h16v12H4z" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M4 7l8 6 8-6" fill="none" stroke="currentColor" strokeWidth="2" />
        </>
      );
    case 'action.google.sheets':
      return (
        <>
          <rect x="5" y="5" width="14" height="14" rx="1" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M5 10h14M5 14h14M10 5v14" />
        </>
      );
    case 'action.aggregate':
      return (
        <>
          <path d="M6 10h4v8H6zM14 6h4v12h-4z" />
          <path d="M10 14h4" />
        </>
      );
    default:
      if (nodeType.startsWith('trigger.')) {
        return <path d="M13 3L4 14h7l-1 7 9-11h-7l1-7z" />;
      }
      if (nodeType.startsWith('ai_agent.') || nodeType.startsWith('ai.')) {
        return (
          <>
            <circle cx="12" cy="10" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M6 18c0-3 2.5-5 6-5s6 2 6 5" fill="none" stroke="currentColor" strokeWidth="2" />
          </>
        );
      }
      return <path d="M8 8h8v8H8z" />;
  }
}

interface NodeIconProps {
  nodeType: string;
  manifest?: PluginManifest;
  size?: number;
}

export function NodeIcon({ nodeType, manifest, size = 28 }: NodeIconProps) {
  const category = manifest?.category ?? inferCategoryFromType(nodeType);
  const color = CATEGORY_COLORS[category] ?? CATEGORY_COLORS.other;

  return (
    <span
      className="flow-node-icon"
      style={{ backgroundColor: color, width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" width={size * 0.55} height={size * 0.55} fill="currentColor">
        {iconPaths(nodeType)}
      </svg>
    </span>
  );
}

import type { PluginManifest } from '@flowforge/plugin-sdk';
import { buildSampleOutput, sampleValueForType } from './nodeGraph';

export interface OutputTreeNode {
  key: string;
  label: string;
  path: string[];
  type: string;
  value: unknown;
  token: string;
  children: OutputTreeNode[];
}

export function buildOutputTokenFromPath(nodeId: string, path: string[]): string {
  if (path.length === 0) return `{{${nodeId}.output}}`;
  return `{{${nodeId}.output.${path.join('.')}}}`;
}

export function buildOutputTree(
  nodeId: string,
  manifest?: PluginManifest,
  outputData?: Record<string, unknown>
): OutputTreeNode {
  const sample = outputData ?? buildSampleOutput(manifest);

  if (outputData) {
    const children = Object.entries(outputData)
      .filter(([key]) => !key.startsWith('_'))
      .map(([key, value]) =>
        buildTreeNode(nodeId, key, key, inferType(value), value, [key])
      );

    return {
      key: '__root__',
      label: 'Output',
      path: [],
      type: 'object',
      value: sample,
      token: buildOutputTokenFromPath(nodeId, []),
      children,
    };
  }

  const props = (manifest?.outputs?.properties ?? {}) as Record<string, { type?: string; title?: string }>;

  const children = Object.entries(props).map(([key, schema]) =>
    buildTreeNode(nodeId, key, schema.title ?? key, schema.type ?? inferType(sample[key]), sample[key], [key])
  );

  return {
    key: '__root__',
    label: 'Output',
    path: [],
    type: 'object',
    value: sample,
    token: buildOutputTokenFromPath(nodeId, []),
    children,
  };
}

function buildTreeNode(
  nodeId: string,
  key: string,
  label: string,
  type: string,
  value: unknown,
  path: string[]
): OutputTreeNode {
  const children =
    type === 'object' && value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) =>
          buildTreeNode(
            nodeId,
            childKey,
            childKey,
            inferType(childValue),
            childValue,
            [...path, childKey]
          )
        )
      : type === 'array' && Array.isArray(value)
        ? value.map((item, index) =>
            buildTreeNode(nodeId, String(index), `[${index}]`, inferType(item), item, [...path, String(index)])
          )
        : [];

  return {
    key: path.join('.') || key,
    label,
    path,
    type,
    value,
    token: buildOutputTokenFromPath(nodeId, path),
    children,
  };
}

function inferType(value: unknown): string {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return typeof value;
}

export interface FlatOutputRow {
  path: string[];
  label: string;
  type: string;
  sample: string;
  token: string;
}

export function flattenOutputTree(tree: OutputTreeNode): FlatOutputRow[] {
  const rows: FlatOutputRow[] = [];

  function walk(node: OutputTreeNode, includeSelf: boolean) {
    if (includeSelf && node.key !== '__root__') {
      rows.push({
        path: node.path,
        label: node.label,
        type: node.type,
        sample: formatSample(node.value),
        token: node.token,
      });
    }
    for (const child of node.children) {
      walk(child, true);
    }
  }

  walk(tree, false);
  if (tree.path.length === 0 && tree.children.length === 0) {
    rows.push({
      path: [],
      label: tree.label,
      type: tree.type,
      sample: formatSample(tree.value),
      token: tree.token,
    });
  }
  return rows;
}

export function formatSample(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function filterOutputTree(tree: OutputTreeNode, query: string): OutputTreeNode | null {
  const q = query.trim().toLowerCase();
  if (!q) return tree;

  function filterNode(node: OutputTreeNode): OutputTreeNode | null {
    const selfMatch =
      node.label.toLowerCase().includes(q) ||
      node.token.toLowerCase().includes(q) ||
      node.path.join('.').toLowerCase().includes(q);

    const filteredChildren = node.children
      .map((child) => filterNode(child))
      .filter((child): child is OutputTreeNode => child !== null);

    if (selfMatch || filteredChildren.length > 0) {
      return { ...node, children: filteredChildren.length > 0 ? filteredChildren : node.children };
    }
    return null;
  }

  return filterNode(tree);
}

export function enrichSampleFromManifest(manifest?: PluginManifest): Record<string, unknown> {
  const props = (manifest?.outputs?.properties ?? {}) as Record<string, { type?: string; default?: unknown }>;
  const sample: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(props)) {
    sample[key] =
      schema.default !== undefined ? schema.default : sampleValueForType(schema.type);
  }
  return sample;
}

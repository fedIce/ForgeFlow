import { useState } from 'react';
import type { OutputTreeNode } from '../lib/outputTree';
import { setDragToken } from './ExpressionInput';

const TYPE_ICONS: Record<string, string> = {
  string: 'T',
  number: '#',
  integer: '#',
  boolean: 'B',
  object: '{ }',
  array: '[ ]',
  null: '∅',
};

interface OutputSchemaTreeProps {
  tree: OutputTreeNode;
  defaultExpanded?: boolean;
}

function SchemaTreeNode({ node, depth = 0 }: { node: OutputTreeNode; depth?: number }) {
  const [expanded, setExpanded] = useState(depth < 1);
  const hasChildren = node.children.length > 0;
  const icon = TYPE_ICONS[node.type] ?? '?';

  return (
    <li className="schema-tree-node">
      <div
        className={`schema-tree-row ${hasChildren || node.key !== '__root__' ? 'schema-tree-draggable' : ''}`}
        style={{ paddingLeft: `${depth * 0.85 + 0.35}rem` }}
        draggable={node.key !== '__root__'}
        onDragStart={(e) => node.key !== '__root__' && setDragToken(e, node.token)}
        title={node.key !== '__root__' ? `Drag: ${node.token}` : undefined}
      >
        {hasChildren ? (
          <button
            type="button"
            className="schema-tree-toggle"
            aria-label={expanded ? 'Collapse' : 'Expand'}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '▾' : '▸'}
          </button>
        ) : (
          <span className="schema-tree-spacer" />
        )}
        <span className={`schema-tree-icon schema-tree-icon-${node.type}`}>{icon}</span>
        <span className="schema-tree-label">{node.label}</span>
        <span className="schema-tree-type">{node.type}</span>
      </div>
      {hasChildren && expanded && (
        <ul className="schema-tree-children">
          {node.children.map((child) => (
            <SchemaTreeNode key={child.key} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function OutputSchemaTree({ tree }: OutputSchemaTreeProps) {
  if (tree.children.length === 0 && tree.key === '__root__') {
    return <p className="muted">No output fields declared.</p>;
  }

  return (
    <ul className="schema-tree">
      {tree.key === '__root__' ? (
        tree.children.map((child) => <SchemaTreeNode key={child.key} node={child} />)
      ) : (
        <SchemaTreeNode node={tree} />
      )}
    </ul>
  );
}

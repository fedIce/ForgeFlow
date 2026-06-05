import { describe, expect, it } from 'vitest';
import { insertAtSelection } from './ExpressionInput';
import { buildOutputTree, flattenOutputTree } from '../lib/outputTree';
import { previewExpression } from '../lib/expressionPreview';

describe('ExpressionInput helpers', () => {
  it('inserts token inline at cursor', () => {
    const { value, cursor } = insertAtSelection('C:/files/', '{{node_1.output.name}}', 9, 9);
    expect(value).toBe('C:/files/{{node_1.output.name}}');
    expect(cursor).toBe(9 + '{{node_1.output.name}}'.length);
  });

  it('replaces selected range when dropping', () => {
    const { value } = insertAtSelection('prefix OLD suffix', '{{tok}}', 7, 10);
    expect(value).toBe('prefix {{tok}} suffix');
  });
});

describe('outputTree', () => {
  it('builds nested tree and root output token', () => {
    const tree = buildOutputTree('node_action_1', {
      id: 'action.aggregate',
      name: 'Aggregate',
      version: '1.0.0',
      category: 'action',
      outputs: {
        properties: {
          notify_result: { type: 'object' },
          combined: { type: 'object' },
        },
      },
    });

    expect(tree.token).toBe('{{node_action_1.output}}');
    const rows = flattenOutputTree(tree);
    expect(rows.some((r) => r.token === '{{node_action_1.output.notify_result}}')).toBe(true);
  });
});

describe('expressionPreview', () => {
  it('interpolates inline tokens with sample context', () => {
    const result = previewExpression('C:/files/{{node_trigger_1.output.customer_name}}', {
      node_trigger_1: { output: { customer_name: 'Alice' } },
    });
    expect(result).toBe('C:/files/Alice');
  });
});

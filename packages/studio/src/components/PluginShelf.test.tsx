import { describe, expect, it } from 'vitest';
import { CATEGORY_ORDER } from './PluginShelf';

describe('PluginShelf ordering', () => {
  it('orders triggers before integrations and actions', () => {
    expect(CATEGORY_ORDER.indexOf('trigger')).toBeLessThan(CATEGORY_ORDER.indexOf('integrations'));
    expect(CATEGORY_ORDER.indexOf('integrations')).toBeLessThan(CATEGORY_ORDER.indexOf('action'));
  });
});

import { useState } from 'react';
import type { ShelfPlugin } from '../api';
import { isTriggerPluginType } from '../lib/workflowGraph';
import { NodeIcon } from './NodeIcon';

const CATEGORY_ORDER = ['trigger', 'integrations', 'action', 'ai_agent', 'utility', 'data_store'];

const CATEGORY_LABELS: Record<string, string> = {
  trigger: 'Triggers (Entry points)',
  integrations: 'Integrations',
  action: 'Actions',
  ai_agent: 'AI Agents',
  utility: 'Utilities',
  data_store: 'Data Stores',
};

function isIntegrationPlugin(plugin: ShelfPlugin): boolean {
  return plugin.manifest.category === 'action' && plugin.manifest.auth?.type === 'oauth2';
}

function groupShelfPlugins(plugins: ShelfPlugin[]): Record<string, ShelfPlugin[]> {
  return CATEGORY_ORDER.reduce<Record<string, ShelfPlugin[]>>((acc, cat) => {
    if (cat === 'integrations') {
      const items = plugins.filter(isIntegrationPlugin);
      if (items.length) acc[cat] = items;
      return acc;
    }

    const items = plugins.filter((p) => {
      if (p.manifest.category !== cat) return false;
      if (cat === 'action' && isIntegrationPlugin(p)) return false;
      return true;
    });
    if (items.length) acc[cat] = items;
    return acc;
  }, {});
}

interface PluginShelfProps {
  plugins: ShelfPlugin[];
  hasTrigger: boolean;
  onDragStart: (pluginType: string, event: React.DragEvent) => void;
}

export function PluginShelf({ plugins, hasTrigger, onDragStart }: PluginShelfProps) {
  const grouped = groupShelfPlugins(plugins);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggleSection = (category: string) => {
    setCollapsed((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  return (
    <aside className="shelf">
      <h2>Plugin Shelf</h2>
      {!hasTrigger && (
        <p className="shelf-hint">Add a trigger node to the canvas before other nodes.</p>
      )}
      {CATEGORY_ORDER.filter((cat) => grouped[cat]?.length).map((category) => {
        const items = grouped[category]!;
        const isCollapsed = collapsed[category] ?? false;
        return (
          <section key={category} className="shelf-section">
            <button
              type="button"
              className="shelf-section-toggle"
              onClick={() => toggleSection(category)}
              aria-expanded={!isCollapsed}
            >
              <span className="shelf-section-chevron">{isCollapsed ? '▸' : '▾'}</span>
              <h3>{CATEGORY_LABELS[category] ?? category}</h3>
            </button>
            {!isCollapsed && (
              <ul className="shelf-list">
                {items.map((item) => {
                  const allowed = isTriggerPluginType(item.pluginId) || hasTrigger;
                  return (
                    <li
                      key={item.pluginId}
                      className={`shelf-item ${allowed ? '' : 'shelf-item-disabled'}`}
                      draggable={allowed}
                      onDragStart={(e) => {
                        if (!allowed) {
                          e.preventDefault();
                          return;
                        }
                        onDragStart(item.pluginId, e);
                      }}
                      title={allowed ? item.manifest.description ?? item.pluginId : 'Add a trigger node first'}
                    >
                      <div className="shelf-item-header">
                        <NodeIcon nodeType={item.pluginId} manifest={item.manifest} size={24} />
                        <div className="shelf-item-text">
                          <strong>{item.manifest.name}</strong>
                          {category === 'trigger' && (
                            <span className="shelf-entry-badge">Entry point</span>
                          )}
                        </div>
                      </div>
                      <span className="shelf-item-desc">{item.manifest.description ?? item.pluginId}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </aside>
  );
}

export { CATEGORY_ORDER, CATEGORY_LABELS, groupShelfPlugins, isIntegrationPlugin };

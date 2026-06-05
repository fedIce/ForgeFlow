import { useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import type { CanvasStoreApi } from '../store/canvasStore';
import { isTriggerPluginType } from '../lib/workflowGraph';
import { CanvasContextMenu, ContextMenuItem } from './CanvasContextMenu';
import { executeNodeFromCanvas } from '../lib/executeNodeFromCanvas';
import type { ShelfPlugin } from '../api';
import { CATEGORY_LABELS, CATEGORY_ORDER, groupShelfPlugins } from './PluginShelf';

interface NodeContextMenuProps {
  nodeId: string;
  position: { x: number; y: number };
  store: CanvasStoreApi;
  onClose: () => void;
}

export function NodeContextMenu({ nodeId, position, store, onClose }: NodeContextMenuProps) {
  const canvas = store((s) => s.canvas);
  const node = canvas.nodes.find((n) => n.id === nodeId);
  const isTrigger = node?.type.startsWith('trigger.') ?? false;

  const open = () => {
    store.getState().openNode(nodeId);
    onClose();
  };

  const execute = async () => {
    onClose();
    store.getState().setSelectedNodeIds([nodeId]);
    await executeNodeFromCanvas(store, nodeId);
  };

  const remove = () => {
    store.getState().removeNodeById(nodeId);
    onClose();
  };

  const toggleEntry = () => {
    if (node) {
      store.getState().setEntrypoint(nodeId, !node.isEntrypoint);
    }
    onClose();
  };

  return (
    <CanvasContextMenu position={position} onClose={onClose}>
      <ContextMenuItem label="Open / Configure" onClick={open} />
      <ContextMenuItem label="Execute node" onClick={() => void execute()} />
      <ContextMenuItem label="Delete node" onClick={remove} danger />
      {isTrigger && (
        <ContextMenuItem
          label={node?.isEntrypoint ? 'Clear entry point' : 'Set as entry point'}
          onClick={toggleEntry}
        />
      )}
    </CanvasContextMenu>
  );
}

interface PaneContextMenuProps {
  position: { x: number; y: number };
  store: CanvasStoreApi;
  plugins: ShelfPlugin[];
  onClose: () => void;
  onAutoLayout: () => void;
}

export function PaneContextMenu({
  position,
  store,
  plugins,
  onClose,
  onAutoLayout,
}: PaneContextMenuProps) {
  const { fitView, zoomIn, zoomOut, screenToFlowPosition } = useReactFlow();
  const [addOpen, setAddOpen] = useState(false);
  const canvas = store((s) => s.canvas);
  const hasTrigger = canvas.nodes.some((n) => isTriggerPluginType(n.type));
  const toggleShelf = store((s) => s.toggleShelf);
  const toggleChat = store((s) => s.toggleChat);

  const grouped = groupShelfPlugins(plugins);

  const addNode = (pluginType: string) => {
    const flowPos = screenToFlowPosition({ x: position.x, y: position.y });
    const added = store.getState().addPluginNode(pluginType, flowPos);
    if (added) onClose();
  };

  return (
    <CanvasContextMenu position={position} onClose={onClose}>
      <ContextMenuItem label="Fit view" onClick={() => { fitView({ padding: 0.2 }); onClose(); }} />
      <ContextMenuItem label="Zoom in" onClick={() => { zoomIn(); onClose(); }} />
      <ContextMenuItem label="Zoom out" onClick={() => { zoomOut(); onClose(); }} />
      <ContextMenuItem label="Auto layout" onClick={() => { onAutoLayout(); onClose(); }} />
      <div className="context-menu-submenu">
        <button
          type="button"
          className="context-menu-item"
          onClick={() => setAddOpen((v) => !v)}
        >
          Add node… {addOpen ? '▾' : '▸'}
        </button>
        {addOpen && (
          <div className="context-menu-submenu-panel">
            {CATEGORY_ORDER.filter((cat) => grouped[cat]?.length).map((cat) => {
              const items = grouped[cat]!;
              return (
              <div key={cat} className="context-menu-group">
                <div className="context-menu-group-label">{CATEGORY_LABELS[cat] ?? cat}</div>
                {items.map((item) => {
                  const allowed = isTriggerPluginType(item.pluginId) || hasTrigger;
                  return (
                    <button
                      key={item.pluginId}
                      type="button"
                      className={`context-menu-item nested${allowed ? '' : ' disabled'}`}
                      disabled={!allowed}
                      title={allowed ? undefined : 'Add a trigger node first'}
                      onClick={() => addNode(item.pluginId)}
                    >
                      {item.manifest.name}
                    </button>
                  );
                })}
              </div>
              );
            })}
          </div>
        )}
      </div>
      <ContextMenuItem label="Toggle shelf" onClick={() => { toggleShelf(); onClose(); }} />
      <ContextMenuItem label="Toggle chat" onClick={() => { toggleChat(); onClose(); }} />
    </CanvasContextMenu>
  );
}

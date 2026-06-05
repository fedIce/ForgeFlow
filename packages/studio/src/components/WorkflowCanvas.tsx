import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Connection,
  type Node,
  type Edge,
  type OnConnect,
  type OnSelectionChangeParams,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { nodeTypes } from './FlowNode';
import { edgeTypes } from './DeletableEdge';
import { NodeContextMenu, PaneContextMenu } from './NodeContextMenu';
import { CanvasFloatingControls } from './CanvasFloatingControls';
import type { CanvasStoreApi } from '../store/canvasStore';
import type { ShelfPlugin } from '../api';
import { autoLayoutWorkflow } from '../api';
import { resolveCanvasNodeType } from '../lib/agentNodes';
import { normalizeAttachmentConnection } from '../lib/attachmentConnection';

interface WorkflowCanvasProps {
  store: CanvasStoreApi;
  plugins: ShelfPlugin[];
}

type ContextMenuState =
  | { type: 'node'; x: number; y: number; nodeId: string }
  | { type: 'pane'; x: number; y: number }
  | null;

export function WorkflowCanvas({ store, plugins }: WorkflowCanvasProps) {
  const canvas = store((s) => s.canvas);
  const manifests = store((s) => s.manifests);
  const nodeExecutionCache = store((s) => s.nodeExecutionCache);
  const nodeExecutionStatus = store((s) => s.nodeExecutionStatus);
  const selectedNodeIds = store((s) => s.selectedNodeIds);
  const openedNodeId = store((s) => s.openedNodeId);
  const isTriggerListening = store((s) => s.isTriggerListening);
  const triggerListenSessions = store((s) => s.triggerListenSessions);
  const addEdgeToStore = store((s) => s.addEdge);
  const openNode = store((s) => s.openNode);
  const clearSelection = store((s) => s.clearSelection);
  const setSelectedNodeIds = store((s) => s.setSelectedNodeIds);
  const addPluginNode = store((s) => s.addPluginNode);
  const setCanvas = store((s) => s.setCanvas);
  const removeNodeById = store((s) => s.removeNodeById);
  const removeEdge = store((s) => s.removeEdge);
  const setStatus = store((s) => s.setStatus);

  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const { screenToFlowPosition } = useReactFlow();

  const buildNodeData = useCallback(
    (n: (typeof canvas.nodes)[0]) => {
      const manifest = manifests.get(n.type);
      return {
        label: manifest?.name ?? n.type,
        nodeType: n.type,
        nodeId: n.id,
        isEntrypoint: n.isEntrypoint,
        isTrigger: n.type.startsWith('trigger.'),
        isOpened: openedNodeId === n.id,
        isListening: isTriggerListening(n.id),
        cachedResult: nodeExecutionCache[n.id] ?? null,
        executionStatus: nodeExecutionStatus[n.id] ?? 'idle',
        manifest,
      };
    },
    [manifests, nodeExecutionCache, nodeExecutionStatus, openedNodeId, triggerListenSessions, isTriggerListening]
  );

  const initialNodes: Node[] = useMemo(
    () =>
      canvas.nodes.map((n) => {
        const manifest = manifests.get(n.type);
        return {
          id: n.id,
          type: resolveCanvasNodeType(n.type, manifest),
          position: n.position,
          selected: selectedNodeIds.includes(n.id),
          data: buildNodeData(n),
        };
      }),
    [canvas.nodes, buildNodeData, manifests, selectedNodeIds]
  );

  const initialEdges: Edge[] = useMemo(
    () =>
      canvas.edges.map((e) => {
        const isAttachment = e.edgeKind === 'attachment';
        return {
          id: e.id,
          type: 'deletable',
          source: e.sourceNode,
          target: e.targetNode,
          sourceHandle: e.sourceHandle ?? (isAttachment ? 'attachment' : 'onSuccess'),
          targetHandle: e.targetHandle ?? 'default',
          data: { store, isAttachment },
          style: !isAttachment && e.sourceHandle === 'onError' ? { stroke: '#e55' } : undefined,
        };
      }),
    [canvas.edges, store]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(
      canvas.nodes.map((n) => {
        const manifest = manifests.get(n.type);
        return {
          id: n.id,
          type: resolveCanvasNodeType(n.type, manifest),
          position: n.position,
          selected: selectedNodeIds.includes(n.id),
          data: buildNodeData(n),
        };
      })
    );
    setEdges(
      canvas.edges.map((e) => {
        const isAttachment = e.edgeKind === 'attachment';
        return {
          id: e.id,
          type: 'deletable',
          source: e.sourceNode,
          target: e.targetNode,
          sourceHandle: e.sourceHandle ?? (isAttachment ? 'attachment' : 'onSuccess'),
          targetHandle: e.targetHandle ?? 'default',
          data: { store, isAttachment },
          style: !isAttachment && e.sourceHandle === 'onError' ? { stroke: '#e55' } : undefined,
        };
      })
    );
  }, [canvas, buildNodeData, setNodes, setEdges, store, manifests, selectedNodeIds]);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        selected: selectedNodeIds.includes(node.id),
        data: {
          ...node.data,
          isOpened: openedNodeId === node.id,
        },
      }))
    );
  }, [selectedNodeIds, openedNodeId, setNodes]);

  const onConnect: OnConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;

      const attachment = normalizeAttachmentConnection(connection, canvas, manifests);

      if (attachment) {
        const edgeId = addEdgeToStore(
          attachment.source,
          attachment.target,
          attachment.sourceHandle,
          attachment.targetHandle,
          'attachment',
          attachment.attachmentType
        );
        if (edgeId) {
          setEdges((eds) =>
            addEdge(
              {
                ...connection,
                source: attachment.source,
                target: attachment.target,
                sourceHandle: attachment.sourceHandle,
                targetHandle: attachment.targetHandle,
                id: edgeId,
                type: 'deletable',
                data: { store, isAttachment: true },
              },
              eds
            )
          );
        }
        return;
      }

      const targetHandle = connection.targetHandle ?? 'default';
      const edgeId = addEdgeToStore(
        connection.source,
        connection.target,
        (connection.sourceHandle as 'onSuccess' | 'onError' | 'default') ?? 'onSuccess',
        targetHandle,
        'execution'
      );
      if (edgeId) {
        setEdges((eds) =>
          addEdge(
            {
              ...connection,
              id: edgeId,
              type: 'deletable',
              data: { store, isAttachment: false },
              style: connection.sourceHandle === 'onError' ? { stroke: '#e55' } : undefined,
            },
            eds
          )
        );
      }
    },
    [addEdgeToStore, setEdges, store, canvas, manifests]
  );

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node) => {
      setCanvas({
        ...canvas,
        nodes: canvas.nodes.map((n) =>
          n.id === node.id ? { ...n, position: node.position } : n
        ),
      });
    },
    [canvas, setCanvas]
  );

  const onSelectionChange = useCallback(
    ({ nodes: selectedNodes }: OnSelectionChangeParams) => {
      const ids = selectedNodes.map((n) => n.id);
      setSelectedNodeIds(ids);
    },
    [setSelectedNodeIds]
  );

  const onNodesDelete = useCallback(
    (deleted: Node[]) => {
      for (const node of deleted) {
        removeNodeById(node.id);
      }
    },
    [removeNodeById]
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      for (const edge of deleted) {
        removeEdge(edge.id);
      }
    },
    [removeEdge]
  );

  const onAutoLayout = useCallback(async () => {
    try {
      const laid = await autoLayoutWorkflow(canvas.workflowId, canvas);
      setCanvas(laid);
      setStatus('Auto layout succeeded');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  }, [canvas, setCanvas, setStatus]);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const pluginType = event.dataTransfer.getData('application/flowforge-plugin');
      if (!pluginType) return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      addPluginNode(pluginType, position);
    },
    [addPluginNode, screenToFlowPosition]
  );

  return (
    <div className="canvas-wrap">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeDoubleClick={(_, node) => openNode(node.id)}
        onPaneClick={() => {
          clearSelection();
          setContextMenu(null);
        }}
        onNodeDragStop={onNodeDragStop}
        onSelectionChange={onSelectionChange}
        onNodesDelete={onNodesDelete}
        onEdgesDelete={onEdgesDelete}
        onNodeContextMenu={(event, node) => {
          event.preventDefault();
          setContextMenu({ type: 'node', x: event.clientX, y: event.clientY, nodeId: node.id });
        }}
        onPaneContextMenu={(event) => {
          event.preventDefault();
          setContextMenu({ type: 'pane', x: event.clientX, y: event.clientY });
        }}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        panOnDrag={[1]}
        selectionOnDrag
        selectNodesOnDrag={false}
        zoomOnScroll
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
      >
        <Background gap={16} />
        <MiniMap />
        <CanvasFloatingControls store={store} />
      </ReactFlow>

      {selectedNodeIds.length > 1 && (
        <div className="selection-hint">{selectedNodeIds.length} nodes selected</div>
      )}

      {contextMenu?.type === 'node' && (
        <NodeContextMenu
          nodeId={contextMenu.nodeId}
          position={{ x: contextMenu.x, y: contextMenu.y }}
          store={store}
          onClose={() => setContextMenu(null)}
        />
      )}
      {contextMenu?.type === 'pane' && (
        <PaneContextMenu
          position={{ x: contextMenu.x, y: contextMenu.y }}
          store={store}
          plugins={plugins}
          onClose={() => setContextMenu(null)}
          onAutoLayout={() => void onAutoLayout()}
        />
      )}
    </div>
  );
}

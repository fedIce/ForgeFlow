import { create } from 'zustand';
import type { CanvasDocument, CanvasEdge } from '@flowforge/canvas-core';
import {
  createEmptyCanvas,
  createNodeFromPlugin,
  removeNode,
  updateNode,
  validateConnection,
  validateAttachmentConnection,
  normalizeCanvasAttachmentEdges,
  isExecutionEdge,
} from '@flowforge/canvas-core';
import type { AttachmentType } from '@flowforge/contracts';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import {
  type NodeExecutionCache,
  removeNodeFromExecutionCache,
} from '../lib/nodeExecutionCache';
import { canAddPluginToCanvas } from '../lib/workflowGraph';

export const DEFAULT_WORKFLOW_MOCK_PAYLOAD = {
  customer_name: 'Test User',
  party_size: 2,
  amount: 100,
  event_type: 'test.event',
};

export type NodeExecutionStatus = 'idle' | 'pending' | 'running' | 'success' | 'error';

export interface TriggerListenEvent {
  eventId: string;
  seq: number;
  status: 'completed' | 'failed';
  reply: string | null;
  completedNodes: string[];
  failedNodeId?: string;
}

export interface FlowRunSlot {
  runId: string;
  triggerNodeId?: string;
  nodeIds: string[];
  abortController: AbortController;
}

interface CanvasStore {
  canvas: CanvasDocument;
  /** Canvas highlight selection (click or drag box) */
  selectedNodeIds: string[];
  /** Node inspector panel; set on double-click or explicit open */
  openedNodeId: string | null;
  shelfOpen: boolean;
  chatOpen: boolean;
  workflowMockPayload: Record<string, unknown>;
  manifests: Map<string, PluginManifest>;
  statusMessage: string | null;
  nodeExecutionCache: NodeExecutionCache;
  nodeExecutionStatus: Record<string, NodeExecutionStatus>;
  flowExecuting: boolean;
  flowAbortController: AbortController | null;
  activeFlowRuns: Record<string, FlowRunSlot>;
  /** Studio test-listen sessions keyed by trigger node id */
  triggerListenSessions: Record<string, { published: boolean }>;
  triggerListenAborts: Record<string, AbortController>;
  triggerListenEvents: Record<string, TriggerListenEvent>;
  triggerListenAckedEventIds: Record<string, string[]>;
  triggerListenClaimedCaptures: Record<string, string[]>;
  listenFlowQueue: Promise<void>;
  setCanvas: (canvas: CanvasDocument) => void;
  registerManifest: (manifest: PluginManifest) => void;
  /** Highlight nodes on canvas without opening the inspector */
  setSelectedNodeIds: (nodeIds: string[]) => void;
  clearSelection: () => void;
  /** Open node inspector (also highlights the node) */
  openNode: (nodeId: string | null) => void;
  closeNode: () => void;
  toggleShelf: () => void;
  toggleChat: () => void;
  setWorkflowMockPayload: (payload: Record<string, unknown>) => void;
  setWorkflowName: (name: string) => void;
  addPluginNode: (pluginType: string, position: { x: number; y: number }) => boolean;
  updateSelectedNode: (updates: Partial<CanvasDocument['nodes'][0]>) => void;
  updateNodeById: (nodeId: string, updates: Partial<CanvasDocument['nodes'][0]>) => void;
  removeSelectedNode: () => void;
  removeNodeById: (nodeId: string) => void;
  addEdge: (
    source: string,
    target: string,
    sourceHandle?: CanvasEdge['sourceHandle'],
    targetHandle?: string,
    edgeKind?: CanvasEdge['edgeKind'],
    attachmentType?: AttachmentType
  ) => string | null;
  removeEdge: (edgeId: string) => void;
  setEntrypoint: (nodeId: string, isEntrypoint: boolean) => void;
  setStatus: (msg: string | null) => void;
  cacheNodeExecution: (nodeId: string, result: NodeExecutionOutput) => void;
  setNodeExecutionStatus: (nodeId: string, status: NodeExecutionStatus) => void;
  beginFlowExecution: (nodeIds: string[]) => AbortController;
  beginFlowRun: (options: {
    nodeIds: string[];
    triggerNodeId?: string;
    exclusive?: boolean;
  }) => { runId: string; signal: AbortSignal };
  applyFlowRunStep: (runId: string, nodeId: string, result: NodeExecutionOutput) => void;
  endFlowRun: (runId: string) => void;
  setFlowExecuting: (executing: boolean) => void;
  cancelFlowExecution: () => void;
  endFlowExecution: () => void;
  clearNodeExecutionStatus: (nodeId: string) => void;
  beginTriggerListen: (triggerNodeId: string, published: boolean) => AbortController;
  abortAllTriggerListenPolls: () => void;
  stopTriggerListen: (triggerNodeId?: string) => void;
  setTriggerListenPublished: (published: boolean, triggerNodeId?: string) => void;
  isTriggerListening: (triggerNodeId?: string) => boolean;
  listTriggerListenSessions: () => Array<{ triggerNodeId: string; published: boolean }>;
  publishTriggerListenEvent: (triggerNodeId: string, event: TriggerListenEvent) => void;
  claimTriggerListenCapture: (triggerNodeId: string, eventId: string) => boolean;
  ackTriggerListenEvent: (triggerNodeId: string, eventId: string) => boolean;
  enqueueListenFlowRun: <T>(task: () => Promise<T>) => Promise<T>;
}

function nextFlowRunId(): string {
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function syncFlowExecuting(
  activeFlowRuns: Record<string, FlowRunSlot>,
  flowAbortController: AbortController | null
): boolean {
  return Object.keys(activeFlowRuns).length > 0 || flowAbortController !== null;
}

function abortTriggerListenNode(
  aborters: Record<string, AbortController>,
  nodeId: string
): Record<string, AbortController> {
  aborters[nodeId]?.abort();
  const next = { ...aborters };
  delete next[nodeId];
  return next;
}

function nextCanvasEdgeId(edges: CanvasEdge[]): string {
  let max = 0;
  for (const edge of edges) {
    const match = /^edge_(\d+)$/.exec(edge.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `edge_${max + 1}`;
}

export function createCanvasStore(workflowId: string, name: string) {
  return create<CanvasStore>((set, get) => ({
    canvas: createEmptyCanvas(workflowId, name),
    selectedNodeIds: [],
    openedNodeId: null,
    shelfOpen: true,
    chatOpen: false,
    workflowMockPayload: { ...DEFAULT_WORKFLOW_MOCK_PAYLOAD },
    manifests: new Map(),
    statusMessage: null,
    nodeExecutionCache: {},
    nodeExecutionStatus: {},
    flowExecuting: false,
    flowAbortController: null,
    activeFlowRuns: {},
    triggerListenSessions: {},
    triggerListenAborts: {},
    triggerListenEvents: {},
    triggerListenAckedEventIds: {},
    triggerListenClaimedCaptures: {},
    listenFlowQueue: Promise.resolve(),

    setCanvas: (canvas) => {
      const workflowChanged = get().canvas.workflowId !== canvas.workflowId;
      if (workflowChanged) {
        get().flowAbortController?.abort();
        for (const controller of Object.values(get().triggerListenAborts)) {
          controller.abort();
        }
        for (const slot of Object.values(get().activeFlowRuns)) {
          slot.abortController.abort();
        }
      }
      const normalized = normalizeCanvasAttachmentEdges(canvas, get().manifests);
      set({
        canvas: normalized,
        ...(workflowChanged
          ? {
              nodeExecutionCache: {},
              nodeExecutionStatus: {},
              flowExecuting: false,
              flowAbortController: null,
              activeFlowRuns: {},
              triggerListenSessions: {},
              triggerListenAborts: {},
              triggerListenEvents: {},
              triggerListenAckedEventIds: {},
              triggerListenClaimedCaptures: {},
              listenFlowQueue: Promise.resolve(),
            }
          : {}),
      });
    },

    registerManifest: (manifest) => {
      const manifests = new Map(get().manifests);
      manifests.set(manifest.id, manifest);
      set({
        manifests,
        canvas: normalizeCanvasAttachmentEdges(get().canvas, manifests),
      });
    },

    setSelectedNodeIds: (nodeIds) => set({ selectedNodeIds: nodeIds }),

    clearSelection: () => set({ selectedNodeIds: [], openedNodeId: null }),

    openNode: (nodeId) =>
      set({
        openedNodeId: nodeId,
        selectedNodeIds: nodeId ? [nodeId] : [],
      }),

    closeNode: () => set({ openedNodeId: null }),

    toggleShelf: () => set({ shelfOpen: !get().shelfOpen }),
    toggleChat: () => set({ chatOpen: !get().chatOpen }),

    setWorkflowMockPayload: (payload) => set({ workflowMockPayload: payload }),

    setWorkflowName: (name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      set({ canvas: { ...get().canvas, name: trimmed } });
    },

    addPluginNode: (pluginType, position) => {
      const canvas = get().canvas;
      if (!canAddPluginToCanvas(canvas, pluginType)) {
        set({ statusMessage: 'Add a trigger node before adding other nodes.' });
        return false;
      }

      const manifest = get().manifests.get(pluginType);
      let config: Record<string, unknown> | undefined;
      if (manifest?.configSchema) {
        config = extractDefaults(manifest.configSchema as { properties?: Record<string, { default?: unknown }> });
      }
      if (pluginType === 'trigger.webhook') {
        config = {
          method: 'POST',
          path: '',
          authentication: 'none',
          responseMode: 'immediate',
          headers: {},
          ...config,
        };
      }
      if (pluginType === 'ai_agent.tools') {
        config = {
          promptSource: 'define',
          prompt: '',
          systemMessage: '',
          sessionId: '',
          maxIterations: 10,
          autofillToolConfig: true,
          ...config,
        };
      }
      if (pluginType === 'ai_model.gemini') {
        config = { credentialRef: 'default', model: 'gemini-2.5-flash', temperature: 0.2, ...config };
      }
      if (pluginType === 'ai_memory.window') {
        config = { windowSize: 10, ...config };
      }
      const defaults = config ? { config } : {};
      const { doc } = createNodeFromPlugin(canvas, pluginType, position, defaults);
      set({
        canvas: doc,
        selectedNodeIds: [doc.nodes[doc.nodes.length - 1]!.id],
        openedNodeId: null,
        statusMessage: null,
      });
      return true;
    },

    updateSelectedNode: (updates) => {
      const id = get().openedNodeId;
      if (!id) return;
      set({ canvas: updateNode(get().canvas, id, updates) });
    },

    updateNodeById: (nodeId, updates) => {
      set({ canvas: updateNode(get().canvas, nodeId, updates) });
    },

    removeSelectedNode: () => {
      const id = get().openedNodeId;
      if (!id) return;
      get().removeNodeById(id);
    },

    removeNodeById: (nodeId) => {
      const nextStatus = { ...get().nodeExecutionStatus };
      delete nextStatus[nodeId];
      set({
        canvas: removeNode(get().canvas, nodeId),
        openedNodeId: get().openedNodeId === nodeId ? null : get().openedNodeId,
        selectedNodeIds: get().selectedNodeIds.filter((id) => id !== nodeId),
        nodeExecutionCache: removeNodeFromExecutionCache(get().nodeExecutionCache, nodeId),
        nodeExecutionStatus: nextStatus,
      });
    },

    addEdge: (source, target, sourceHandle = 'onSuccess', targetHandle = 'default', edgeKind = 'execution', attachmentType) => {
      const canvas = get().canvas;
      const manifests = get().manifests;

      if (edgeKind === 'attachment') {
        const reason = validateAttachmentConnection(
          canvas,
          { sourceNode: source, targetNode: target, targetHandle, edgeKind },
          manifests
        );
        if (reason) {
          set({ statusMessage: reason });
          return null;
        }
      } else {
        const validation = validateConnection(canvas, source, target);
        if (!validation.valid) {
          set({ statusMessage: validation.reason ?? 'Invalid connection' });
          return null;
        }
      }

      const edgeId = nextCanvasEdgeId(canvas.edges);
      set({
        canvas: {
          ...canvas,
          edges: [
            ...canvas.edges,
            {
              id: edgeId,
              edgeKind,
              attachmentType,
              sourceNode: source,
              targetNode: target,
              sourceHandle: edgeKind === 'attachment' ? 'attachment' : sourceHandle,
              targetHandle,
            },
          ],
        },
        statusMessage: null,
      });
      return edgeId;
    },

    removeEdge: (edgeId) => {
      set({
        canvas: {
          ...get().canvas,
          edges: get().canvas.edges.filter((e) => e.id !== edgeId),
        },
      });
    },

    setEntrypoint: (nodeId, isEntrypoint) => {
      set({ canvas: updateNode(get().canvas, nodeId, { isEntrypoint }) });
    },

    setStatus: (msg) => set({ statusMessage: msg }),

    cacheNodeExecution: (nodeId, result) =>
      set({
        nodeExecutionCache: { ...get().nodeExecutionCache, [nodeId]: result },
      }),

    setNodeExecutionStatus: (nodeId, status) =>
      set({
        nodeExecutionStatus: { ...get().nodeExecutionStatus, [nodeId]: status },
      }),

    beginFlowExecution: (nodeIds) => {
      get().flowAbortController?.abort();
      const controller = new AbortController();
      const nodeExecutionStatus: Record<string, NodeExecutionStatus> = {};
      for (const id of nodeIds) {
        nodeExecutionStatus[id] = 'pending';
      }
      set({
        flowExecuting: true,
        flowAbortController: controller,
        nodeExecutionStatus,
        nodeExecutionCache: {},
      });
      return controller;
    },

    beginFlowRun: ({ nodeIds, triggerNodeId, exclusive = false }) => {
      const runId = nextFlowRunId();
      const abortController = new AbortController();

      if (exclusive) {
        get().flowAbortController?.abort();
        const nodeExecutionStatus: Record<string, NodeExecutionStatus> = {};
        for (const id of nodeIds) {
          nodeExecutionStatus[id] = 'pending';
        }
        set({
          flowExecuting: true,
          flowAbortController: abortController,
          nodeExecutionStatus,
          nodeExecutionCache: {},
          activeFlowRuns: {},
        });
        return { runId, signal: abortController.signal };
      }

      const activeFlowRuns = {
        ...get().activeFlowRuns,
        [runId]: { runId, triggerNodeId, nodeIds, abortController },
      };
      const nodeExecutionStatus = { ...get().nodeExecutionStatus };
      for (const id of nodeIds) {
        nodeExecutionStatus[id] = 'pending';
      }
      set({
        activeFlowRuns,
        nodeExecutionStatus,
        flowExecuting: syncFlowExecuting(activeFlowRuns, get().flowAbortController),
      });
      return { runId, signal: abortController.signal };
    },

    applyFlowRunStep: (runId, nodeId, result) => {
      const slot = get().activeFlowRuns[runId];
      if (!slot) return;
      set({
        nodeExecutionCache: { ...get().nodeExecutionCache, [nodeId]: result },
        nodeExecutionStatus: {
          ...get().nodeExecutionStatus,
          [nodeId]: result.status === 'success' ? 'success' : 'error',
        },
      });
    },

    endFlowRun: (runId) => {
      const slot = get().activeFlowRuns[runId];
      if (!slot) return;
      slot.abortController.abort();
      const activeFlowRuns = { ...get().activeFlowRuns };
      delete activeFlowRuns[runId];
      set({
        activeFlowRuns,
        flowExecuting: syncFlowExecuting(activeFlowRuns, get().flowAbortController),
      });
    },

    setFlowExecuting: (executing) => set({ flowExecuting: executing }),

    cancelFlowExecution: () => {
      get().flowAbortController?.abort();
      for (const slot of Object.values(get().activeFlowRuns)) {
        slot.abortController.abort();
      }
      set({ activeFlowRuns: {}, flowExecuting: false });
    },

    endFlowExecution: () => {
      set({
        flowExecuting: syncFlowExecuting(get().activeFlowRuns, null),
        flowAbortController: null,
      });
    },

    clearNodeExecutionStatus: (nodeId) => {
      const next = { ...get().nodeExecutionStatus };
      delete next[nodeId];
      set({ nodeExecutionStatus: next });
    },

    beginTriggerListen: (triggerNodeId, published) => {
      const existing = get().triggerListenAborts[triggerNodeId];
      existing?.abort();
      const controller = new AbortController();
      set({
        triggerListenSessions: {
          ...get().triggerListenSessions,
          [triggerNodeId]: { published },
        },
        triggerListenAborts: {
          ...get().triggerListenAborts,
          [triggerNodeId]: controller,
        },
      });
      return controller;
    },

    abortAllTriggerListenPolls: () => {
      for (const controller of Object.values(get().triggerListenAborts)) {
        controller.abort();
      }
      set({ triggerListenAborts: {} });
    },

    stopTriggerListen: (triggerNodeId) => {
      if (!triggerNodeId) {
        for (const controller of Object.values(get().triggerListenAborts)) {
          controller.abort();
        }
        set({ triggerListenSessions: {}, triggerListenAborts: {} });
        return;
      }

      const sessions = { ...get().triggerListenSessions };
      delete sessions[triggerNodeId];
      set({
        triggerListenSessions: sessions,
        triggerListenAborts: abortTriggerListenNode(get().triggerListenAborts, triggerNodeId),
      });
    },

    setTriggerListenPublished: (published, triggerNodeId) => {
      const sessions = { ...get().triggerListenSessions };
      if (triggerNodeId) {
        const session = sessions[triggerNodeId];
        if (!session || session.published === published) return;
        sessions[triggerNodeId] = { ...session, published };
      } else {
        for (const [nodeId, session] of Object.entries(sessions)) {
          if (session.published !== published) {
            sessions[nodeId] = { ...session, published };
          }
        }
      }
      set({ triggerListenSessions: sessions });
    },

    isTriggerListening: (triggerNodeId) => {
      const sessions = get().triggerListenSessions;
      if (!triggerNodeId) return Object.keys(sessions).length > 0;
      return triggerNodeId in sessions;
    },

    listTriggerListenSessions: () =>
      Object.entries(get().triggerListenSessions).map(([triggerNodeId, session]) => ({
        triggerNodeId,
        published: session.published,
      })),

    publishTriggerListenEvent: (triggerNodeId, event) => {
      set({
        triggerListenEvents: {
          ...get().triggerListenEvents,
          [triggerNodeId]: event,
        },
      });
    },

    ackTriggerListenEvent: (triggerNodeId, eventId) => {
      const acked = get().triggerListenAckedEventIds[triggerNodeId] ?? [];
      if (acked.includes(eventId)) return false;
      set({
        triggerListenAckedEventIds: {
          ...get().triggerListenAckedEventIds,
          [triggerNodeId]: [...acked, eventId].slice(-50),
        },
      });
      return true;
    },

    claimTriggerListenCapture: (triggerNodeId, eventId) => {
      const claimed = get().triggerListenClaimedCaptures[triggerNodeId] ?? [];
      if (claimed.includes(eventId)) return false;
      set({
        triggerListenClaimedCaptures: {
          ...get().triggerListenClaimedCaptures,
          [triggerNodeId]: [...claimed, eventId].slice(-50),
        },
      });
      return true;
    },

    enqueueListenFlowRun: (task) => {
      const run = get().listenFlowQueue.then(task, task);
      set({
        listenFlowQueue: run.then(
          () => undefined,
          () => undefined
        ),
      });
      return run;
    },
  }));
}

function extractDefaults(schema: { properties?: Record<string, { default?: unknown }> }): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (prop.default !== undefined) config[key] = prop.default;
  }
  return config;
}

export type CanvasStoreApi = ReturnType<typeof createCanvasStore>;

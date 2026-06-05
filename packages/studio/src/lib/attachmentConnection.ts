import type { CanvasDocument } from '@flowforge/canvas-core';
import {
  inferAttachmentPort,
  isAgentOrchestrator,
} from '@flowforge/canvas-core';
import type { AttachmentType } from '@flowforge/contracts';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import { isAgentPortHandle } from './agentNodes';

export interface NormalizedAttachmentConnection {
  source: string;
  target: string;
  sourceHandle: 'attachment';
  targetHandle: AttachmentType;
  attachmentType: AttachmentType;
}

export function normalizeAttachmentConnection(
  connection: {
    source?: string | null;
    target?: string | null;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  },
  canvas: CanvasDocument,
  manifests: Map<string, PluginManifest>
): NormalizedAttachmentConnection | null {
  if (!connection.source || !connection.target) return null;

  const sourceNode = canvas.nodes.find((n) => n.id === connection.source);
  const targetNode = canvas.nodes.find((n) => n.id === connection.target);
  if (!sourceNode || !targetNode) return null;

  const sourceManifest = manifests.get(sourceNode.type);
  const targetManifest = manifests.get(targetNode.type);

  if (
    connection.sourceHandle === 'attachment' &&
    isAgentPortHandle(connection.targetHandle) &&
    isAgentOrchestrator(targetNode.type, targetManifest)
  ) {
    const port = connection.targetHandle;
    return {
      source: connection.source,
      target: connection.target,
      sourceHandle: 'attachment',
      targetHandle: port,
      attachmentType: port,
    };
  }

  if (
    connection.targetHandle === 'attachment' &&
    isAgentPortHandle(connection.sourceHandle) &&
    isAgentOrchestrator(sourceNode.type, sourceManifest)
  ) {
    const port = connection.sourceHandle;
    return {
      source: connection.target,
      target: connection.source,
      sourceHandle: 'attachment',
      targetHandle: port,
      attachmentType: port,
    };
  }

  const inferredSourcePort = inferAttachmentPort(sourceNode.type, sourceManifest);
  if (
    connection.sourceHandle === 'attachment' &&
    connection.targetHandle === 'default' &&
    inferredSourcePort &&
    isAgentOrchestrator(targetNode.type, targetManifest)
  ) {
    return {
      source: connection.source,
      target: connection.target,
      sourceHandle: 'attachment',
      targetHandle: inferredSourcePort,
      attachmentType: inferredSourcePort,
    };
  }

  return null;
}

export function isNormalizedAttachmentConnection(
  connection: {
    source?: string | null;
    target?: string | null;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  },
  canvas: CanvasDocument,
  manifests: Map<string, PluginManifest>
): boolean {
  return normalizeAttachmentConnection(connection, canvas, manifests) !== null;
}

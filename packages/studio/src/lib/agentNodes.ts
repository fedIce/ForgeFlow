import type { PluginManifest } from '@flowforge/plugin-sdk';
import type { AttachmentType } from '@flowforge/contracts';

export function isAgentNodeType(nodeType: string, manifest?: PluginManifest): boolean {
  if (manifest?.agentCapabilities?.role === 'orchestrator') return true;
  return nodeType.startsWith('ai_agent.');
}

export function isAttachmentCapable(manifest?: PluginManifest, nodeType?: string): boolean {
  if (!manifest && !nodeType) return false;
  const cap = manifest?.agentCapabilities;
  if (cap?.attachmentPort || cap?.toolCapable || cap?.role === 'chatModel' || cap?.role === 'memory') {
    return true;
  }
  if (nodeType?.startsWith('ai_model.') || nodeType?.startsWith('ai_memory.')) return true;
  return false;
}

export function resolveCanvasNodeType(nodeType: string, manifest?: PluginManifest): string {
  if (isAgentNodeType(nodeType, manifest)) return 'agentNode';
  if (isAttachmentCapable(manifest, nodeType)) return 'attachmentNode';
  return 'flowNode';
}

export function attachmentTypeForPort(port: string): AttachmentType | undefined {
  if (port === 'chatModel' || port === 'memory' || port === 'tool') return port;
  return undefined;
}

export function isAgentPortHandle(handle?: string | null): handle is AttachmentType {
  return handle === 'chatModel' || handle === 'memory' || handle === 'tool';
}

import type { CanvasDocument } from '@flowforge/canvas-core';

export function isTriggerPluginType(pluginType: string): boolean {
  return pluginType.startsWith('trigger.');
}

export function canvasHasTrigger(canvas: CanvasDocument): boolean {
  return canvas.nodes.some((node) => isTriggerPluginType(node.type));
}

export function canAddPluginToCanvas(canvas: CanvasDocument, pluginType: string): boolean {
  return isTriggerPluginType(pluginType) || canvasHasTrigger(canvas);
}

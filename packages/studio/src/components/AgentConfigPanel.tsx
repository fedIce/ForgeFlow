import { resolveAgentAttachments } from '@flowforge/canvas-core';
import type { CanvasDocument } from '@flowforge/canvas-core';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import { ExpressionInput } from './ExpressionInput';
import { buildPreviewContext, previewExpression } from '../lib/expressionPreview';
import { enrichSampleFromManifest } from '../lib/outputTree';

interface AgentConfigPanelProps {
  node: { id: string; config?: Record<string, unknown> };
  canvas: CanvasDocument;
  manifests: Map<string, PluginManifest>;
  upstreamNodes: Array<{ id: string; manifest?: PluginManifest; cachedOutput?: Record<string, unknown> }>;
  onChange: (config: Record<string, unknown>) => void;
}

export function AgentConfigPanel({
  node,
  canvas,
  manifests,
  upstreamNodes,
  onChange,
}: AgentConfigPanelProps) {
  const config = node.config ?? {};
  const attachments = resolveAgentAttachments(
    {
      schemaVersion: '1.0.0',
      id: canvas.workflowId,
      name: canvas.name,
      entrypoints: [],
      nodes: canvas.nodes.map((n) => ({ id: n.id, type: n.type, config: n.config })),
      edges: canvas.edges.map((e) => ({
        id: e.id,
        edgeKind: e.edgeKind,
        attachmentType: e.attachmentType,
        sourceNode: e.sourceNode,
        sourceHandle: e.sourceHandle,
        targetNode: e.targetNode,
        targetHandle: e.targetHandle,
      })),
    },
    node.id
  );

  const modelNode = attachments.chatModelNodeId
    ? canvas.nodes.find((n) => n.id === attachments.chatModelNodeId)
    : undefined;
  const memoryNode = attachments.memoryNodeId
    ? canvas.nodes.find((n) => n.id === attachments.memoryNodeId)
    : undefined;
  const toolNodes = attachments.toolNodeIds
    .map((id) => canvas.nodes.find((n) => n.id === id))
    .filter(Boolean);

  const voiceTrigger = canvas.nodes.find(
    (n) => n.type === 'trigger.voice.twilio' && n.config?.conversationMode === 'receptionist'
  );
  const hasVoiceSpeakTool = toolNodes.some((n) => n?.type === 'action.voice.speak');
  const hasCallLogTool = toolNodes.some((n) => n?.type === 'action.call.log');

  const previewContext = buildPreviewContext(
    upstreamNodes.map((upstream) => ({
      nodeId: upstream.id,
      sample: upstream.cachedOutput ?? enrichSampleFromManifest(upstream.manifest),
    }))
  );

  return (
    <div className="agent-config-panel">
      <p className="expression-hint muted">
        Use {'{{node_id.output.field}}'} in prompt, system message, and session ID. Tokens resolve at runtime.
      </p>
      <label className="form-field">
        <span>Prompt source</span>
        <select
          value={String(config.promptSource ?? 'define')}
          onChange={(e) => onChange({ ...config, promptSource: e.target.value })}
        >
          <option value="define">Define below</option>
          <option value="fromInput">From input data</option>
        </select>
      </label>

      <label className="form-field">
        <span>
          Prompt
          {config.promptSource === 'fromInput' ? ' (optional fallback)' : ''}
        </span>
        <ExpressionInput
          rows={4}
          value={String(config.prompt ?? '')}
          onChange={(prompt) => onChange({ ...config, prompt })}
          placeholder={
            config.promptSource === 'fromInput'
              ? 'Optional fallback when body_text is empty (Studio tests)'
              : 'Reply to: {{node_trigger_1.output.body_text}}'
          }
          preview={previewExpression(String(config.prompt ?? ''), previewContext)}
        />
      </label>

      {config.promptSource === 'fromInput' && (
        <p className="panel-hint muted">
          Primary input is caller speech via <code>body_text</code>. The prompt above is used only when
          speech is missing. Session ID: <code>{'{{node_trigger_1.output.provider_event_id}}'}</code>
        </p>
      )}

      {voiceTrigger && (
        <p className="panel-hint muted">
          Voice receptionist: attach <strong>Call Log</strong> for freeform caller notes (agent uses{' '}
          <code>append</code> with short note text), and <strong>Voice Speak</strong> for every spoken
          Voice Speak for every spoken reply. Set <code>endCall: true</code> after booking is
          confirmed or when the caller is clearly done. Do not ask &quot;anything else&quot; until
          validate booking returns <code>valid:true</code>.
          {!hasCallLogTool && ' Call Log Note is not attached yet.'}
          {!hasVoiceSpeakTool && ' Voice Speak is not attached yet.'}
        </p>
      )}

      <label className="form-field">
        <span>System message</span>
        <ExpressionInput
          rows={4}
          value={String(config.systemMessage ?? '')}
          onChange={(systemMessage) => onChange({ ...config, systemMessage })}
          placeholder="You are a helpful assistant…"
          preview={previewExpression(String(config.systemMessage ?? ''), previewContext)}
        />
      </label>

      <label className="form-field">
        <span>Session ID</span>
        <ExpressionInput
          value={String(config.sessionId ?? '')}
          onChange={(sessionId) => onChange({ ...config, sessionId })}
          placeholder="{{node_trigger_1.output.provider_event_id}}"
          preview={previewExpression(String(config.sessionId ?? ''), previewContext)}
        />
      </label>
      {!String(config.sessionId ?? '').trim() && hasCallLogTool && (
        <p className="panel-hint call-log-warning-inline">
          Session ID is empty. Call notes need a stable Call SID — set{' '}
          <code>{'{{node_trigger_1.output.provider_event_id}}'}</code> (or your trigger node id).
        </p>
      )}

      <label className="form-field">
        <span>Max iterations</span>
        <input
          type="number"
          min={1}
          max={25}
          value={Number(config.maxIterations ?? 10)}
          onChange={(e) => onChange({ ...config, maxIterations: Number(e.target.value) })}
        />
      </label>

      <label className="form-field checkbox-field">
        <input
          type="checkbox"
          checked={config.autofillToolConfig !== false}
          onChange={(e) => onChange({ ...config, autofillToolConfig: e.target.checked })}
        />
        <span>Autofill tool configuration fields</span>
      </label>

      <div className="agent-attachment-footer">
        <h4>Attachments</h4>
        <div className={`agent-attachment-slot ${attachments.chatModelNodeId ? 'connected' : 'missing'}`}>
          <strong>Chat Model</strong>
          <span>
            {modelNode
              ? manifests.get(modelNode.type)?.name ?? modelNode.type
              : 'Required — connect a chat model'}
          </span>
        </div>
        <div className={`agent-attachment-slot ${attachments.memoryNodeId ? 'connected' : 'optional'}`}>
          <strong>Memory</strong>
          <span>
            {memoryNode
              ? manifests.get(memoryNode.type)?.name ?? memoryNode.type
              : 'Optional'}
          </span>
        </div>
        <div className="agent-attachment-slot connected">
          <strong>Tools</strong>
          <span>
            {toolNodes.length === 0
              ? 'None attached'
              : toolNodes.map((n) => manifests.get(n!.type)?.name ?? n!.type).join(', ')}
          </span>
        </div>
      </div>
    </div>
  );
}

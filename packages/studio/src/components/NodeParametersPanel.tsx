import { useState } from 'react';
import type { PluginManifest } from '@flowforge/plugin-sdk';
import type { ConnectedNode } from '../lib/nodeGraph';
import { SchemaForm, BindingForm } from './SchemaForm';
import { WebhookConfigPanel, type WebhookNodeConfig } from './WebhookConfigPanel';
import {
  ProviderTriggerConfigPanel,
  type ProviderTriggerConfig,
} from './ProviderTriggerConfigPanel';
import { ChatTriggerConfigPanel, type ChatTriggerConfig } from './ChatTriggerConfigPanel';
import { GoogleActionConfigPanel, type GoogleActionConfig } from './GoogleActionConfigPanel';
import { GoogleTriggerConfigPanel, type GoogleTriggerConfig } from './GoogleTriggerConfigPanel';
import { GeminiModelConfigPanel, type GeminiModelConfig } from './GeminiModelConfigPanel';
import { AgentConfigPanel } from './AgentConfigPanel';
import { CallLogConfigPanel } from './CallLogConfigPanel';
import { ToolAutofillPanel } from './ToolAutofillPanel';
import type { CanvasDocument } from '@flowforge/canvas-core';
import type { NodeExecutionOutput } from '@flowforge/contracts';

interface NodeParametersPanelProps {
  node: { id: string; type: string; config?: Record<string, unknown>; inputBindings?: Record<string, unknown>; retryPolicy?: { maxAttempts?: number } };
  canvas: CanvasDocument;
  manifest?: PluginManifest;
  workflowId: string;
  upstream: ConnectedNode[];
  manifests: Map<string, PluginManifest>;
  upstreamOutputCache?: Record<string, Record<string, unknown>>;
  nodeExecutionCache?: Record<string, NodeExecutionOutput>;
  mockPayload?: Record<string, unknown>;
  listening?: boolean;
  flowExecuting?: boolean;
  onUpdate: (updates: Partial<{ config: Record<string, unknown>; inputBindings: Record<string, unknown>; retryPolicy: { maxAttempts?: number } }>) => void;
  onMockPayloadChange?: (payload: Record<string, unknown>) => void;
  onChatSend?: (payload: Record<string, unknown>) => Promise<void>;
}

export function NodeParametersPanel({
  node,
  canvas,
  manifest,
  workflowId,
  upstream,
  manifests,
  upstreamOutputCache,
  nodeExecutionCache,
  mockPayload,
  listening = false,
  flowExecuting = false,
  onUpdate,
  onMockPayloadChange,
  onChatSend,
}: NodeParametersPanelProps) {
  const [tab, setTab] = useState<'parameters' | 'settings'>('parameters');
  const isWebhook = node.type === 'trigger.webhook';
  const isChatTrigger = node.type === 'trigger.chat';
  const isProviderTrigger =
    node.type === 'trigger.sms.twilio' ||
    node.type === 'trigger.voice.twilio' ||
    node.type === 'trigger.whatsapp' ||
    node.type === 'trigger.email.inbound';
  const isGoogleAction =
    node.type === 'action.gmail.send' || node.type === 'action.google.sheets';
  const isGoogleTrigger =
    node.type === 'trigger.gmail.inbound' || node.type === 'trigger.google.sheets';
  const isGeminiModel = node.type === 'ai_model.gemini';
  const isAgent = node.type === 'ai_agent.tools';
  const isCallLog = node.type === 'action.call.log';

  return (
    <div className="node-panel node-panel-config">
      <div className="node-panel-header node-panel-header-tabs">
        <div className="panel-main-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            className={tab === 'parameters' ? 'active' : ''}
            onClick={() => setTab('parameters')}
          >
            Parameters
          </button>
          <button
            type="button"
            role="tab"
            className={tab === 'settings' ? 'active' : ''}
            onClick={() => setTab('settings')}
          >
            Settings
          </button>
        </div>
      </div>

      <div className="node-panel-body">
        {tab === 'parameters' && (
          <>
            {isWebhook ? (
              <WebhookConfigPanel
                workflowId={workflowId}
                nodeId={node.id}
                config={(node.config ?? {}) as WebhookNodeConfig}
                onChange={(config) => onUpdate({ config: config as Record<string, unknown> })}
              />
            ) : isChatTrigger ? (
              <ChatTriggerConfigPanel
                workflowId={workflowId}
                nodeId={node.id}
                config={(node.config ?? {}) as ChatTriggerConfig}
                onChange={(config) => onUpdate({ config: config as Record<string, unknown> })}
                listening={listening}
                onInboundPreview={
                  onMockPayloadChange
                    ? (payload) =>
                        onMockPayloadChange({
                          ...(mockPayload ?? {}),
                          ...payload,
                        })
                    : undefined
                }
                onSendMessage={onChatSend}
              />
            ) : isProviderTrigger ? (
              <ProviderTriggerConfigPanel
                workflowId={workflowId}
                nodeId={node.id}
                nodeType={node.type}
                config={(node.config ?? {}) as ProviderTriggerConfig}
                canvas={canvas}
                onChange={(config) => onUpdate({ config: config as Record<string, unknown> })}
                onInboundPreview={
                  onMockPayloadChange
                    ? (payload) =>
                        onMockPayloadChange({
                          ...(mockPayload ?? {}),
                          ...payload,
                        })
                    : undefined
                }
              />
            ) : isAgent ? (
              <AgentConfigPanel
                node={node}
                canvas={canvas}
                manifests={manifests}
                upstreamNodes={upstream.map((u) => ({
                  id: u.node.id,
                  manifest: manifests.get(u.node.type),
                  cachedOutput: upstreamOutputCache?.[u.node.id],
                }))}
                onChange={(config) => onUpdate({ config })}
              />
            ) : isCallLog ? (
              <CallLogConfigPanel
                workflowId={workflowId}
                callLogNodeId={node.id}
                canvas={canvas}
                upstreamOutputCache={upstreamOutputCache ?? {}}
                nodeExecutionCache={nodeExecutionCache ?? {}}
                mockPayload={mockPayload}
                listening={listening}
                flowExecuting={flowExecuting}
              />
            ) : isGoogleTrigger ? (
              <GoogleTriggerConfigPanel
                nodeType={node.type as 'trigger.gmail.inbound' | 'trigger.google.sheets'}
                config={(node.config ?? {}) as GoogleTriggerConfig}
                onChange={(config) => onUpdate({ config: config as Record<string, unknown> })}
              />
            ) : isGeminiModel ? (
              <GeminiModelConfigPanel
                config={(node.config ?? {}) as GeminiModelConfig}
                onChange={(config) => onUpdate({ config: config as Record<string, unknown> })}
              />
            ) : isGoogleAction ? (
              <>
                <GoogleActionConfigPanel
                  nodeType={node.type as 'action.gmail.send' | 'action.google.sheets'}
                  config={(node.config ?? {}) as GoogleActionConfig}
                  onChange={(config) => onUpdate({ config: config as Record<string, unknown> })}
                />
                <section className="node-config-section">
                  <h4>Input Bindings</h4>
                  <BindingForm
                    manifest={manifest}
                    bindings={node.inputBindings ?? {}}
                    upstreamNodes={upstream.map((u) => ({
                      id: u.node.id,
                      manifest: manifests.get(u.node.type),
                      cachedOutput: upstreamOutputCache?.[u.node.id],
                    }))}
                    onChange={(inputBindings) => onUpdate({ inputBindings })}
                  />
                </section>
                <ToolAutofillPanel
                  node={node}
                  canvas={canvas}
                  manifest={manifest}
                  onChange={(config) => onUpdate({ config })}
                />
              </>
            ) : (
              <>
                <section className="node-config-section">
                  <h4>Configuration</h4>
                  <SchemaForm
                    schema={manifest?.configSchema}
                    values={node.config ?? {}}
                    onChange={(config) => onUpdate({ config })}
                  />
                </section>
                <section className="node-config-section">
                  <h4>Input Bindings</h4>
                  <BindingForm
                    manifest={manifest}
                    bindings={node.inputBindings ?? {}}
                    upstreamNodes={upstream.map((u) => ({
                      id: u.node.id,
                      manifest: manifests.get(u.node.type),
                      cachedOutput: upstreamOutputCache?.[u.node.id],
                    }))}
                    onChange={(inputBindings) => onUpdate({ inputBindings })}
                  />
                </section>
                <ToolAutofillPanel
                  node={node}
                  canvas={canvas}
                  manifest={manifest}
                  onChange={(config) => onUpdate({ config })}
                />
              </>
            )}
          </>
        )}

        {tab === 'settings' && (
          <section className="node-config-section">
            <h4>Retry Policy</h4>
            <label className="form-field">
              <span>Max Attempts</span>
              <input
                type="number"
                min={1}
                max={10}
                value={node.retryPolicy?.maxAttempts ?? 1}
                onChange={(e) =>
                  onUpdate({
                    retryPolicy: {
                      ...node.retryPolicy,
                      maxAttempts: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
          </section>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { CanvasDocument } from '@flowforge/canvas-core';
import {
  buildProviderWebhookUrl,
  fetchWorkflowWebhookUrls,
  getPublicApiOrigin,
  simulateProviderTrigger,
} from '../api';
import { CredentialPicker } from './credentials/CredentialPicker';
import { NODE_CREDENTIAL_PLUGIN } from '../lib/credentialTypes';
import { WhatsAppWebLoginPanel } from './WhatsAppWebLoginPanel';

export interface ProviderTriggerConfig {
  connectionMode?: 'meta' | 'web';
  phoneNumber?: string;
  phoneNumberId?: string;
  inboundAddress?: string;
  credentialRef?: string;
  greetingText?: string;
  systemGreeting?: string;
  conversationMode?: 'single_turn' | 'receptionist';
  maxTurns?: number;
  gatherTimeoutSec?: number;
  voiceRespondNodeId?: string;
  verifyToken?: string;
}

interface ProviderTriggerConfigPanelProps {
  workflowId: string;
  nodeId: string;
  nodeType: string;
  config: ProviderTriggerConfig;
  canvas: CanvasDocument;
  onChange: (config: ProviderTriggerConfig) => void;
  apiOrigin?: string;
  onInboundPreview?: (payload: Record<string, unknown>) => void;
}

const PLUGIN_BY_TYPE = NODE_CREDENTIAL_PLUGIN;

export function ProviderTriggerConfigPanel({
  workflowId,
  nodeId,
  nodeType,
  config,
  canvas,
  onChange,
  apiOrigin = getPublicApiOrigin(),
  onInboundPreview,
}: ProviderTriggerConfigPanelProps) {
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);
  const [resolvedApiOrigin, setResolvedApiOrigin] = useState(apiOrigin);
  const [simulateBody, setSimulateBody] = useState(
    nodeType === 'trigger.voice.twilio' ? 'Table for two at seven' : 'Hello from simulate inbound'
  );
  const [simulateCallSid, setSimulateCallSid] = useState<string | null>(null);
  const [simulateResult, setSimulateResult] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);

  const pluginId = PLUGIN_BY_TYPE[nodeType];
  const isReceptionist =
    nodeType === 'trigger.voice.twilio' && config.conversationMode === 'receptionist';
  const isWhatsAppWeb =
    nodeType === 'trigger.whatsapp' && (config.connectionMode ?? 'meta') === 'web';

  const patch = (updates: Partial<ProviderTriggerConfig>) => onChange({ ...config, ...updates });

  useEffect(() => {
    void fetchWorkflowWebhookUrls(workflowId)
      .then((data) => {
        if (data.publicApiOrigin) {
          setResolvedApiOrigin(data.publicApiOrigin.replace(/\/$/, ''));
        }
        const match = data.webhookUrls.find((entry) => entry.nodeId === nodeId);
        setWebhookUrl(match?.webhookUrl ?? null);
      })
      .catch(() => setWebhookUrl(null));
  }, [workflowId, nodeId, config]);

  const publicOrigin = resolvedApiOrigin.replace(/\/$/, '');

  async function simulateInbound() {
    setSimulating(true);
    setSimulateResult(null);

    try {
      const result = await simulateProviderTrigger(workflowId, nodeId, simulateBody, {
        callSid: isReceptionist ? simulateCallSid ?? undefined : undefined,
      });
      if (result.callSid) {
        setSimulateCallSid(result.callSid);
        onInboundPreview?.({
          provider_event_id: result.callSid,
          CallSid: result.callSid,
          body_text: simulateBody,
          body: { CallSid: result.callSid, SpeechResult: simulateBody },
        });
      }
      const preview =
        result.rawBody && result.rawBody.includes('<?xml')
          ? result.rawBody.includes('<Hangup')
            ? 'TwiML hangup returned'
            : 'TwiML Say + Gather returned — check Input panel if listening'
          : result.rawBody
            ? result.rawBody.slice(0, 200)
            : JSON.stringify(result.body ?? { ok: true }).slice(0, 200);
      setSimulateResult(`Sent (${result.status}): ${preview}`);
    } catch (err) {
      setSimulateResult(err instanceof Error ? err.message : String(err));
    } finally {
      setSimulating(false);
    }
  }

  const defaultWebhook =
    nodeType === 'trigger.voice.twilio'
      ? buildProviderWebhookUrl(publicOrigin, 'twilio', 'voice')
      : nodeType === 'trigger.sms.twilio'
        ? buildProviderWebhookUrl(publicOrigin, 'twilio')
        : nodeType === 'trigger.whatsapp'
          ? buildProviderWebhookUrl(publicOrigin, 'whatsapp')
          : buildProviderWebhookUrl(publicOrigin, 'sendgrid');

  return (
    <div className="provider-config">
      {nodeType === 'trigger.whatsapp' ? (
        <section className="node-config-section">
          <h4>Connection mode</h4>
          <label className="form-field">
            <span>Mode</span>
            <select
              value={config.connectionMode ?? 'meta'}
              onChange={(e) =>
                patch({ connectionMode: e.target.value as 'meta' | 'web' })
              }
            >
              <option value="meta">Meta Cloud API (webhook)</option>
              <option value="web">WhatsApp Web (QR login)</option>
            </select>
          </label>
        </section>
      ) : null}

      {!isWhatsAppWeb ? (
        <section className="node-config-section">
          <h4>Provider webhook URL</h4>
          <div className="webhook-url-display">
            <code>{webhookUrl ?? defaultWebhook}</code>
          </div>
          <p className="panel-hint muted">Paste this URL into your provider console after publish.</p>
        </section>
      ) : null}

      {nodeType === 'trigger.sms.twilio' || nodeType === 'trigger.voice.twilio' ? (
        <section className="node-config-section">
          <h4>Twilio phone number</h4>
          <label className="form-field">
            <span>Phone Number</span>
            <input
              value={config.phoneNumber ?? ''}
              onChange={(e) => patch({ phoneNumber: e.target.value })}
              placeholder="+15551234567"
            />
          </label>
        </section>
      ) : null}

      {nodeType === 'trigger.whatsapp' && !isWhatsAppWeb ? (
        <section className="node-config-section">
          <h4>WhatsApp (Meta Cloud API)</h4>
          <label className="form-field">
            <span>Phone Number ID</span>
            <input
              value={config.phoneNumberId ?? ''}
              onChange={(e) => patch({ phoneNumberId: e.target.value })}
            />
          </label>
          <label className="form-field">
            <span>Verify Token</span>
            <input
              value={config.verifyToken ?? 'default'}
              onChange={(e) => patch({ verifyToken: e.target.value })}
            />
          </label>
        </section>
      ) : null}

      {isWhatsAppWeb ? (
        <WhatsAppWebLoginPanel workflowId={workflowId} nodeId={nodeId} canvas={canvas} />
      ) : null}

      {nodeType === 'trigger.email.inbound' ? (
        <section className="node-config-section">
          <h4>Inbound email</h4>
          <label className="form-field">
            <span>Inbound Address</span>
            <input
              value={config.inboundAddress ?? ''}
              onChange={(e) => patch({ inboundAddress: e.target.value })}
              placeholder="bookings@example.com"
            />
          </label>
        </section>
      ) : null}

      {nodeType === 'trigger.voice.twilio' ? (
        <>
          <section className="node-config-section">
            <h4>Voice conversation</h4>
            <label className="form-field">
              <span>Conversation mode</span>
              <select
                value={config.conversationMode ?? 'single_turn'}
                onChange={(e) =>
                  patch({
                    conversationMode: e.target.value as 'single_turn' | 'receptionist',
                  })
                }
              >
                <option value="single_turn">Single turn</option>
                <option value="receptionist">Receptionist (multi-turn)</option>
              </select>
            </label>
            {isReceptionist ? (
              <>
                <label className="form-field">
                  <span>Max turns</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={config.maxTurns ?? 12}
                    onChange={(e) => patch({ maxTurns: Number(e.target.value) || 12 })}
                  />
                </label>
                <label className="form-field">
                  <span>Gather timeout (seconds)</span>
                  <input
                    type="number"
                    min={3}
                    max={15}
                    value={config.gatherTimeoutSec ?? 5}
                    onChange={(e) => patch({ gatherTimeoutSec: Number(e.target.value) || 5 })}
                  />
                </label>
                <label className="form-field">
                  <span>Voice respond node ID (optional)</span>
                  <input
                    value={config.voiceRespondNodeId ?? ''}
                    onChange={(e) => patch({ voiceRespondNodeId: e.target.value })}
                    placeholder="node_voice_respond_1"
                  />
                </label>
                <p className="panel-hint muted">
                  Production calls hit your published webhook on the API server and work without Studio
                  open. Receptionist mode loops Say + Gather until an agent tool such as{' '}
                  <code>action.voice.speak</code> (recommended) or execution-chain{' '}
                  <code>action.voice.respond</code> sets <code>endCall: true</code>. Attach Voice Speak
                  to your Tools Agent and publish. Template: <code>restaurant-voice-receptionist.json</code>.
                </p>
              </>
            ) : null}
          </section>

          <section className="node-config-section">
            <h4>Voice greeting</h4>
            <label className="form-field">
              <span>{isReceptionist ? 'System greeting' : 'Greeting text'}</span>
              <textarea
                value={
                  isReceptionist
                    ? (config.systemGreeting ?? config.greetingText ?? '')
                    : (config.greetingText ?? '')
                }
                onChange={(e) =>
                  isReceptionist
                    ? patch({ systemGreeting: e.target.value })
                    : patch({ greetingText: e.target.value })
                }
                rows={3}
              />
            </label>
          </section>
        </>
      ) : null}

      {!isWhatsAppWeb ? (
        <section className="node-config-section">
          <h4>Credentials</h4>
          {pluginId ? (
            <CredentialPicker
              pluginId={pluginId}
              value={config.credentialRef}
              onChange={(credentialRef) => patch({ credentialRef })}
              returnTo={returnTo}
            />
          ) : null}
        </section>
      ) : null}

      {nodeType === 'trigger.sms.twilio' || nodeType === 'trigger.voice.twilio' ? (
        <section className="node-config-section">
          <h4>{nodeType === 'trigger.voice.twilio' ? 'Simulate inbound voice' : 'Simulate inbound SMS'}</h4>
          <label className="form-field">
            <span>{nodeType === 'trigger.voice.twilio' ? 'Speech result' : 'Message body'}</span>
            <input value={simulateBody} onChange={(e) => setSimulateBody(e.target.value)} />
          </label>
          {isReceptionist ? (
            <>
              <label className="form-field">
                <span>Call SID (reuse for multi-turn)</span>
                <input
                  value={simulateCallSid ?? ''}
                  onChange={(e) => setSimulateCallSid(e.target.value.trim() || null)}
                  placeholder="Auto-assigned on first simulate"
                />
              </label>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setSimulateCallSid(null)}
              >
                New call session
              </button>
            </>
          ) : null}
          <button type="button" disabled={simulating} onClick={() => void simulateInbound()}>
            {simulating ? 'Sending…' : 'Simulate inbound'}
          </button>
          <p className="panel-hint muted">
            Runs through the authenticated Studio API (no Twilio signature required). Publish the
            workflow with the phone number configured first. Use &quot;Listen for events&quot; in the
            Input panel to run the full flow.
            {isReceptionist
              ? ' For receptionist mode, reuse the same Call SID across simulate requests to test multiple turns.'
              : null}
          </p>
          {simulateResult && <p className="panel-hint muted">{simulateResult}</p>}
        </section>
      ) : null}
    </div>
  );
}

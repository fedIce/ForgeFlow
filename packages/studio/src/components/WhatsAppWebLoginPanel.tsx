import { useCallback, useEffect, useState } from 'react';
import type { CanvasDocument } from '@flowforge/canvas-core';
import QRCode from 'qrcode';
import {
  connectWhatsAppWeb,
  disconnectWhatsAppWeb,
  fetchWhatsAppWebStatus,
  saveDraft,
  type WhatsAppWebSessionStatus,
} from '../api';

interface WhatsAppWebLoginPanelProps {
  workflowId: string;
  nodeId: string;
  canvas: CanvasDocument;
}

const POLL_STATUSES = new Set(['qr', 'connecting', 'connected', 'disconnected', 'error']);

export function WhatsAppWebLoginPanel({ workflowId, nodeId, canvas }: WhatsAppWebLoginPanelProps) {
  const [status, setStatus] = useState<WhatsAppWebSessionStatus | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyStatus = useCallback(async (next: WhatsAppWebSessionStatus) => {
    setStatus(next);
    if (next.qr) {
      const dataUrl = await QRCode.toDataURL(next.qr, { margin: 1, width: 240 });
      setQrDataUrl(dataUrl);
    } else {
      setQrDataUrl(null);
    }
    if (next.error) {
      setError(next.error);
    } else if (next.status !== 'error') {
      setError(null);
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await fetchWhatsAppWebStatus(workflowId, nodeId);
      await applyStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [workflowId, nodeId, applyStatus]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (!status || !POLL_STATUSES.has(status.status)) return undefined;
    const timer = setInterval(() => {
      void refreshStatus();
    }, 2_000);
    return () => clearInterval(timer);
  }, [status?.status, refreshStatus]);

  async function handleConnect(resetAuth = false) {
    setBusy(true);
    setError(null);
    try {
      await saveDraft(workflowId, canvas);
      const next = await connectWhatsAppWeb(workflowId, nodeId, { resetAuth });
      await applyStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    setError(null);
    try {
      await disconnectWhatsAppWeb(workflowId, nodeId);
      setStatus({ sessionKey: '', status: 'idle' });
      setQrDataUrl(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const connectionStatus = status?.status ?? 'idle';
  const showQr = Boolean(qrDataUrl && (connectionStatus === 'qr' || connectionStatus === 'connecting'));

  return (
    <section className="node-config-section whatsapp-web-login">
      <h4>WhatsApp Web login</h4>
      <p className="panel-hint muted">
        Scan the QR code with WhatsApp on your phone (Linked devices). This uses an unofficial WhatsApp
        Web session — use Meta Cloud API mode for production compliance.
      </p>

      <p className="panel-hint">
        Status: <strong>{connectionStatus}</strong>
        {status?.phone ? ` — ${status.phone}` : null}
      </p>

      {showQr ? (
        <div className="whatsapp-web-qr">
          <img src={qrDataUrl!} alt="WhatsApp Web QR code" width={240} height={240} />
          <p className="panel-hint muted">Open WhatsApp → Settings → Linked devices → Link a device</p>
        </div>
      ) : null}

      {error ? <p className="panel-hint error-text">{error}</p> : null}

      <div className="whatsapp-web-actions">
        {connectionStatus === 'connected' ? (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void handleDisconnect()}>
            {busy ? 'Disconnecting…' : 'Disconnect'}
          </button>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => void handleConnect(false)}>
              {busy ? 'Connecting…' : connectionStatus === 'idle' ? 'Connect & show QR' : 'Reconnect'}
            </button>
            {connectionStatus !== 'idle' ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void handleConnect(true)}
              >
                Reset & new QR
              </button>
            ) : null}
          </>
        )}
      </div>

      <p className="panel-hint muted">
        If status stays on reconnecting, click <strong>Reset & new QR</strong>. Connect before using
        &quot;Listen for events&quot; in the Input panel.
      </p>
    </section>
  );
}

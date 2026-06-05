import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import makeWASocket, {
  DisconnectReason,
  extractMessageContent,
  fetchLatestBaileysVersion,
  getContentType,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
  type WAMessage,
} from '@whiskeysockets/baileys';
import { buildWhatsAppWebSessionKey, parseWhatsAppWebSessionKey, sanitizeAuthDirSegment } from './session-key.js';
import { jidToPhone, normalizeWhatsAppWebInbound } from './normalize-message.js';
import type {
  WhatsAppWebConnectionStatus,
  WhatsAppWebInboundHandler,
  WhatsAppWebSessionStatus,
  WhatsAppWebSessionTarget,
} from './types.js';

interface SessionRecord {
  sessionKey: string;
  authDir: string;
  target: WhatsAppWebSessionTarget;
  status: WhatsAppWebConnectionStatus;
  qr?: string;
  phone?: string;
  error?: string;
  socket?: WASocket;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  connecting?: boolean;
  reconnectAttempts?: number;
}

export interface WhatsAppWebConnectOptions {
  resetAuth?: boolean;
  waitForUpdateMs?: number;
}

function disconnectStatusCode(error: unknown): number | undefined {
  if (error instanceof Boom) {
    return error.output?.statusCode;
  }
  if (error && typeof error === 'object' && 'output' in error) {
    const output = (error as { output?: { statusCode?: number } }).output;
    return output?.statusCode;
  }
  return undefined;
}

function shouldReconnect(statusCode?: number): boolean {
  if (statusCode === undefined) return true;
  if (statusCode === DisconnectReason.loggedOut) return false;
  if (statusCode === DisconnectReason.connectionReplaced) return false;
  if (statusCode === DisconnectReason.forbidden) return false;
  return true;
}

function reconnectDelayMs(statusCode?: number): number {
  if (statusCode === DisconnectReason.restartRequired) return 250;
  return 3_000;
}

function disconnectMessage(statusCode?: number): string {
  switch (statusCode) {
    case DisconnectReason.restartRequired:
      return 'Pairing step complete — reconnecting…';
    case DisconnectReason.connectionReplaced:
      return 'This WhatsApp account is linked on another device or session. Disconnect other linked devices and try again.';
    case DisconnectReason.forbidden:
      return 'WhatsApp rejected the connection. Wait a few minutes and try again.';
    case DisconnectReason.badSession:
      return 'Session expired — generating a new QR code…';
    case DisconnectReason.loggedOut:
      return 'Logged out — scan QR again to reconnect';
    case DisconnectReason.timedOut:
      return 'QR timed out — generating a new QR code…';
    default:
      return 'Connection closed — reconnecting…';
  }
}

function extractText(message: WAMessage): string {
  const content = message.message ? extractMessageContent(message.message) : undefined;
  if (!content) return '';

  const type = getContentType(content);
  if (type === 'conversation') {
    return String(content.conversation ?? '');
  }
  if (type === 'extendedTextMessage') {
    return String(content.extendedTextMessage?.text ?? '');
  }
  if (type === 'imageMessage') {
    return String(content.imageMessage?.caption ?? '');
  }
  if (type === 'videoMessage') {
    return String(content.videoMessage?.caption ?? '');
  }
  if (type === 'buttonsResponseMessage') {
    return String(content.buttonsResponseMessage?.selectedDisplayText ?? '');
  }
  if (type === 'listResponseMessage') {
    return String(content.listResponseMessage?.title ?? '');
  }
  return '';
}

function shouldIgnoreInbound(message: WAMessage): boolean {
  if (message.key.fromMe) return true;
  if (message.key.remoteJid?.endsWith('@broadcast')) return true;
  const text = extractText(message).trim();
  return !text;
}

export class WhatsAppWebSessionManager {
  private readonly sessions = new Map<string, SessionRecord>();
  private inboundHandler: WhatsAppWebInboundHandler | null = null;

  constructor(private readonly dataRoot: string) {}

  setInboundHandler(handler: WhatsAppWebInboundHandler): void {
    this.inboundHandler = handler;
  }

  authDirForSessionKey(sessionKey: string): string {
    return join(this.dataRoot, sanitizeAuthDirSegment(sessionKey));
  }

  getStatus(sessionKey: string): WhatsAppWebSessionStatus {
    const session = this.sessions.get(sessionKey);
    if (!session) {
      return { sessionKey, status: 'idle' };
    }
    return {
      sessionKey,
      status: session.status,
      qr: session.qr,
      phone: session.phone,
      error: session.error,
      target: session.target,
    };
  }

  listSessionKeysForWorkflow(tenantId: string, workflowId: string): string[] {
    const prefix = `${tenantId}:${workflowId}:`;
    return [...this.sessions.keys()].filter((key) => key.startsWith(prefix));
  }

  async connect(
    target: WhatsAppWebSessionTarget,
    options?: WhatsAppWebConnectOptions
  ): Promise<WhatsAppWebSessionStatus> {
    const sessionKey = buildWhatsAppWebSessionKey(target);

    if (options?.resetAuth) {
      await this.disconnect(sessionKey, { clearAuth: true });
    }

    const existing = this.sessions.get(sessionKey);
    if (existing?.status === 'connected' && existing.socket) {
      existing.target = target;
      return this.getStatus(sessionKey);
    }

    if (existing?.connecting) {
      existing.target = target;
      return this.waitForSessionUpdate(sessionKey, options?.waitForUpdateMs ?? 20_000);
    }

    await this.startSession(sessionKey, target);
    return this.waitForSessionUpdate(sessionKey, options?.waitForUpdateMs ?? 20_000);
  }

  async ensureConnected(target: WhatsAppWebSessionTarget): Promise<WhatsAppWebSessionStatus> {
    const sessionKey = buildWhatsAppWebSessionKey(target);
    const existing = this.sessions.get(sessionKey);
    if (existing) {
      existing.target = target;
      if (existing.status === 'connected' && existing.socket) {
        return this.getStatus(sessionKey);
      }
      if (existing.connecting) {
        return this.getStatus(sessionKey);
      }
    }
    return this.connect(target, { waitForUpdateMs: 0 });
  }

  async disconnect(sessionKey: string, options?: { clearAuth?: boolean }): Promise<void> {
    const session = this.sessions.get(sessionKey);
    const authDir = session?.authDir ?? this.authDirForSessionKey(sessionKey);

    if (session?.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = undefined;
    }

    if (session) {
      session.connecting = false;
      session.status = 'disconnected';
      session.qr = undefined;

      const socket = session.socket;
      session.socket = undefined;

      if (socket) {
        try {
          socket.ev.removeAllListeners('connection.update');
          socket.ev.removeAllListeners('creds.update');
          socket.ev.removeAllListeners('messages.upsert');
          await socket.logout().catch(() => undefined);
          socket.end(undefined);
        } catch {
          // ignore socket teardown errors
        }
      }

      this.sessions.delete(sessionKey);
    }

    if (options?.clearAuth ?? true) {
      await this.clearAuthDir(authDir);
    }
  }

  async syncWorkflowSessions(
    tenantId: string,
    workflowId: string,
    desiredTargets: WhatsAppWebSessionTarget[]
  ): Promise<void> {
    const desiredKeys = new Set(desiredTargets.map((target) => buildWhatsAppWebSessionKey(target)));

    for (const sessionKey of this.listSessionKeysForWorkflow(tenantId, workflowId)) {
      if (!desiredKeys.has(sessionKey)) {
        await this.disconnect(sessionKey, { clearAuth: false });
      }
    }

    for (const target of desiredTargets) {
      await this.ensureConnected(target);
    }
  }

  private async clearAuthDir(authDir: string): Promise<void> {
    await rm(authDir, { recursive: true, force: true });
  }

  private waitForSessionUpdate(sessionKey: string, timeoutMs: number): Promise<WhatsAppWebSessionStatus> {
    if (timeoutMs <= 0) {
      return Promise.resolve(this.getStatus(sessionKey));
    }

    const startedAt = Date.now();
    return new Promise((resolve) => {
      const poll = () => {
        const status = this.getStatus(sessionKey);
        if (status.status === 'qr' || status.status === 'connected' || status.status === 'error') {
          resolve(status);
          return;
        }
        if (Date.now() - startedAt >= timeoutMs) {
          resolve(status);
          return;
        }
        setTimeout(poll, 300);
      };
      poll();
    });
  }

  private scheduleReconnect(
    sessionKey: string,
    target: WhatsAppWebSessionTarget,
    delayMs: number,
    clearAuth: boolean
  ): void {
    const current = this.sessions.get(sessionKey);
    if (!current) return;

    current.status = 'connecting';
    current.connecting = true;
    current.reconnectAttempts = (current.reconnectAttempts ?? 0) + 1;

    if (current.reconnectTimer) {
      clearTimeout(current.reconnectTimer);
    }

    current.reconnectTimer = setTimeout(() => {
      void (async () => {
        if (clearAuth) {
          await this.clearAuthDir(current.authDir);
        }
        await this.startSession(sessionKey, target).catch((err: unknown) => {
          const failed = this.sessions.get(sessionKey);
          if (!failed) return;
          failed.status = 'error';
          failed.error = err instanceof Error ? err.message : String(err);
          failed.connecting = false;
        });
      })();
    }, delayMs);
  }

  private async startSession(sessionKey: string, target: WhatsAppWebSessionTarget): Promise<void> {
    const authDir = this.authDirForSessionKey(sessionKey);
    await mkdir(authDir, { recursive: true });

    const record: SessionRecord = this.sessions.get(sessionKey) ?? {
      sessionKey,
      authDir,
      target,
      status: 'connecting',
      reconnectAttempts: 0,
    };

    record.target = target;
    record.authDir = authDir;
    record.status = 'connecting';
    record.error = undefined;
    record.connecting = true;
    this.sessions.set(sessionKey, record);

    if (record.reconnectTimer) {
      clearTimeout(record.reconnectTimer);
      record.reconnectTimer = undefined;
    }

    if (record.socket) {
      try {
        record.socket.end(undefined);
      } catch {
        // ignore
      }
      record.socket = undefined;
    }

    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    const logger = pino({ level: 'silent' });
    const { version } = await fetchLatestBaileysVersion();

    const socket = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      logger,
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
    });

    record.socket = socket;

    socket.ev.on('creds.update', saveCreds);

    socket.ev.on('connection.update', (update) => {
      const current = this.sessions.get(sessionKey);
      if (!current || current.socket !== socket) return;

      if (update.qr) {
        current.status = 'qr';
        current.qr = update.qr;
        current.error = undefined;
        current.reconnectAttempts = 0;
      }

      if (update.connection === 'connecting') {
        current.status = current.qr ? 'qr' : 'connecting';
      }

      if (update.connection === 'open') {
        current.status = 'connected';
        current.connecting = false;
        current.qr = undefined;
        current.error = undefined;
        current.phone = jidToPhone(socket.user?.id ?? '');
        current.reconnectAttempts = 0;
      }

      if (update.connection === 'close') {
        current.connecting = false;
        current.socket = undefined;

        const statusCode = disconnectStatusCode(update.lastDisconnect?.error);
        const message = disconnectMessage(statusCode);

        if (!shouldReconnect(statusCode)) {
          current.status = statusCode === DisconnectReason.loggedOut ? 'disconnected' : 'error';
          current.qr = undefined;
          current.phone = undefined;
          current.error = message;
          if (statusCode === DisconnectReason.loggedOut) {
            void this.clearAuthDir(current.authDir);
            this.sessions.delete(sessionKey);
          }
          return;
        }

        const clearAuth =
          statusCode === DisconnectReason.badSession || statusCode === DisconnectReason.timedOut;
        const attempts = current.reconnectAttempts ?? 0;

        if (attempts >= 8) {
          current.status = 'error';
          current.error =
            'Could not connect after several attempts. Click "Reset & new QR" to start fresh.';
          return;
        }

        current.status = 'connecting';
        current.error = message;
        if (clearAuth) {
          current.qr = undefined;
        }

        this.scheduleReconnect(sessionKey, current.target, reconnectDelayMs(statusCode), clearAuth);
      }
    });

    socket.ev.on('messages.upsert', (event) => {
      void this.handleMessagesUpsert(sessionKey, socket, event.messages).catch((err: unknown) => {
        console.error('[whatsapp-web] inbound handler error:', err);
      });
    });
  }

  async sendTextMessage(
    sessionKey: string,
    toPhone: string,
    text: string
  ): Promise<{ messageId?: string }> {
    const session = this.sessions.get(sessionKey);
    if (!session?.socket || session.status !== 'connected') {
      throw new Error('WhatsApp Web session is not connected');
    }

    const digits = toPhone.replace(/\D/g, '');
    if (!digits) {
      throw new Error('WhatsApp recipient phone number is required');
    }

    const jid = toPhone.includes('@') ? toPhone : `${digits}@s.whatsapp.net`;
    const body = text.trim().slice(0, 4096);
    if (!body) {
      throw new Error('WhatsApp message text is required');
    }

    const result = await session.socket.sendMessage(jid, { text: body });
    return { messageId: result?.key?.id ? String(result.key.id) : undefined };
  }

  private async handleMessagesUpsert(
    sessionKey: string,
    socket: WASocket,
    messages: WAMessage[]
  ): Promise<void> {
    const session = this.sessions.get(sessionKey);
    if (!session || session.socket !== socket) return;

    const handler = this.inboundHandler;
    if (!handler) return;

    for (const message of messages) {
      if (shouldIgnoreInbound(message)) continue;

      const fromJid = message.key.remoteJid ?? '';
      const body = extractText(message);
      const messageId = String(message.key.id ?? `wa-web-${Date.now()}`);
      const normalized = normalizeWhatsAppWebInbound({
        fromJid,
        toJid: socket.user?.id,
        body,
        messageId,
        raw: {
          key: message.key,
          messageTimestamp: message.messageTimestamp,
          pushName: message.pushName,
        },
      });

      await handler({
        target: session.target,
        normalized,
      });
    }
  }
}

export function extractWhatsAppWebTargetsFromScript(
  tenantId: string,
  script: { id: string; nodes: Array<{ id: string; type: string; config?: Record<string, unknown> }> },
  published: boolean
): WhatsAppWebSessionTarget[] {
  const targets: WhatsAppWebSessionTarget[] = [];

  for (const node of script.nodes) {
    if (node.type !== 'trigger.whatsapp') continue;
    const config = node.config ?? {};
    if (String(config.connectionMode ?? 'meta') !== 'web') continue;
    targets.push({
      tenantId,
      workflowId: script.id,
      nodeId: node.id,
      published,
    });
  }

  return targets;
}

export { parseWhatsAppWebSessionKey, buildWhatsAppWebSessionKey };

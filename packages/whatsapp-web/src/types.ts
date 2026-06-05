export type WhatsAppWebConnectionStatus =
  | 'idle'
  | 'qr'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

export interface WhatsAppWebSessionTarget {
  tenantId: string;
  workflowId: string;
  nodeId: string;
  published: boolean;
}

export interface WhatsAppWebNormalizedMessage {
  from: string;
  /** Original Baileys remoteJid — preferred for outbound replies. */
  fromJid?: string;
  to: string;
  body: string;
  channel: 'whatsapp';
  provider: 'whatsapp-web';
  provider_event_id: string;
  raw: Record<string, unknown>;
}

export interface WhatsAppWebInboundEvent {
  target: WhatsAppWebSessionTarget;
  normalized: WhatsAppWebNormalizedMessage;
}

export interface WhatsAppWebSessionStatus {
  sessionKey: string;
  status: WhatsAppWebConnectionStatus;
  qr?: string;
  phone?: string;
  error?: string;
  target?: WhatsAppWebSessionTarget;
}

export type WhatsAppWebInboundHandler = (event: WhatsAppWebInboundEvent) => Promise<void>;

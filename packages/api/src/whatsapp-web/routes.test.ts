import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { registerWhatsAppWebRoutes } from './routes.js';
import type { WhatsAppWebSessionManager, WhatsAppWebSessionStatus } from '@flowforge/whatsapp-web';

function createTestApp(deps: {
  manager: WhatsAppWebSessionManager;
  workflowStore: {
    getDraft: ReturnType<typeof vi.fn>;
    getActiveVersion: ReturnType<typeof vi.fn>;
  };
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = { tenantId: 'tenant-1', userId: 'user-1', role: 'admin' };
    next();
  });
  registerWhatsAppWebRoutes(app, {
    workflowStore: deps.workflowStore,
    manager: deps.manager,
    defaultTenantId: 'tenant-1',
    requireAuth: (_req, _res, next) => next(),
  });
  return app;
}

describe('whatsapp-web routes', () => {
  it('connects web-mode whatsapp trigger', async () => {
    const status: WhatsAppWebSessionStatus = {
      sessionKey: 'tenant-1:wf-1:wa-1',
      status: 'qr',
      qr: 'qr-string',
    };

    const manager = {
      connect: vi.fn().mockResolvedValue(status),
      getStatus: vi.fn().mockReturnValue(status),
      disconnect: vi.fn(),
      syncWorkflowSessions: vi.fn(),
      listSessionKeysForWorkflow: vi.fn().mockReturnValue([]),
      setInboundHandler: vi.fn(),
      authDirForSessionKey: vi.fn(),
      ensureConnected: vi.fn(),
    } as unknown as WhatsAppWebSessionManager;

    const workflowStore = {
      getDraft: vi.fn().mockResolvedValue({
        script: {
          id: 'wf-1',
          nodes: [{ id: 'wa-1', type: 'trigger.whatsapp', config: { connectionMode: 'web' } }],
        },
        layout: {},
      }),
      getActiveVersion: vi.fn().mockResolvedValue(null),
    };

    const app = createTestApp({ manager, workflowStore });
    const res = await request(app)
      .post('/api/workflows/wf-1/nodes/wa-1/whatsapp-web/connect')
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('qr');
    expect(manager.connect).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      workflowId: 'wf-1',
      nodeId: 'wa-1',
      published: false,
    });
  });

  it('rejects meta-mode whatsapp trigger', async () => {
    const manager = {
      connect: vi.fn(),
      getStatus: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as WhatsAppWebSessionManager;

    const workflowStore = {
      getDraft: vi.fn().mockResolvedValue({
        script: {
          id: 'wf-1',
          nodes: [{ id: 'wa-1', type: 'trigger.whatsapp', config: { connectionMode: 'meta', phoneNumberId: '1' } }],
        },
        layout: {},
      }),
      getActiveVersion: vi.fn().mockResolvedValue(null),
    };

    const app = createTestApp({ manager, workflowStore });
    const res = await request(app)
      .post('/api/workflows/wf-1/nodes/wa-1/whatsapp-web/connect')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Web (QR) mode');
    expect(manager.connect).not.toHaveBeenCalled();
  });
});

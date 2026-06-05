import { useEffect, useMemo, useRef } from 'react';
import type { NodeExecutionOutput } from '@flowforge/contracts';
import { saveDraft, sendWhatsAppWebReply, waitForGooglePollEvent, waitForWebhookTestEvent } from '../api';
import { extractAgentReplyFromChain } from '../lib/extractAgentReply';
import { runTriggeredFlowInStudio } from '../lib/runTriggeredFlow';
import type { CanvasStoreApi } from '../store/canvasStore';

function isGooglePollTrigger(triggerType: string | undefined): boolean {
  return triggerType === 'trigger.gmail.inbound' || triggerType === 'trigger.google.sheets';
}

function triggerListenLabel(triggerType: string | undefined): string {
  if (triggerType === 'trigger.webhook') return 'webhook';
  if (triggerType === 'trigger.voice.twilio') return 'voice';
  if (triggerType === 'trigger.sms.twilio') return 'SMS';
  if (triggerType === 'trigger.chat') return 'chat';
  if (triggerType === 'trigger.gmail.inbound') return 'Gmail';
  if (triggerType === 'trigger.google.sheets') return 'Sheets';
  if (triggerType === 'trigger.whatsapp') return 'WhatsApp';
  return 'trigger';
}

function findFirstFailedNode(
  chain: Record<string, NodeExecutionOutput>,
  completedNodes: string[]
): string | undefined {
  for (const [nodeId, result] of Object.entries(chain)) {
    if (result.status === 'error') return nodeId;
  }
  return completedNodes.at(-1);
}

function shouldSendWhatsAppWebReply(
  triggerType: string | undefined,
  triggerConfig: Record<string, unknown> | undefined,
  sessionPublished: boolean
): boolean {
  return (
    triggerType === 'trigger.whatsapp' &&
    String(triggerConfig?.connectionMode ?? 'meta') === 'web' &&
    !sessionPublished
  );
}

function shouldRunPublishedFlow(
  triggerType: string | undefined,
  sessionPublished: boolean
): boolean {
  if (triggerType === 'trigger.chat') return false;
  return sessionPublished;
}

function resolveWhatsAppReplyRecipient(output: Record<string, unknown> | undefined): string {
  if (!output) return '';
  const body = output.body;
  const bodyRecord =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : undefined;
  return String(output.fromJid ?? bodyRecord?.fromJid ?? output.from ?? bodyRecord?.from ?? '').trim();
}

function listenCaptureEventId(
  triggerNodeId: string,
  event: { receivedAt: string; output?: Record<string, unknown> }
): string {
  const output = event.output ?? {};
  return [
    triggerNodeId,
    event.receivedAt,
    String(output.provider_event_id ?? ''),
    String(output.body_text ?? ''),
  ].join(':');
}

/** Runs one poll loop per active trigger-listen session (parallel multi-trigger listen). */
export function useTriggerListen(store: CanvasStoreApi) {
  const triggerListenSessions = store((s) => s.triggerListenSessions);
  const sessionNodeIds = useMemo(
    () => Object.keys(triggerListenSessions).sort(),
    [triggerListenSessions]
  );
  const loopCleanupsRef = useRef(new Map<string, () => void>());

  useEffect(() => {
    const active = new Set(sessionNodeIds);

    for (const triggerNodeId of sessionNodeIds) {
      loopCleanupsRef.current.get(triggerNodeId)?.();
      loopCleanupsRef.current.delete(triggerNodeId);

      const session = store.getState().triggerListenSessions[triggerNodeId];
      const abort = store.getState().triggerListenAborts[triggerNodeId];
      if (!session || !abort) continue;

      let cancelled = false;
      const triggerNode = store.getState().canvas.nodes.find((n) => n.id === triggerNodeId);
      const label = triggerListenLabel(triggerNode?.type);
      let eventCount = 0;

      store.getState().setStatus(
        session.published
          ? `Listening (${label}) — published flow`
          : `Listening (${label}) — draft flow`
      );

      void (async () => {
        try {
          await saveDraft(store.getState().canvas.workflowId, store.getState().canvas);

          while (!abort.signal.aborted && !cancelled) {
            const event = isGooglePollTrigger(triggerNode?.type)
              ? await waitForGooglePollEvent(store.getState().canvas.workflowId, triggerNodeId, {
                  timeoutMs: 120_000,
                  signal: abort.signal,
                })
              : await waitForWebhookTestEvent(
                  store.getState().canvas.workflowId,
                  triggerNodeId,
                  {
                    timeoutMs: 120_000,
                    signal: abort.signal,
                  }
                );

            if (abort.signal.aborted || cancelled) break;
            if (!event) continue;

            const eventId = listenCaptureEventId(triggerNodeId, event);
            if (!store.getState().claimTriggerListenCapture(triggerNodeId, eventId)) {
              continue;
            }

            eventCount += 1;
            store.getState().cacheNodeExecution(triggerNodeId, {
              status: 'success',
              output: event.output,
            });

            const runPublished = shouldRunPublishedFlow(triggerNode?.type, session.published);
            const flowResult = await store.getState().enqueueListenFlowRun(() =>
              runTriggeredFlowInStudio(store, triggerNodeId, event.output, {
                published: runPublished,
                signal: abort.signal,
                isolated: true,
              })
            );

            const canvas = store.getState().canvas;
            const reply = extractAgentReplyFromChain(flowResult.chain, canvas.nodes, {
              triggerNodeId,
              canvas,
            });
            const failedNodeId =
              flowResult.status === 'failed'
                ? findFirstFailedNode(flowResult.chain, flowResult.completedNodes)
                : undefined;

            let whatsappSendError: string | undefined;
            if (
              flowResult.status === 'completed' &&
              reply &&
              shouldSendWhatsAppWebReply(
                triggerNode?.type,
                triggerNode?.config as Record<string, unknown> | undefined,
                session.published
              )
            ) {
              const recipient = resolveWhatsAppReplyRecipient(event.output);
              if (recipient) {
                try {
                  await sendWhatsAppWebReply(canvas.workflowId, triggerNodeId, {
                    to: recipient,
                    message: reply,
                  });
                } catch (sendErr) {
                  whatsappSendError =
                    sendErr instanceof Error ? sendErr.message : String(sendErr);
                }
              } else {
                whatsappSendError = 'Could not resolve WhatsApp sender for reply';
              }
            }

            store.getState().publishTriggerListenEvent(triggerNodeId, {
              eventId,
              seq: eventCount,
              status: flowResult.status,
              reply,
              completedNodes: flowResult.completedNodes,
              failedNodeId,
            });

            store.getState().setStatus(
              whatsappSendError
                ? `${label}: event #${eventCount} ran but WhatsApp reply failed — ${whatsappSendError}`
                : flowResult.status === 'completed'
                  ? `${label}: event #${eventCount} ran (${flowResult.completedNodes.join(' → ')})${reply && shouldSendWhatsAppWebReply(triggerNode?.type, triggerNode?.config as Record<string, unknown> | undefined, session.published) ? ' — reply sent' : ''} — still listening…`
                  : `${label}: event #${eventCount} failed${failedNodeId ? ` at ${failedNodeId}` : ''} — still listening…`
            );
          }
        } catch (err) {
          if (abort.signal.aborted || cancelled) {
            store.getState().setStatus(
              eventCount > 0
                ? `${label}: stopped after ${eventCount} event(s)`
                : `${label}: stopped listening`
            );
            return;
          }

          const errorResult: NodeExecutionOutput = {
            status: 'error',
            error: {
              code: 'TRIGGER_LISTEN_FAILED',
              message: err instanceof Error ? err.message : String(err),
              retryable: false,
            },
          };
          store.getState().cacheNodeExecution(triggerNodeId, errorResult);
          store.getState().setStatus(
            `${label}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      })();

      loopCleanupsRef.current.set(triggerNodeId, () => {
        cancelled = true;
      });
    }

    for (const [nodeId, cleanup] of [...loopCleanupsRef.current.entries()]) {
      if (!active.has(nodeId)) {
        cleanup();
        loopCleanupsRef.current.delete(nodeId);
      }
    }

    return () => {
      for (const triggerNodeId of sessionNodeIds) {
        loopCleanupsRef.current.get(triggerNodeId)?.();
        loopCleanupsRef.current.delete(triggerNodeId);
      }
    };
  }, [sessionNodeIds, store]);

  useEffect(
    () => () => {
      for (const cleanup of loopCleanupsRef.current.values()) {
        cleanup();
      }
      loopCleanupsRef.current.clear();
    },
    [store]
  );
}

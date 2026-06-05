import type { NodeExecutionInput, NodeExecutionOutput, WorkflowScript } from '@flowforge/contracts';
import { resolveAgentAttachments } from '@flowforge/canvas-core';
import type { PluginManifest, PluginRegistry } from '@flowforge/plugin-sdk';
import type { CallLogStore } from './call-log-store.js';
import { executeCallLogOperation } from './call-log-ops.js';
import type { ChatModelAdapter, AgentMessage, WindowMemoryStore } from './model.js';
import { InMemoryWindowMemoryStore, sanitizeConversationHistory } from './model.js';
import {
  buildToolSchema,
  isAutofillEnabled,
  mergeToolInvocation,
  sanitizeToolName,
  validateRequiredConfig,
} from './tool-schema.js';
import {
  containsUnresolvedTokens,
  resolveAgentConfigTokens,
} from './resolve-tokens.js';
import { resolveAgentSessionId } from './resolve-session-id.js';
import {
  agentHasToolType,
  analyzeBookingCollectionState,
  applyVoiceEndCallFlag,
  applyVoiceSpeakBookingGuard,
  BOOKING_REQUIRED_FIELDS,
  buildAutoBookingNotes,
  buildBookingCompletionGuidance,
  buildIncompleteBookingFallback,
  buildMissingFieldsPrompt,
  noteAddsNewBookingField,
  sanitizeVoiceSpeakForBooking,
  shouldForceVoiceEndCall,
} from './voice-conversation.js';

export interface AgentRunConfig {
  promptSource?: 'define' | 'fromInput';
  prompt?: string;
  systemMessage?: string;
  sessionId?: string;
  maxIterations?: number;
  autofillToolConfig?: boolean;
}

export interface ToolExecutor {
  execute(input: NodeExecutionInput): Promise<NodeExecutionOutput>;
}

export interface AgentRunResult {
  text: string;
  sessionId: string;
  toolCalls: Array<{
    toolNodeId: string;
    name: string;
    arguments: Record<string, unknown>;
    autofilledFields: string[];
    lockedFields: string[];
    output?: Record<string, unknown>;
    error?: string;
  }>;
  iterations: number;
}

export interface AgentRuntimeDeps {
  registry: PluginRegistry;
  toolExecutor: ToolExecutor;
  memoryStore?: WindowMemoryStore;
  callLogStore?: CallLogStore;
  resolveChatModel: (input: {
    script: WorkflowScript;
    agentNodeId: string;
    chatModelNodeId: string;
    tenantId: string;
  }) => Promise<ChatModelAdapter>;
}

function truncate(value: unknown, maxLen = 4000): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}…`;
}

async function buildVoiceFallbackReply(
  callLogStore: CallLogStore | undefined,
  sessionKey: string,
  currentPrompt: string,
  hasValidateBooking: boolean
): Promise<string> {
  if (!hasValidateBooking) {
    return 'Thank you. How can I help you today?';
  }
  const summary = callLogStore ? await callLogStore.summary(sessionKey) : '';
  const state = analyzeBookingCollectionState(summary, currentPrompt);
  return buildIncompleteBookingFallback(state);
}

function formatCallLogToolResult(output: Record<string, unknown> | undefined): string | null {
  if (!output || output.duplicate !== true) return null;
  return String(
    output.message ??
      'Note already recorded for this call. Do not append again — call Voice Speak with your reply to the caller.'
  );
}

function extractCallLogNoteText(inputContext: Record<string, unknown>): string {
  const note = String(inputContext.note ?? '').trim();
  if (note) return note;
  const field = String(inputContext.field ?? '').trim();
  const value = String(inputContext.value ?? '').trim();
  if (field && value) return `${field}: ${value}`;
  return value;
}

function pickInputPrompt(inputContext: Record<string, unknown>): string {
  const bodyText = typeof inputContext.body_text === 'string' ? inputContext.body_text.trim() : '';
  if (bodyText) return bodyText;

  const explicit = String(inputContext.prompt ?? inputContext.message ?? '').trim();
  if (explicit) return explicit;

  const body = inputContext.body;
  if (typeof body === 'string' && body.trim()) return body.trim();
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const nested = String((body as Record<string, unknown>).body ?? '').trim();
    if (nested) return nested;
  }

  return '';
}

function isFromInputPromptSource(promptSource: unknown): boolean {
  return promptSource === 'fromInput' || promptSource === 'From input data';
}

function resolveAgentPrompt(
  config: AgentRunConfig,
  inputContext: Record<string, unknown>,
  upstreamOutputs?: Record<string, unknown>,
  triggerNodeId?: string
): string {
  const triggerOutput =
    triggerNodeId && upstreamOutputs?.[triggerNodeId] && typeof upstreamOutputs[triggerNodeId] === 'object'
      ? (upstreamOutputs[triggerNodeId] as Record<string, unknown>)
      : {};
  const mergedInput = { ...triggerOutput, ...inputContext };
  const fromInput = pickInputPrompt(mergedInput);
  const fromConfig = String(config.prompt ?? '').trim();

  if (isFromInputPromptSource(config.promptSource)) {
    return fromInput || fromConfig;
  }

  return fromConfig || fromInput;
}

function formatEmptyPromptError(config: AgentRunConfig): string {
  if (config.promptSource === 'fromInput') {
    return (
      'Agent prompt is empty. Caller speech (body_text) was missing — enter a fallback Prompt below, ' +
      'or run/simulate the voice trigger first. For live calls, publish after saving.'
    );
  }
  return (
    'Agent prompt is empty. Enter text in the Prompt field, or switch Prompt source to ' +
    '"From input data" for voice/SMS triggers.'
  );
}

export async function runToolsAgent(input: {
  script: WorkflowScript;
  agentNodeId: string;
  tenantId: string;
  runId: string;
  config: AgentRunConfig;
  inputContext: Record<string, unknown>;
  upstreamOutputs?: Record<string, unknown>;
  deps: AgentRuntimeDeps;
}): Promise<AgentRunResult> {
  const { script, agentNodeId, tenantId, runId, inputContext, deps } = input;
  const triggerNodeId = script.entrypoints[0];
  const agentNode = script.nodes.find((n) => n.id === agentNodeId);
  if (!agentNode) throw new Error(`Agent node ${agentNodeId} not found`);

  const scriptConfig = (agentNode.config ?? {}) as AgentRunConfig;
  const executedConfig = (input.config ?? {}) as AgentRunConfig;
  const mergedConfig: AgentRunConfig = {
    ...executedConfig,
    ...scriptConfig,
    promptSource: (scriptConfig.promptSource ??
      executedConfig.promptSource ??
      'define') as AgentRunConfig['promptSource'],
    prompt:
      String(scriptConfig.prompt ?? '').trim() ||
      String(executedConfig.prompt ?? '').trim() ||
      undefined,
    systemMessage:
      String(scriptConfig.systemMessage ?? '').trim() ||
      String(executedConfig.systemMessage ?? '').trim() ||
      undefined,
  };

  const config = resolveAgentConfigTokens(
    mergedConfig,
    inputContext,
    input.upstreamOutputs,
    triggerNodeId
  );

  const sessionId = resolveAgentSessionId({
    configSessionId: config.sessionId,
    inputContext,
    upstreamOutputs: input.upstreamOutputs,
    triggerNodeId,
    runId,
  });
  config.sessionId = sessionId;
  const sessionKey = `${tenantId}:${script.id}:${sessionId}`;

  const attachments = resolveAgentAttachments(script, agentNodeId);
  if (!attachments.chatModelNodeId) {
    throw new Error('Agent requires a Chat Model attachment');
  }

  const chatModel = await deps.resolveChatModel({
    script,
    agentNodeId,
    chatModelNodeId: attachments.chatModelNodeId,
    tenantId,
  });

  const memoryStore = deps.memoryStore ?? new InMemoryWindowMemoryStore();
  const callLogStore = deps.callLogStore;
  const maxIterations = config.maxIterations ?? 10;

  const prompt = resolveAgentPrompt(config, inputContext, input.upstreamOutputs, triggerNodeId);

  if (!prompt.trim()) {
    throw new Error(formatEmptyPromptError(config));
  }

  if (containsUnresolvedTokens(prompt)) {
    throw new Error(
      'Agent prompt still contains unresolved {{tokens}}. For voice calls use Prompt source "From input data" (caller speech is in body_text), or bind {{node_trigger_1.output.body_text}} — not body.body.'
    );
  }

  const systemMessage = String(config.systemMessage ?? '');
  if (containsUnresolvedTokens(systemMessage)) {
    throw new Error(
      'Agent system message still contains unresolved {{tokens}}. Run upstream nodes first or use {{node_trigger_1.output.body_text}} for caller speech.'
    );
  }
  const history = attachments.memoryNodeId
    ? sanitizeConversationHistory(await memoryStore.load(sessionKey))
    : [];

  const toolNodes = attachments.toolNodeIds
    .map((id: string) => script.nodes.find((n) => n.id === id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));

  const hasCallLogTool = toolNodes.some((node) => node.type === 'action.call.log');
  const hasVoiceSpeakTool = toolNodes.some((node) => node.type === 'action.voice.speak');
  const hasWhatsAppReplyTool = toolNodes.some((node) => node.type === 'action.whatsapp.reply');
  const hasValidateBookingTool = agentHasToolType(script, attachments.toolNodeIds, 'action.validate.booking');
  const hasConfirmBookingTool = agentHasToolType(script, attachments.toolNodeIds, 'action.booking.confirm');

  let effectiveSystemMessage = systemMessage;
  let callLogSummary =
    callLogStore && hasCallLogTool ? await callLogStore.summary(sessionKey) : '';

  if (callLogStore && hasCallLogTool && hasValidateBookingTool) {
    const autoNotes = buildAutoBookingNotes(prompt, callLogSummary);
    for (const note of autoNotes) {
      await executeCallLogOperation(callLogStore, sessionKey, { operation: 'append', note });
    }
    if (autoNotes.length > 0) {
      callLogSummary = await callLogStore.summary(sessionKey);
    }
  }

  let liveCallLogSummary = callLogSummary;
  let bookingCollectionState =
    hasValidateBookingTool && hasVoiceSpeakTool
      ? analyzeBookingCollectionState(callLogSummary, prompt)
      : null;

  if (callLogStore && hasCallLogTool) {
    if (callLogSummary) {
      effectiveSystemMessage = [
        effectiveSystemMessage,
        `Call log (notes already collected from this caller — do not repeat or re-ask for information listed here):\n${callLogSummary}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (
      !/call\s*log/i.test(effectiveSystemMessage)
    ) {
      effectiveSystemMessage = [
        effectiveSystemMessage,
        'Use the Call Log tool (operation append) to save a short note whenever the caller provides a concrete fact (party size, name, date/time). Intent alone (e.g. wants a reservation) is not a completed fact — still ask for missing details.',
      ]
        .filter(Boolean)
        .join('\n\n');
    }
  }

  if (hasCallLogTool && hasVoiceSpeakTool) {
    effectiveSystemMessage = [
      effectiveSystemMessage,
      'Voice turn rules: when the caller gives multiple facts in one sentence, append a separate Call Log note for each new fact (party size, date/time, name). Then call Voice Speak exactly once with your spoken reply. Never append duplicate notes. Do not loop list+append — after notes are saved, speak to the caller.',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  if (hasWhatsAppReplyTool) {
    effectiveSystemMessage = [
      effectiveSystemMessage,
      'WhatsApp rules: call WhatsApp Reply exactly once per inbound message with your full reply text. Keep messages concise and friendly.',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  const bookingGuidance = buildBookingCompletionGuidance({
    hasValidateBooking: hasValidateBookingTool,
    hasConfirmBooking: hasConfirmBookingTool,
    hasVoiceSpeak: hasVoiceSpeakTool,
  });
  if (bookingGuidance) {
    effectiveSystemMessage = [effectiveSystemMessage, bookingGuidance].filter(Boolean).join('\n\n');
  }

  if (bookingCollectionState && !bookingCollectionState.readyToValidate) {
    effectiveSystemMessage = [
      effectiveSystemMessage,
      buildMissingFieldsPrompt(bookingCollectionState),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  const toolDefs = toolNodes.map((node: (typeof script.nodes)[number]) => {
    const manifest = deps.registry.get(node.type)?.manifest;
    if (!manifest) throw new Error(`Unknown tool plugin ${node.type}`);
    return buildToolSchema({
      node,
      manifest,
      autofillEnabled: isAutofillEnabled(config.autofillToolConfig, node),
    });
  });

  const nameToTool = new Map(toolDefs.map((t: (typeof toolDefs)[number]) => [t.name, t]));
  const messages: AgentMessage[] = [
    ...(effectiveSystemMessage ? [{ role: 'system' as const, content: effectiveSystemMessage }] : []),
    ...history.filter((m) => m.role !== 'system'),
    { role: 'user', content: prompt },
  ];

  const toolCallTrace: AgentRunResult['toolCalls'] = [];
  let finalText = '';
  let iterations = 0;
  let callLogToolCallsThisRun = 0;
  let callLogAppendsThisRun = 0;

  for (let i = 0; i < maxIterations; i += 1) {
    iterations = i + 1;
    const response = await chatModel.chat({
      messages,
      tools: toolDefs.map((t: (typeof toolDefs)[number]) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      })),
    });

    if (response.toolCalls?.length) {
      messages.push({
        role: 'assistant',
        content: response.text ?? '',
        toolCalls: response.toolCalls,
      });

      let voiceReplyFromTools: string | null = null;
      let whatsappReplyFromTools: string | null = null;
      let bookingConfirmedThisBatch = false;

      for (const call of response.toolCalls) {
        const tool = nameToTool.get(call.name) ?? toolDefs.find((t: (typeof toolDefs)[number]) => sanitizeToolName(t.nodeType, t.nodeId) === call.name);
        if (!tool) {
          const err = `Unknown tool: ${call.name}`;
          toolCallTrace.push({
            toolNodeId: 'unknown',
            name: call.name,
            arguments: call.arguments,
            autofilledFields: [],
            lockedFields: [],
            error: err,
          });
          messages.push({ role: 'tool', content: err, toolCallId: call.id, name: call.name });
          continue;
        }

        const node = script.nodes.find((n) => n.id === tool.nodeId)!;
        const manifest = deps.registry.get(node.type)!.manifest;
        const autofillEnabled = isAutofillEnabled(config.autofillToolConfig, node);
        const merged = mergeToolInvocation({
          node,
          manifest,
          llmArgs: call.arguments,
          autofillEnabled,
        });

        const configError = validateRequiredConfig(node, manifest, merged.config);
        if (configError) {
          toolCallTrace.push({
            toolNodeId: tool.nodeId,
            name: call.name,
            arguments: call.arguments,
            autofilledFields: merged.autofilledFields,
            lockedFields: merged.lockedFields,
            error: configError,
          });
          messages.push({ role: 'tool', content: configError, toolCallId: call.id, name: call.name });
          continue;
        }

        const callLogOperation = String(merged.inputContext.operation ?? 'append')
          .trim()
          .toLowerCase();
        const callLogNoteText = extractCallLogNoteText(merged.inputContext as Record<string, unknown>);
        const isCallLogAppend =
          callLogOperation === 'append' || callLogOperation === 'save' || callLogOperation === 'add';
        const callLogFieldAlreadyRecorded =
          hasValidateBookingTool &&
          isCallLogAppend &&
          callLogNoteText.length > 0 &&
          !noteAddsNewBookingField(callLogNoteText, liveCallLogSummary);
        if (
          tool.nodeType === 'action.call.log' &&
          isCallLogAppend &&
          ((bookingCollectionState &&
            !bookingCollectionState.readyToValidate &&
            callLogAppendsThisRun >= BOOKING_REQUIRED_FIELDS.length) ||
            callLogFieldAlreadyRecorded)
        ) {
          const skipMessage = callLogFieldAlreadyRecorded
            ? 'That booking detail is already recorded. Call Voice Speak now with your reply to the caller.'
            : 'Notes already recorded for this turn. Call Voice Speak now and ask for the next missing booking detail.';
          toolCallTrace.push({
            toolNodeId: tool.nodeId,
            name: call.name,
            arguments: call.arguments,
            autofilledFields: merged.autofilledFields,
            lockedFields: merged.lockedFields,
            output: {
              operation: 'append',
              duplicate: true,
              saved: false,
              message: skipMessage,
            },
          });
          messages.push({ role: 'tool', content: skipMessage, toolCallId: call.id, name: call.name });
          callLogToolCallsThisRun += 1;
          continue;
        }

        const forceEndCallBeforeSpeak =
          shouldForceVoiceEndCall(toolCallTrace) || bookingConfirmedThisBatch;

        const rawSpeakMessage =
          tool.nodeType === 'action.voice.speak'
            ? String(merged.inputContext.message ?? merged.inputContext.text ?? '').trim()
            : '';
        const guardedSpeakMessage =
          tool.nodeType === 'action.voice.speak' && bookingCollectionState
            ? sanitizeVoiceSpeakForBooking(rawSpeakMessage, bookingCollectionState)
            : rawSpeakMessage;

        const speakInputContext = {
          ...merged.inputContext,
          _sessionId: sessionId,
          _sessionKey: sessionKey,
          ...(tool.nodeType === 'action.voice.speak' && guardedSpeakMessage
            ? { message: guardedSpeakMessage, text: guardedSpeakMessage }
            : {}),
          ...(tool.nodeType === 'action.voice.speak' && forceEndCallBeforeSpeak
            ? { endCall: true }
            : {}),
        };

        const result = await deps.toolExecutor.execute({
          runId,
          nodeId: tool.nodeId,
          nodeType: tool.nodeType,
          tenantId,
          attempt: 1,
          config: merged.config,
          inputContext: speakInputContext,
          workflowScript: script,
        });

        if (tool.nodeType === 'action.voice.speak' && result.status === 'success' && result.output) {
          let patched = applyVoiceEndCallFlag(
            result.output as Record<string, unknown>,
            forceEndCallBeforeSpeak
          );
          if (bookingCollectionState) {
            patched = applyVoiceSpeakBookingGuard(
              patched,
              bookingCollectionState,
              forceEndCallBeforeSpeak
            );
          }
          if (patched) {
            result.output = patched;
          }
        }

        if (tool.nodeType === 'action.booking.confirm' && result.status === 'success') {
          const confirmOutput = result.output as Record<string, unknown> | undefined;
          if (confirmOutput?.confirmed === true) {
            bookingConfirmedThisBatch = true;
          }
        }

        if (tool.nodeType === 'action.call.log') {
          callLogToolCallsThisRun += 1;
          if (isCallLogAppend) {
            callLogAppendsThisRun += 1;
          }
          if (result.status === 'success' && callLogStore && isCallLogAppend) {
            liveCallLogSummary = await callLogStore.summary(sessionKey);
            if (hasValidateBookingTool && hasVoiceSpeakTool) {
              bookingCollectionState = analyzeBookingCollectionState(liveCallLogSummary, prompt);
            }
          }
        }

        const callLogToolMessage =
          result.status === 'success'
            ? formatCallLogToolResult(result.output as Record<string, unknown> | undefined)
            : null;
        const outputText =
          result.status === 'success'
            ? callLogToolMessage ?? truncate(result.output ?? { ok: true })
            : result.error?.message ?? 'Tool execution failed';

        toolCallTrace.push({
          toolNodeId: tool.nodeId,
          name: call.name,
          arguments: call.arguments,
          autofilledFields: merged.autofilledFields,
          lockedFields: merged.lockedFields,
          output: result.output,
          error: result.status === 'error' ? result.error?.message : undefined,
        });

        if (result.status === 'success') {
          const channelDelivery = manifest.agentCapabilities?.channelDelivery;
          const toolOutput = result.output as Record<string, unknown> | undefined;
          const speakText = String(toolOutput?.speakText ?? '').trim();
          if (channelDelivery === 'voice' && speakText) {
            voiceReplyFromTools = speakText;
          }
          const messageText = String(toolOutput?.messageText ?? toolOutput?.message ?? '').trim();
          if (channelDelivery === 'whatsapp' && messageText) {
            whatsappReplyFromTools = messageText;
          }
        }

        messages.push({
          role: 'tool',
          content: outputText,
          toolCallId: call.id,
          name: call.name,
        });
      }

      if (voiceReplyFromTools) {
        finalText = voiceReplyFromTools;
        messages.push({ role: 'assistant', content: finalText });
        break;
      }

      if (whatsappReplyFromTools) {
        finalText = whatsappReplyFromTools;
        messages.push({ role: 'assistant', content: finalText });
        break;
      }

      const onlyCallLogTools = response.toolCalls.every((call) => {
        const matched =
          nameToTool.get(call.name) ??
          toolDefs.find((t: (typeof toolDefs)[number]) => sanitizeToolName(t.nodeType, t.nodeId) === call.name);
        return matched?.nodeType === 'action.call.log';
      });

      if (
        hasVoiceSpeakTool &&
        onlyCallLogTools &&
        (callLogToolCallsThisRun >= 2 || iterations >= 3)
      ) {
        finalText = await buildVoiceFallbackReply(
          callLogStore,
          sessionKey,
          prompt,
          hasValidateBookingTool
        );
        messages.push({ role: 'assistant', content: finalText });
        break;
      }

      continue;
    }

    finalText = response.text ?? '';
    messages.push({ role: 'assistant', content: finalText });
    break;
  }

  if (!finalText && iterations >= maxIterations) {
    const lastVoiceSpeak = [...toolCallTrace]
      .reverse()
      .find((call) => {
        const output = call.output as Record<string, unknown> | undefined;
        return output && String(output.speakText ?? '').trim();
      });
    const lastSpeakText = lastVoiceSpeak
      ? String((lastVoiceSpeak.output as Record<string, unknown>).speakText ?? '').trim()
      : '';
    finalText =
      lastSpeakText ||
      'Agent reached maximum iterations without a final response.';
  }

  if (attachments.memoryNodeId) {
    const spoken = finalText.trim();
    await memoryStore.append(sessionKey, [
      { role: 'user', content: prompt },
      ...(spoken ? [{ role: 'assistant' as const, content: spoken }] : []),
    ]);
  }

  return {
    text: finalText,
    sessionId,
    toolCalls: toolCallTrace,
    iterations,
  };
}

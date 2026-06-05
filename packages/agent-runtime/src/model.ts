export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  name?: string;
  toolCalls?: ToolCallRequest[];
}

export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatModelRequest {
  messages: AgentMessage[];
  tools?: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
  temperature?: number;
}

export interface ChatModelResponse {
  text?: string;
  toolCalls?: ToolCallRequest[];
}

export interface ChatModelAdapter {
  chat(request: ChatModelRequest): Promise<ChatModelResponse>;
}

export interface WindowMemoryStore {
  load(sessionKey: string): Promise<AgentMessage[]>;
  append(sessionKey: string, messages: AgentMessage[]): Promise<void>;
  clear(sessionKey: string): Promise<void>;
}

export class InMemoryWindowMemoryStore implements WindowMemoryStore {
  private readonly sessions = new Map<string, AgentMessage[]>();

  constructor(private readonly windowSize: number = 20) {}

  async load(sessionKey: string): Promise<AgentMessage[]> {
    return [...(this.sessions.get(sessionKey) ?? [])];
  }

  async append(sessionKey: string, messages: AgentMessage[]): Promise<void> {
    const existing = this.sessions.get(sessionKey) ?? [];
    const merged = [...existing, ...messages];
    const maxMessages = this.windowSize * 2;
    this.sessions.set(sessionKey, merged.slice(-maxMessages));
  }

  async clear(sessionKey: string): Promise<void> {
    this.sessions.delete(sessionKey);
  }
}

export class StubChatModel implements ChatModelAdapter {
  private readonly responses: ChatModelResponse[];
  private index = 0;

  constructor(responses: ChatModelResponse[]) {
    this.responses = responses;
  }

  async chat(_request: ChatModelRequest): Promise<ChatModelResponse> {
    const response = this.responses[this.index] ?? { text: 'Done.' };
    this.index += 1;
    return response;
  }
}

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export interface GeminiModelConfig {
  apiKey: string;
  model?: string;
  temperature?: number;
  host?: string;
}

export const DEFAULT_GEMINI_API_HOST = 'https://generativelanguage.googleapis.com';

type GeminiContent = { role: 'user' | 'model'; parts: Record<string, unknown>[] };

/** Drop malformed tool traces so Gemini always sees functionCall immediately followed by functionResponse. */
export function sanitizeConversationHistory(messages: AgentMessage[]): AgentMessage[] {
  const sanitized: AgentMessage[] = [];
  const isToolTracePlaceholder = (content: string) => /^Calling \d+ tool\(s\)$/.test(content.trim());

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]!;

    if (msg.role === 'tool') {
      const prev = sanitized[sanitized.length - 1];
      if (prev?.role === 'assistant' && (prev.toolCalls?.length ?? 0) > 0) {
        sanitized.push(msg);
      }
      continue;
    }

    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      const toolMessages: AgentMessage[] = [];
      let j = i + 1;
      while (j < messages.length && messages[j]?.role === 'tool' && toolMessages.length < msg.toolCalls.length) {
        toolMessages.push(messages[j]!);
        j += 1;
      }

      if (toolMessages.length === msg.toolCalls.length) {
        sanitized.push(msg, ...toolMessages);
        i = j - 1;
        continue;
      }

      if (msg.content.trim() && !isToolTracePlaceholder(msg.content)) {
        sanitized.push({ role: 'assistant', content: msg.content });
      }
      continue;
    }

    if (msg.role === 'assistant') {
      if (isToolTracePlaceholder(msg.content)) continue;

      const prev = sanitized[sanitized.length - 1];
      if (prev?.role === 'assistant' && !prev.toolCalls?.length) {
        sanitized[sanitized.length - 1] = { role: 'assistant', content: msg.content };
        continue;
      }
    }

    sanitized.push(msg);
  }

  return sanitized;
}

/** Map agent messages to Gemini contents, including functionCall / functionResponse pairs. */
export function buildGeminiContents(messages: AgentMessage[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  const sanitized = sanitizeConversationHistory(messages.filter((m) => m.role !== 'system'));

  for (let i = 0; i < sanitized.length; i += 1) {
    const msg = sanitized[i]!;

    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.content }] });
      continue;
    }

    if (msg.role === 'assistant') {
      if (msg.toolCalls?.length) {
        const modelParts = msg.toolCalls.map((call) => ({
          functionCall: { name: call.name, args: call.arguments },
        }));

        contents.push({ role: 'model', parts: modelParts });

        const responseParts: Record<string, unknown>[] = [];
        let j = i + 1;
        while (j < sanitized.length && sanitized[j]?.role === 'tool') {
          const toolMsg = sanitized[j]!;
          responseParts.push({
            functionResponse: {
              name: toolMsg.name ?? 'unknown',
              response: { content: toolMsg.content },
            },
          });
          j += 1;
        }
        i = j - 1;

        if (responseParts.length !== modelParts.length) {
          throw new Error('Gemini tool call/response pairing mismatch');
        }

        contents.push({ role: 'user', parts: responseParts });
        continue;
      }

      contents.push({
        role: 'model',
        parts: [{ text: msg.content || ' ' }],
      });
    }
  }

  return contents;
}

export class GeminiChatModel implements ChatModelAdapter {
  constructor(private readonly config: GeminiModelConfig) {}

  async chat(request: ChatModelRequest): Promise<ChatModelResponse> {
    const model = this.config.model ?? DEFAULT_GEMINI_MODEL;
    const host = (this.config.host ?? DEFAULT_GEMINI_API_HOST).replace(/\/$/, '');
    const url = `${host}/v1beta/models/${model}:generateContent?key=${encodeURIComponent(this.config.apiKey)}`;

    const contents = buildGeminiContents(request.messages);

    const system = request.messages.find((m) => m.role === 'system')?.content;

    const functionDeclarations = (request.tools ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    }));

    const body: Record<string, unknown> = {
      contents,
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      ...(functionDeclarations.length
        ? { tools: [{ functionDeclarations }] }
        : {}),
      generationConfig: {
        temperature: request.temperature ?? this.config.temperature ?? 0.2,
      },
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      throw new Error(`Gemini API failed: ${await res.text()}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name?: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const toolCalls: ToolCallRequest[] = [];
    let text = '';

    for (const part of parts) {
      if (part.text) text += part.text;
      if (part.functionCall?.name) {
        toolCalls.push({
          id: `call_${toolCalls.length + 1}`,
          name: part.functionCall.name,
          arguments: part.functionCall.args ?? {},
        });
      }
    }

    if (toolCalls.length > 0) return { toolCalls };
    return { text: text || undefined };
  }
}

import {
  GeminiChatModel,
  InMemoryWindowMemoryStore,
  sharedCallLogStore,
  StubChatModel,
  runToolsAgent,
  type AgentRunConfig,
  type ChatModelAdapter,
} from '@flowforge/agent-runtime';
import type { NodeExecutionInput, WorkflowScript } from '@flowforge/contracts';
import { CompositeNodeExecutor, type CredentialStore } from '@flowforge/plugin-sdk';
import type { PluginContext, PluginHandler, PluginRegistry } from '@flowforge/plugin-sdk';

const sharedMemoryStore = new InMemoryWindowMemoryStore();

let agentRegistry: PluginRegistry | null = null;
let agentCredentialStore: CredentialStore | undefined;

export function setAgentRegistry(registry: PluginRegistry, credentialStore?: CredentialStore): void {
  agentRegistry = registry;
  agentCredentialStore = credentialStore;
}

function requireScript(input: NodeExecutionInput): WorkflowScript {
  if (!input.workflowScript) {
    throw new Error('Agent execution requires workflowScript on NodeExecutionInput');
  }
  return input.workflowScript;
}

function buildToolExecutor(): CompositeNodeExecutor {
  const registry = agentRegistry;
  if (!registry) {
    throw new Error('Agent registry not initialized');
  }
  return new CompositeNodeExecutor({
    registry,
    credentialStore: agentCredentialStore,
  });
}

async function resolveGeminiModel(
  script: WorkflowScript,
  chatModelNodeId: string,
  ctx: PluginContext
): Promise<ChatModelAdapter> {
  const modelNode = script.nodes.find((n) => n.id === chatModelNodeId);
  if (!modelNode) throw new Error(`Chat model node ${chatModelNodeId} not found`);

  const credentialRef = String(modelNode.config?.credentialRef ?? 'default');
  const credential = await ctx.credentials.getForPlugin('ai_model.gemini', credentialRef);
  const apiKey = String(credential?.data?.apiKey ?? process.env.GEMINI_API_KEY ?? '');
  if (!apiKey) {
    if (process.env.FLOWFORGE_AGENT_STUB === '1') {
      return new StubChatModel([{ text: 'Stub agent response.' }]);
    }
    throw new Error('Gemini API key not configured. Add it in Credentials or set GEMINI_API_KEY.');
  }

  return new GeminiChatModel({
    apiKey,
    host: String(credential?.data?.host ?? process.env.GEMINI_API_HOST ?? '').trim() || undefined,
    model: String(modelNode.config?.model ?? 'gemini-2.5-flash'),
    temperature: typeof modelNode.config?.temperature === 'number' ? modelNode.config.temperature : 0.2,
  });
}

export const aiAgentToolsHandler: PluginHandler = async (input, ctx) => {
  try {
    const script = requireScript(input);
    const registry = agentRegistry;
    if (!registry) {
      return {
        status: 'error',
        error: { code: 'AGENT_NOT_CONFIGURED', message: 'Agent registry not initialized', retryable: false },
      };
    }

    const config = (input.config ?? {}) as AgentRunConfig;
    const toolExecutor = buildToolExecutor();

    const result = await runToolsAgent({
      script,
      agentNodeId: input.nodeId,
      tenantId: input.tenantId,
      runId: input.runId,
      config,
      inputContext: input.inputContext,
      upstreamOutputs: input.upstreamOutputs,
      deps: {
        registry,
        toolExecutor,
        memoryStore: sharedMemoryStore,
        callLogStore: sharedCallLogStore,
        resolveChatModel: async ({ script, chatModelNodeId }) =>
          resolveGeminiModel(script, chatModelNodeId, ctx),
      },
    });

    return {
      status: 'success',
      output: {
        text: result.text,
        sessionId: result.sessionId,
        toolCalls: result.toolCalls,
        iterations: result.iterations,
      },
    };
  } catch (err) {
    return {
      status: 'error',
      error: {
        code: 'AGENT_EXECUTION_FAILED',
        message: err instanceof Error ? err.message : String(err),
        retryable: false,
      },
    };
  }
};

export const aiModelGeminiHandler: PluginHandler = async (input) => ({
  status: 'success',
  output: {
    provider: 'gemini',
    model: String(input.config?.model ?? 'gemini-2.5-flash'),
    configured: true,
  },
});

export const aiMemoryWindowHandler: PluginHandler = async (input) => ({
  status: 'success',
  output: {
    windowSize: Number(input.config?.windowSize ?? 10),
  },
});

export { sharedMemoryStore };

import { Agent, type AgentTool } from '@earendil-works/pi-agent-core';
import { Type, type AssistantMessage, type Model } from '@earendil-works/pi-ai';
import {
  streamSimple,
  type OpenAICompletionsOptions,
} from '@earendil-works/pi-ai/api/openai-completions';
import {
  agentHostRuntimeExecuteRequestSchema,
  type AgentHostRuntimeExecuteRequest,
} from '@narrativeos/contracts/internal';

import { assertAllowedProvider, resolveProviderApiKey } from './provider-policy';

type ExecutePayload = AgentHostRuntimeExecuteRequest['payload'];

export interface PiAgentRunResult {
  readonly output: Readonly<Record<string, unknown>>;
  readonly stopReason: 'aborted' | 'completed';
}

export type PiAgentFailureCode =
  | 'MODEL_OUTPUT_TRUNCATED'
  | 'MODEL_TOOL_NOT_CALLED'
  | 'PROVIDER_STREAM_ERROR'
  | 'TOOL_ARGUMENTS_REJECTED'
  | 'UNCLASSIFIED_AGENT_FAILURE';

export class PiAgentRunError extends Error {
  public constructor(
    public readonly code: PiAgentFailureCode,
    public readonly diagnostic?: string,
  ) {
    super(code);
    this.name = 'PiAgentRunError';
  }
}

export function getPiAgentFailureCode(error: unknown): PiAgentFailureCode {
  return error instanceof PiAgentRunError ? error.code : 'UNCLASSIFIED_AGENT_FAILURE';
}

export function getPiAgentFailureDiagnostic(error: unknown): string | undefined {
  return error instanceof PiAgentRunError ? error.diagnostic : undefined;
}

export class PiAgentRunner {
  readonly #activeAgents = new Map<string, Agent>();

  public constructor(private readonly providerFetch?: typeof globalThis.fetch) {}

  public async execute(payloadInput: ExecutePayload): Promise<PiAgentRunResult> {
    const payload = agentHostRuntimeExecuteRequestSchema.shape.payload.parse(payloadInput);
    assertAllowedProvider(payload.model);
    if (this.#activeAgents.has(payload.runId)) {
      throw new Error('The requested agent run is already active.');
    }

    let output: Readonly<Record<string, unknown>> | undefined;
    const parameters = Type.Unsafe<Readonly<Record<string, unknown>>>(
      payload.outputTool.parameters,
    );
    const completionTool: AgentTool<typeof parameters, Readonly<Record<string, unknown>>> = {
      description: payload.outputTool.description,
      execute: async (_toolCallId, params) => {
        output = params;
        return {
          content: [{ text: 'Structured candidate captured for review.', type: 'text' }],
          details: params,
          terminate: true,
        };
      },
      executionMode: 'sequential',
      label: payload.outputTool.label,
      name: payload.outputTool.name,
      parameters,
    };
    const model = createProviderModel(payload);
    const agent = new Agent({
      initialState: {
        model,
        systemPrompt: payload.systemPrompt,
        tools: [completionTool],
      },
      maxRetryDelayMs: 2_000,
      streamFn: (selectedModel, context, options) => {
        const providerOptions: OpenAICompletionsOptions = {
          ...options,
          apiKey: resolveProviderApiKey(payload.model),
          ...(this.providerFetch === undefined ? {} : { fetch: this.providerFetch }),
          toolChoice: {
            function: { name: payload.outputTool.name },
            type: 'function',
          },
        };
        return streamSimple(selectedModel as Model<'openai-completions'>, context, providerOptions);
      },
      toolExecution: 'sequential',
    });
    this.#activeAgents.set(payload.runId, agent);

    try {
      await agent.prompt(payload.userPrompt);
      if (agent.state.errorMessage !== undefined) {
        throw new PiAgentRunError('PROVIDER_STREAM_ERROR');
      }
      if (output === undefined) {
        if (agent.signal?.aborted === true) {
          return { output: {}, stopReason: 'aborted' };
        }
        throw classifyMissingOutput(agent.state.messages);
      }
      return { output, stopReason: 'completed' };
    } finally {
      this.#activeAgents.delete(payload.runId);
    }
  }

  public cancel(runId: string): boolean {
    const agent = this.#activeAgents.get(runId);
    agent?.abort();
    return agent !== undefined;
  }

  public close(): void {
    for (const agent of this.#activeAgents.values()) agent.abort();
    this.#activeAgents.clear();
  }
}

function classifyMissingOutput(messages: readonly unknown[]): PiAgentRunError {
  const hasRejectedToolCall = messages.some(
    (message) =>
      typeof message === 'object' &&
      message !== null &&
      'role' in message &&
      message.role === 'assistant' &&
      'content' in message &&
      Array.isArray(message.content) &&
      message.content.some(
        (item) =>
          typeof item === 'object' && item !== null && 'type' in item && item.type === 'toolCall',
      ),
  );
  if (hasRejectedToolCall) {
    return new PiAgentRunError(
      'TOOL_ARGUMENTS_REJECTED',
      extractToolValidationDiagnostic(messages),
    );
  }
  const assistant = [...messages]
    .reverse()
    .find(
      (message): message is AssistantMessage =>
        typeof message === 'object' &&
        message !== null &&
        'role' in message &&
        message.role === 'assistant',
    );
  if (assistant?.stopReason === 'length') return new PiAgentRunError('MODEL_OUTPUT_TRUNCATED');
  return new PiAgentRunError('MODEL_TOOL_NOT_CALLED');
}

function extractToolValidationDiagnostic(messages: readonly unknown[]): string | undefined {
  for (const message of [...messages].reverse()) {
    if (
      typeof message !== 'object' ||
      message === null ||
      !('role' in message) ||
      message.role !== 'toolResult' ||
      !('isError' in message) ||
      message.isError !== true ||
      !('content' in message) ||
      !Array.isArray(message.content)
    ) {
      continue;
    }
    const text = message.content
      .filter(
        (item): item is { readonly text: string; readonly type: 'text' } =>
          typeof item === 'object' &&
          item !== null &&
          'type' in item &&
          item.type === 'text' &&
          'text' in item &&
          typeof item.text === 'string',
      )
      .map((item) => item.text)
      .join('\n');
    const validation = text.match(
      /Validation failed for tool "[^"]+":\n([\s\S]*?)\n\nReceived arguments:/,
    )?.[1];
    if (validation !== undefined) {
      const received = text.match(/\n\nReceived arguments:\n([\s\S]+)$/)?.[1];
      let shape: string | undefined;
      if (received !== undefined) {
        try {
          shape = summarizeJsonShape(JSON.parse(received) as unknown);
        } catch {
          shape = 'unparseable-json';
        }
      }
      return `${validation.trim()}${shape === undefined ? '' : `\n  - received shape: ${shape}`}`.slice(
        0,
        2_000,
      );
    }
  }
  return undefined;
}

function summarizeJsonShape(value: unknown, depth = 0): string {
  if (depth >= 5) return '…';
  if (Array.isArray(value)) {
    return `[length=${value.length}${value.length === 0 ? '' : `; item=${summarizeJsonShape(value[0], depth + 1)}`}]`;
  }
  if (typeof value !== 'object' || value === null) return value === null ? 'null' : typeof value;
  return `{${Object.entries(value)
    .map(([key, item]) => `${key}:${summarizeJsonShape(item, depth + 1)}`)
    .join(',')}}`;
}

function createProviderModel(payload: ExecutePayload): Model<'openai-completions'> {
  return {
    api: 'openai-completions',
    baseUrl: payload.model.baseUrl,
    compat: {
      maxTokensField: 'max_tokens',
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
      supportsStore: false,
      supportsStrictMode: false,
      supportsUsageInStreaming: false,
      thinkingFormat: payload.model.providerId === 'deepseek' ? 'deepseek' : 'openai',
    },
    contextWindow: 32_768,
    cost: { cacheRead: 0, cacheWrite: 0, input: 0, output: 0 },
    id: payload.model.id,
    input: ['text'],
    maxTokens: 8_192,
    name: payload.model.id,
    provider: payload.model.providerId,
    reasoning: payload.model.providerId === 'deepseek',
  };
}

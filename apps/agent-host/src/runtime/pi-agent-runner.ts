import { Agent, type AgentTool } from '@earendil-works/pi-agent-core';
import { Type, type Model } from '@earendil-works/pi-ai';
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
        return streamSimple(
          selectedModel as Model<'openai-completions'>,
          context,
          providerOptions,
        );
      },
      toolExecution: 'sequential',
    });
    this.#activeAgents.set(payload.runId, agent);

    try {
      await agent.prompt(payload.userPrompt);
      if (agent.state.errorMessage !== undefined) {
        throw new Error(agent.state.errorMessage);
      }
      if (output === undefined) {
        if (agent.signal?.aborted === true) {
          return { output: {}, stopReason: 'aborted' };
        }
        throw new Error('The model completed without submitting a structured candidate.');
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
    },
    contextWindow: 32_768,
    cost: { cacheRead: 0, cacheWrite: 0, input: 0, output: 0 },
    id: payload.model.id,
    input: ['text'],
    maxTokens: 4_096,
    name: payload.model.id,
    provider: payload.model.providerId,
    reasoning: false,
  };
}

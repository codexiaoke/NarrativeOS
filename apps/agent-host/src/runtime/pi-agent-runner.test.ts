import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { DEEPSEEK_API_BASE_URL } from '@narrativeos/contracts';

import { PiAgentRunner } from './pi-agent-runner';

describe('PiAgentRunner', () => {
  let server: Server | undefined;

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      if (server === undefined) {
        resolve();
        return;
      }
      server.close((error) => (error === undefined ? resolve() : reject(error)));
    });
    server = undefined;
  });

  it('captures a structured candidate through the real Pi Agent Core tool loop', async () => {
    const candidate = {
      logline: '一名失忆航海家必须在风暴前找回被隐藏的航线。',
      rationale: '强化倒计时与角色主动选择，同时不改写既有故事事实。',
      themeDirection: '记忆与责任',
      title: '逆风归航',
    };
    let receivedPath: string | undefined;
    server = createServer((request, response) => {
      receivedPath = request.url;
      request.resume();
      request.once('end', () => {
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          connection: 'keep-alive',
        });
        response.write(
          event({
            choices: [
              {
                delta: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      function: {
                        arguments: JSON.stringify(candidate),
                        name: 'submit_story_core_candidate',
                      },
                      id: 'call-story-candidate',
                      index: 0,
                      type: 'function',
                    },
                  ],
                },
                finish_reason: null,
                index: 0,
              },
            ],
            created: 1,
            id: 'chatcmpl-story-agent-test',
            model: 'fake-story-model',
            object: 'chat.completion.chunk',
          }),
        );
        response.write(
          event({
            choices: [{ delta: {}, finish_reason: 'tool_calls', index: 0 }],
            created: 1,
            id: 'chatcmpl-story-agent-test',
            model: 'fake-story-model',
            object: 'chat.completion.chunk',
          }),
        );
        response.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const runner = new PiAgentRunner();

    const result = await runner.execute({
      model: {
        authentication: { kind: 'none' },
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        id: 'fake-story-model',
        providerId: 'loopback_openai',
      },
      outputTool: {
        description: 'Submit one story core candidate.',
        label: 'Submit story core candidate',
        name: 'submit_story_core_candidate',
        parameters: {
          additionalProperties: false,
          properties: {
            logline: { type: 'string' },
            rationale: { type: 'string' },
            themeDirection: { type: 'string' },
            title: { type: 'string' },
          },
          required: ['title', 'logline', 'themeDirection', 'rationale'],
          type: 'object',
        },
      },
      runId: randomUUID(),
      systemPrompt: 'You are a story architect. Submit a structured candidate.',
      userPrompt: 'Strengthen the story conflict.',
    });

    expect(receivedPath).toBe('/v1/chat/completions');
    expect(result).toEqual({ output: candidate, stopReason: 'completed' });
    runner.close();
  });

  it('lets Pi repair an invalid Episode delta within the same bounded run', async () => {
    const candidate = {
      changeSet: {
        episodeContractUpserts: [
          {
            episodeContractId: 'temporary-episode-2',
            episodeNumber: 2,
            sceneContractIds: [],
            title: '返航记录',
          },
        ],
        targetEpisodeCount: 8,
      },
      proposalKind: 'episode_expansion',
      stageId: 'plot_structure',
    };
    let requestCount = 0;
    const providerFetch: typeof globalThis.fetch = async () => {
      requestCount += 1;
      const output = requestCount === 1 ? { rationale: '错误地只提交了解释。' } : candidate;
      return new Response(
        `${event({
          choices: [
            {
              delta: {
                role: 'assistant',
                tool_calls: [
                  {
                    function: {
                      arguments: JSON.stringify(output),
                      name: 'submit_episode_delta',
                    },
                    id: `call-episode-${requestCount}`,
                    index: 0,
                    type: 'function',
                  },
                ],
              },
              finish_reason: null,
              index: 0,
            },
          ],
          created: requestCount,
          id: `chatcmpl-episode-${requestCount}`,
          model: 'fake-story-model',
          object: 'chat.completion.chunk',
        })}${event({
          choices: [{ delta: {}, finish_reason: 'tool_calls', index: 0 }],
          created: requestCount,
          id: `chatcmpl-episode-${requestCount}`,
          model: 'fake-story-model',
          object: 'chat.completion.chunk',
        })}data: [DONE]\n\n`,
        { headers: { 'content-type': 'text/event-stream' }, status: 200 },
      );
    };
    const runner = new PiAgentRunner(providerFetch);

    const result = await runner.execute({
      model: {
        authentication: { kind: 'none' },
        baseUrl: 'http://127.0.0.1:11434/v1',
        id: 'fake-story-model',
        providerId: 'loopback_openai',
      },
      outputTool: {
        description: 'Submit one bounded Episode delta.',
        label: 'Submit Episode delta',
        name: 'submit_episode_delta',
        parameters: {
          additionalProperties: false,
          properties: {
            changeSet: {
              additionalProperties: false,
              properties: {
                episodeContractUpserts: { type: 'array' },
                targetEpisodeCount: { type: 'integer' },
              },
              required: ['episodeContractUpserts', 'targetEpisodeCount'],
              type: 'object',
            },
            proposalKind: { const: 'episode_expansion', type: 'string' },
            stageId: { const: 'plot_structure', type: 'string' },
          },
          required: ['changeSet', 'proposalKind', 'stageId'],
          type: 'object',
        },
      },
      runId: randomUUID(),
      systemPrompt: 'Return one bounded Episode delta and repair validation errors.',
      userPrompt: 'Expand the work from one Episode to eight Episodes.',
    });

    expect(requestCount).toBe(2);
    expect(result).toEqual({ output: candidate, stopReason: 'completed' });
  });

  it('sends a DeepSeek credential only as the Provider authorization header', async () => {
    const candidate = {
      logline: '一名失忆航海家必须在风暴前找回被隐藏的航线。',
      rationale: '强化倒计时与角色主动选择，同时不改写既有故事事实。',
      themeDirection: '记忆与责任',
      title: '逆风归航',
    };
    const providerFetch: typeof globalThis.fetch = async (input, init) => {
      expect(String(input)).toBe(`${DEEPSEEK_API_BASE_URL}/chat/completions`);
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer sk-private-test-value');
      expect(String(init?.body)).not.toContain('sk-private-test-value');
      expect(JSON.parse(String(init?.body))).toMatchObject({
        max_tokens: 8_192,
        thinking: { type: 'disabled' },
        tool_choice: {
          function: { name: 'submit_story_core_candidate' },
          type: 'function',
        },
      });
      return new Response(
        `${event({
          choices: [
            {
              delta: {
                role: 'assistant',
                tool_calls: [
                  {
                    function: {
                      arguments: JSON.stringify(candidate),
                      name: 'submit_story_core_candidate',
                    },
                    id: 'call-deepseek-story-candidate',
                    index: 0,
                    type: 'function',
                  },
                ],
              },
              finish_reason: null,
              index: 0,
            },
          ],
          created: 1,
          id: 'chatcmpl-deepseek-story-agent-test',
          model: 'deepseek-v4-flash',
          object: 'chat.completion.chunk',
        })}${event({
          choices: [{ delta: {}, finish_reason: 'tool_calls', index: 0 }],
          created: 1,
          id: 'chatcmpl-deepseek-story-agent-test',
          model: 'deepseek-v4-flash',
          object: 'chat.completion.chunk',
        })}data: [DONE]\n\n`,
        { headers: { 'content-type': 'text/event-stream' }, status: 200 },
      );
    };
    const runner = new PiAgentRunner(providerFetch);
    const result = await runner.execute({
      model: {
        authentication: { apiKey: 'sk-private-test-value', kind: 'api_key' },
        baseUrl: DEEPSEEK_API_BASE_URL,
        id: 'deepseek-v4-flash',
        providerId: 'deepseek',
      },
      outputTool: {
        description: 'Submit one story core candidate.',
        label: 'Submit story core candidate',
        name: 'submit_story_core_candidate',
        parameters: {
          additionalProperties: false,
          properties: {
            logline: { type: 'string' },
            rationale: { type: 'string' },
            themeDirection: { type: 'string' },
            title: { type: 'string' },
          },
          required: ['title', 'logline', 'themeDirection', 'rationale'],
          type: 'object',
        },
      },
      runId: randomUUID(),
      systemPrompt: 'You are a story architect. Submit a structured candidate.',
      userPrompt: 'Strengthen the story conflict.',
    });
    expect(result).toEqual({ output: candidate, stopReason: 'completed' });
  });

  it('classifies a truncated provider response without logging generated content', async () => {
    server = createServer((request, response) => {
      request.resume();
      request.once('end', () => {
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          connection: 'keep-alive',
        });
        response.write(
          event({
            choices: [
              {
                delta: { content: '{"title":"unfinished', role: 'assistant' },
                finish_reason: 'length',
                index: 0,
              },
            ],
            created: 1,
            id: 'chatcmpl-truncated-agent-test',
            model: 'fake-story-model',
            object: 'chat.completion.chunk',
          }),
        );
        response.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const runner = new PiAgentRunner();

    await expect(
      runner.execute({
        model: {
          authentication: { kind: 'none' },
          baseUrl: `http://127.0.0.1:${address.port}/v1`,
          id: 'fake-story-model',
          providerId: 'loopback_openai',
        },
        outputTool: {
          description: 'Submit one story candidate.',
          label: 'Submit story candidate',
          name: 'submit_story_candidate',
          parameters: {
            additionalProperties: false,
            properties: { title: { type: 'string' } },
            required: ['title'],
            type: 'object',
          },
        },
        runId: randomUUID(),
        systemPrompt: 'Submit a structured candidate.',
        userPrompt: 'Create the candidate.',
      }),
    ).rejects.toMatchObject({ code: 'MODEL_OUTPUT_TRUNCATED' });
  });

  it('preserves a rejected tool-call diagnosis when the repair turn later truncates', async () => {
    let requestCount = 0;
    server = createServer((request, response) => {
      request.resume();
      request.once('end', () => {
        requestCount += 1;
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          connection: 'keep-alive',
        });
        response.write(
          requestCount === 1
            ? event({
                choices: [
                  {
                    delta: {
                      role: 'assistant',
                      tool_calls: [
                        {
                          function: {
                            arguments: '{}',
                            name: 'submit_story_candidate',
                          },
                          id: 'call-invalid-story-candidate',
                          index: 0,
                          type: 'function',
                        },
                      ],
                    },
                    finish_reason: null,
                    index: 0,
                  },
                ],
                created: 1,
                id: 'chatcmpl-invalid-agent-test',
                model: 'fake-story-model',
                object: 'chat.completion.chunk',
              }) +
                event({
                  choices: [{ delta: {}, finish_reason: 'tool_calls', index: 0 }],
                  created: 1,
                  id: 'chatcmpl-invalid-agent-test',
                  model: 'fake-story-model',
                  object: 'chat.completion.chunk',
                })
            : event({
                choices: [
                  {
                    delta: { content: '{"title":"unfinished', role: 'assistant' },
                    finish_reason: 'length',
                    index: 0,
                  },
                ],
                created: 2,
                id: 'chatcmpl-repair-truncated-agent-test',
                model: 'fake-story-model',
                object: 'chat.completion.chunk',
              }),
        );
        response.end('data: [DONE]\n\n');
      });
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const runner = new PiAgentRunner();

    await expect(
      runner.execute({
        model: {
          authentication: { kind: 'none' },
          baseUrl: `http://127.0.0.1:${address.port}/v1`,
          id: 'fake-story-model',
          providerId: 'loopback_openai',
        },
        outputTool: {
          description: 'Submit one story candidate.',
          label: 'Submit story candidate',
          name: 'submit_story_candidate',
          parameters: {
            additionalProperties: false,
            properties: { title: { type: 'string' } },
            required: ['title'],
            type: 'object',
          },
        },
        runId: randomUUID(),
        systemPrompt: 'Submit a structured candidate.',
        userPrompt: 'Create the candidate.',
      }),
    ).rejects.toMatchObject({
      code: 'TOOL_ARGUMENTS_REJECTED',
      diagnostic: expect.stringContaining('title'),
    });
    expect(requestCount).toBe(2);
  });
});

function event(value: unknown): string {
  return `data: ${JSON.stringify(value)}\n\n`;
}

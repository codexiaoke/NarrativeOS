import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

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
      model: { baseUrl: `http://127.0.0.1:${address.port}/v1`, id: 'fake-story-model' },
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
});

function event(value: unknown): string {
  return `data: ${JSON.stringify(value)}\n\n`;
}

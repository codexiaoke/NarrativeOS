import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

import { DshRuntimeAdapter, narrativeCallableToolName } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import type { TextModelSettings } from '@narrativeos/contracts';

import type { NarrativeToolGateway } from './narrative-tool-gateway';

/** Real shipped DSH + real MCP transport, with a local deterministic model and test kernel. */
export async function smokeShippedDshToolCatalog(gateway: NarrativeToolGateway, projectId: string) {
  const root = await mkdtemp(join(tmpdir(), 'nos-dsh-catalog-'));
  let requests = 0;
  let error: unknown;
  let callableName = '';
  const events: RuntimeEvent[] = [];
  const server = createServer((request, response) => {
    void (async () => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const names: string[] = body.tools.map(
          (tool: { function: { name: string } }) => tool.function.name,
        );
        const step = (requests++ % 5) - 1;
        let call: { name: string; arguments: Record<string, unknown> } | undefined;
        if (step === -1) {
          // The fake model falsely stops before doing the requested work.
        } else if (step === 0) {
          // Deliverable tools are ready, while another authorized domain stays deferred.
          assert(names.includes(narrativeCallableToolName('characters.update_character')));
          assert(names.includes(narrativeCallableToolName('tool.describe')));
          assert(!names.includes(narrativeCallableToolName('story.set_fields')));
          call = {
            name: narrativeCallableToolName('tool.load'),
            arguments: { domains: ['story'] },
          };
        } else if (step === 1) {
          const activation = JSON.parse(
            body.messages.findLast((message: { role: string }) => message.role === 'tool').content,
          );
          for (const tool of activation.callableTools)
            assert(names.includes(tool.callableName), `catalog has not refreshed: ${tool.name}`);
          assert(names.includes(narrativeCallableToolName('story.set_fields')));
          callableName = activation.callableTools.find(
            (tool: { name: string }) => tool.name === 'characters.update_character',
          ).callableName;
          call = {
            name: narrativeCallableToolName('tool.describe'),
            arguments: { toolName: 'characters.update_character' },
          };
        } else if (step === 2) {
          const contract = JSON.parse(
            body.messages.findLast((message: { role: string }) => message.role === 'tool').content,
          );
          assert.equal(contract.callableName, callableName);
          const listed = body.tools.find(
            (tool: { function: { name: string } }) => tool.function.name === callableName,
          );
          assert.deepEqual(contract.inputSchema.properties, listed.function.parameters.properties);
          assert(contract.inputSchema.properties.speechStyle);
          assert(!contract.inputSchema.properties.changes);
          assert(!contract.inputSchema.properties.appearance);
          call = {
            name: callableName,
            arguments: {
              characterKey: 'daughter',
              changeKey: `smoke-${requests}`,
              instruction: '调整说话风格',
              speechStyle: '说话简短直接',
            },
          };
        } else if (step === 3) {
          const saved = body.messages.findLast(
            (message: { role: string }) => message.role === 'tool',
          ).content;
          assert(!saved.startsWith('Error:'), saved);
          assert(saved.includes('characterCount'), saved);
        }
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const send = (delta: unknown, finish_reason: string | null) =>
          response.write(
            `data: ${JSON.stringify({ id: `chatcmpl-${requests}`, object: 'chat.completion.chunk', created: 0, model: 'catalog-test', choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
          );
        if (call) {
          send(
            {
              role: 'assistant',
              tool_calls: [
                {
                  index: 0,
                  id: `call-${requests}`,
                  type: 'function',
                  function: { name: call.name, arguments: JSON.stringify(call.arguments) },
                },
              ],
            },
            null,
          );
          send({}, 'tool_calls');
        } else {
          send(
            {
              role: 'assistant',
              content: step === -1 ? '并未保存却提前声称完成。' : '说话风格已保存。',
            },
            null,
          );
          send({}, 'stop');
        }
        response.end('data: [DONE]\n\n');
      } catch (caught) {
        error = caught;
        response.writeHead(400, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: { message: String(caught) } }));
      }
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const settings: TextModelSettings = {
    profiles: [
      {
        authentication: {
          kind: 'api-key',
          credentialRef: 'nos.credential.ai-provider.loopback-openai',
        },
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        displayName: '目录验证',
        id: 'loopback-openai',
        maxImageBytes: 1024,
        models: [
          {
            contextWindow: 200_000,
            description: '本地目录验证',
            id: 'catalog-test',
            input: ['text'],
            maxOutputTokens: 8192,
            name: '目录验证',
            reasoningEfforts: ['off'],
          },
        ],
        protocol: 'openai-completions',
        requestTimeoutMs: 15_000,
        source: 'custom',
      },
    ],
    revision: 1,
    selection: { modelId: 'catalog-test', providerId: 'loopback-openai', reasoningEffort: 'off' },
    updatedAt: '2026-09-05T00:00:00.000Z',
  };
  const runtime = new DshRuntimeAdapter({
    taskPlanner: {
      async plan({ text }) {
        return {
          objective: text,
          mode: 'edit',
          deliverable: 'characters',
          writeDomains: ['characters', 'story'],
          authorizationQuote: text,
          continuesPrevious: false,
          constraints: [],
        };
      },
    },
    credentialResolver: { resolve: async () => 'local-test-only' },
    dataRoot: join(root, 'data'),
    workspaceRoot: root,
    resourceRoot: resolve('resources/dsh'),
    sourceRoot: root,
    modelConfigurationProvider: { get: async () => settings },
    environment: {
      PATH: process.env.PATH,
      NARRATIVEOS_DSH_RUNTIME_EXECUTABLE: resolve(
        'resources/dsh/bin/darwin-arm64/deepseek-harness-sdk-runtime-macos-arm64',
      ),
    },
    toolBindingProvider: gateway,
  });
  runtime.onEvent((event) => events.push(event));
  try {
    const session = runtime.startSession('catalog-smoke', projectId);
    for (let turn = 0; turn < 2; turn++) {
      const accepted = await runtime.sendMessage(session, '请修改女儿的说话风格为简短直接');
      const deadline = Date.now() + 25_000;
      while (
        !events.some(
          (event) =>
            'runId' in event &&
            event.runId === accepted.runId &&
            ['run.completed', 'run.failed'].includes(event.type),
        )
      ) {
        if (error) throw error;
        assert(Date.now() < deadline, 'DSH catalog smoke timed out');
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (error) throw error;
      const failed = events.find(
        (event) =>
          'runId' in event && event.runId === accepted.runId && event.type === 'run.failed',
      );
      assert(!failed, JSON.stringify(failed));
    }
    await runtime.close();
    assert.equal(requests, 10, 'each task should recover once inside its original turn');
    assert.equal(
      (await runtime.loadStoredSession(session)).turns.length,
      2,
      'plugin recovery must not become an extra user turn',
    );
    assert(
      !events.some(
        (event) => event.type === 'message.completed' && event.text === '并未保存却提前声称完成。',
      ),
    );
    assert(!events.some((event) => event.type === 'tool.completed' && event.failed));
    return { modelRequests: requests, completedTurns: 2 };
  } finally {
    await runtime.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { force: true, recursive: true });
  }
}

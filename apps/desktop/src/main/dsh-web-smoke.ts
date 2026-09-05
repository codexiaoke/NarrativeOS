import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

import { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import type { TextModelSettings } from '@narrativeos/contracts';

/** Executes native web tools through the shipped runtime and verifies live/replayed source metadata. */
export async function smokeShippedDshWeb(
  resourceRoot: string,
  webAccess: { url: string; authorization: string },
) {
  const root = await mkdtemp(join(tmpdir(), 'nos-dsh-catalog-'));
  let requests = 0;
  let error: unknown;
  const events: RuntimeEvent[] = [];
  const server = createServer((request, response) => {
    if (request.method !== 'POST') {
      response.writeHead(405).end();
      return;
    }
    void (async () => {
      try {
        let raw = '';
        for await (const chunk of request) raw += String(chunk);
        const body = JSON.parse(raw);
        if (request.url === '/mcp') {
          if (body.id === undefined) {
            response.writeHead(202).end();
            return;
          }
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result:
                body.method === 'initialize'
                  ? {
                      protocolVersion: '2025-06-18',
                      capabilities: { tools: {} },
                      serverInfo: { name: 'empty-test', version: '1' },
                    }
                  : { tools: [] },
            }),
          );
          return;
        }
        const names: string[] = body.tools.map(
          (tool: { function: { name: string } }) => tool.function.name,
        );
        const step = requests++;
        assert(names.includes('web_search'), 'native web_search missing');
        assert(names.includes('web_fetch'), 'native web_fetch missing');
        let call: { name: string; arguments: Record<string, unknown> } | undefined;
        if (step === 0)
          call = { name: 'web_search', arguments: { queries: ['SearXNG official documentation'] } };
        else if (step === 1) {
          const result = body.messages.findLast(
            (item: { role: string }) => item.role === 'tool',
          ).content;
          assert(result.includes('Sources:'), result);
          assert(!result.startsWith('Error:'), result);
          call = { name: 'web_fetch', arguments: { url: 'https://example.com' } };
        } else {
          const result = body.messages.findLast(
            (item: { role: string }) => item.role === 'tool',
          ).content;
          assert(result.includes('Example Domain'), result);
          assert(!result.startsWith('Error:'), result);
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
          send({ role: 'assistant', content: '已检索并读取网页。' }, null);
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
    // This smoke tests shipped transport, schemas and search rendering. Real
    // language interpretation is exercised separately by the MiMo intent suite.
    taskPlanner: {
      plan: async ({ text }) => ({
        objective: text,
        mode: 'answer',
        deliverable: 'answer',
        writeDomains: [],
        authorizationQuote: '',
        continuesPrevious: false,
        constraints: [],
      }),
    },
    credentialResolver: { resolve: async () => 'local-test-only' },
    dataRoot: join(root, 'data'),
    workspaceRoot: root,
    resourceRoot,
    sourceRoot: root,
    modelConfigurationProvider: { get: async () => settings },
    webAccess,
    toolBindingProvider: {
      issue: () => ({
        url: `http://127.0.0.1:${address.port}/mcp`,
        authorization: 'Bearer ' + 'a'.repeat(32),
        expiresAt: Date.now() + 120000,
        release() {},
      }),
      issueAgent: () => {
        throw new Error('No creative subagents expected for web research');
      },
    },
    environment: { PATH: process.env.PATH },
  });
  runtime.onEvent((event) => events.push(event));
  try {
    const session = runtime.startSession('native-web-smoke');
    const accepted = await runtime.sendMessage(
      session,
      '请联网查找 SearXNG 文档并读取 https://example.com，只查询资料。',
    );
    const deadline = Date.now() + 60000;
    while (
      !events.some(
        (event) =>
          'runId' in event &&
          event.runId === accepted.runId &&
          ['run.completed', 'run.failed'].includes(event.type),
      )
    ) {
      if (error) throw error;
      assert(Date.now() < deadline, 'DSH web smoke timed out');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (error) throw error;
    assert.equal(
      requests,
      3,
      JSON.stringify(events.filter((event) => event.type === 'run.failed')),
    );
    const results = events.filter((event) => event.type === 'tool.completed');
    assert.equal(results.length, 2);
    assert(
      results.every((event) => !event.failed),
      JSON.stringify(results),
    );
    assert.equal(results[0]?.web?.kind, 'search');
    assert.equal(results[1]?.web?.kind, 'fetch');
    const replayDeadline = Date.now() + 5000;
    let replay: Extract<RuntimeEvent, { type: 'tool.completed' }>[] = [];
    // DSH emits completion before its JSONL append queue has flushed the final records.
    while (replay.length < results.length) {
      if (
        (await runtime.listStoredSessions()).sessions.some((item) => item.sessionId === session)
      ) {
        const stored = await runtime.loadStoredSession(session);
        replay = stored.turns
          .flatMap((turn) => turn.events)
          .filter((event) => event.type === 'tool.completed');
      }
      assert(Date.now() < replayDeadline, 'Web source metadata did not finish persisting');
      if (replay.length < results.length) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.deepEqual(
      replay.map((event) => event.web),
      results.map((event) => event.web),
    );
    return { modelRequests: requests, sourceCards: results.length };
  } finally {
    await runtime.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { force: true, recursive: true });
  }
}

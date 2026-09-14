import { createServer } from 'node:http';
import { expect, test } from 'vitest';

import { apply, askThroughNarrativeOs } from '../../../resources/dsh/plugins/user-questions.mjs';

test('bridges a native DSH user question through the NarrativeOS capability', async () => {
  let received: { authorization?: string; body?: unknown; path?: string } = {};
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    request.on('end', () => {
      received = {
        ...(request.headers.authorization === undefined
          ? {}
          : { authorization: request.headers.authorization }),
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
        ...(request.url === undefined ? {} : { path: request.url }),
      };
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ answers: [{ id: 'ending', selected: ['父女和解'] }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Missing test address.');
  try {
    await expect(
      askThroughNarrativeOs(
        {
          questions: [
            {
              id: 'ending',
              question: '你希望父女最后怎样？',
              options: [{ label: '父女和解' }, { label: '留有遗憾' }],
            },
          ],
        },
        {
          NARRATIVEOS_KERNEL_TOOL_URL: `http://127.0.0.1:${String(address.port)}/mcp`,
          NARRATIVEOS_KERNEL_TOOL_AUTHORIZATION: 'Bearer question-test',
        },
      ),
    ).resolves.toEqual({ answers: [{ id: 'ending', selected: ['父女和解'] }] });
    expect(received).toMatchObject({
      authorization: 'Bearer question-test',
      path: '/user-questions',
      body: {
        questions: [{ id: 'ending', question: '你希望父女最后怎样？' }],
      },
    });
    expect((received.body as { requestId: string }).requestId).toMatch(/^[0-9a-f-]{36}$/u);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test('registers the NarrativeOS provider on the DSH waterfall', () => {
  const on = (event: string, handler: unknown) => ({ event, handler });
  const context = { on };
  expect(() => apply(context)).not.toThrow();
});

test('rejects a closed question request instead of returning an invalid answer to DSH', async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: 'The question was cancelled.' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Missing test address.');
  try {
    await expect(
      askThroughNarrativeOs(
        { questions: [{ id: 'ending', question: '你希望父女最后怎样？' }] },
        {
          NARRATIVEOS_KERNEL_TOOL_URL: `http://127.0.0.1:${String(address.port)}/mcp`,
          NARRATIVEOS_KERNEL_TOOL_AUTHORIZATION: 'Bearer question-test',
        },
      ),
    ).rejects.toThrow('The question was cancelled.');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

import { createServer } from 'node:http';
import path from 'node:path';
import { expect, test } from 'vitest';
import { smokeShippedDshWeb } from './dsh-web-smoke';

test('the shipped DSH exposes native web tools without a creative skill and restores source cards', async () => {
  const server = createServer((request, response) => {
    if (request.headers.authorization !== 'Bearer local-test') {
      response.writeHead(403).end();
      return;
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(
      JSON.stringify(
        request.url === '/search'
          ? {
              sources: [
                { url: 'https://docs.searxng.org', title: 'SearXNG 文档', snippet: '开发文档' },
              ],
              truncated: false,
            }
          : {
              url: 'https://example.com',
              statusCode: 200,
              body: { kind: 'html', content: '<h1>Example Domain</h1>' },
              truncated: false,
            },
      ),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  try {
    expect(
      await smokeShippedDshWeb(path.resolve('resources/dsh'), {
        url: `http://127.0.0.1:${address.port}`,
        authorization: 'Bearer local-test',
      }),
    ).toEqual({ modelRequests: 3, sourceCards: 2 });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 90000);

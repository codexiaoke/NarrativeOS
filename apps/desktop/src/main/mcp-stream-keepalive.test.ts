import { createServer, get, type ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { keepMcpToolStreamAlive } from './mcp-stream-keepalive';

async function slowStream(keepalive: boolean) {
  let outgoing: ServerResponse | undefined;
  const server = createServer((_request, response) => {
    outgoing = response;
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.flushHeaders();
    if (keepalive) keepMcpToolStreamAlive(response, 20);
    const finish = setTimeout(() => {
      response.end('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\n\n');
    }, 350);
    response.once('close', () => clearTimeout(finish));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test HTTP port.');
  try {
    return await new Promise<string>((resolve, reject) => {
      const request = get(`http://127.0.0.1:${address.port}`, { agent: false }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => resolve(body));
        response.on('error', reject);
      });
      request.on('error', reject);
      // Real socket inactivity, separate from the MCP operation's total budget.
      request.setTimeout(100, () => request.destroy(new Error('HTTP response idle timeout')));
    });
  } finally {
    outgoing?.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('MCP SSE keepalive', () => {
  it('keeps a slow result alive beyond the HTTP idle timeout without extra JSON-RPC messages', async () => {
    await expect(slowStream(false)).rejects.toThrow();
    const body = await slowStream(true);
    expect(body).toContain(': keepalive\n\n');
    const messages = body.split('\n\n').filter((frame) => frame.startsWith('event: message'));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('"result":{}');
  });
});

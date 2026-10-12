import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Capability } from '@narrativeos/core/capabilities';
import type { ExecutionContext } from '@narrativeos/core/application';
import { connectedCapabilities } from './connected-capabilities.js';
import { createMcpServer } from './create-mcp-server.js';
import { continuationQueueCompatibility } from './continuation-queue-compatibility.js';

export function registerMcpHttp(app: FastifyInstance, capabilities: readonly Capability[], contextFor: (request: FastifyRequest) => ExecutionContext) {
  app.post('/mcp', async (request, reply) => {
    const format = request.headers['x-narrativeos-read-format'];
    const readable = format === 'compact-v1' || format === 'compact-v2' ? capabilities : connectedCapabilities(capabilities);
    const selected = format === 'compact-v2' ? readable : continuationQueueCompatibility(readable);
    const server = createMcpServer(selected, contextFor(request));
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    // SDK 1.30 transport callback accessors use explicit undefined; its own Transport interface uses optional properties.
    await server.connect(transport as unknown as Transport);
    reply.hijack();
    reply.raw.once('close', () => { void server.close(); });
    try { await transport.handleRequest(request.raw, reply.raw, request.body); }
    catch {
      if (!reply.raw.headersSent) { reply.raw.writeHead(500, { 'content-type': 'application/json' }); reply.raw.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'MCP 请求暂时无法完成。' } })); }
      await server.close();
    }
  });
  for (const method of ['GET', 'DELETE'] as const) app.route({ method, url: '/mcp', handler: async (_request, reply) => {
    return reply.code(405).header('allow', 'POST').send({ jsonrpc: '2.0', id: null, error: { code: -32000, message: '当前服务使用无会话 HTTP 请求。' } });
  } });
}

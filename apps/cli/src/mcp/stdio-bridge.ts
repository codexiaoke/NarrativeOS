import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { runtimePaths, readPrivateJson } from '@narrativeos/adapters/files';
import { IdentitySchema, MAX_REQUEST_BYTES } from '@narrativeos/contracts/runtime';
import { startInstance } from '../runtime/instance.js';
import type { McpProfile } from '@narrativeos/contracts/guidance';
export async function runStdioBridge(root: string, clientName: 'codex' | 'workbuddy', profile: McpProfile = clientName === 'workbuddy' ? 'creation' : 'full') {
  const state = await startInstance(root);
  const identity = await readPrivateJson(runtimePaths(root).identity, IdentitySchema);
  const remote = new Client({ name: `narrativeos-${clientName}-bridge`, version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(state.address + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${identity.clientTokens[clientName]}`, 'x-narrativeos-read-format': 'compact-v3', 'x-narrativeos-profile': profile } } });
  await remote.connect(transport as unknown as Transport);
  const server = new Server({ name: 'NarrativeOS', version: '0.1.0' }, { capabilities: { tools: {} }, instructions: remote.getInstructions() ?? '' });
  server.setRequestHandler(ListToolsRequestSchema, request => remote.listTools(request.params));
  server.setRequestHandler(CallToolRequestSchema, request => remote.callTool(request.params));
  const stdio = new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: MAX_REQUEST_BYTES });
  let closed = false;
  const close = async () => { if (closed) return; closed = true; await server.close(); await remote.close(); };
  process.stdin.once('end', () => { void close(); });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void close(); });
  await server.connect(stdio);
}

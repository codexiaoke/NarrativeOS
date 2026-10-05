import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema, McpError, ErrorCode, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { BusinessError } from '@narrativeos/contracts/common';
import { visibleCapabilities, type Capability } from '@narrativeos/core/capabilities';
import type { ExecutionContext } from '@narrativeos/core/application';

export function createMcpServer(capabilities: readonly Capability[], context: ExecutionContext) {
  // Low-level SDK registration preserves the canonical TypeBox JSON Schemas without a second Zod contract.
  const server = new Server({ name: 'NarrativeOS', version: '0.1.0' }, {
    capabilities: { tools: {} },
    instructions: '与用户渐进共创，每次推进一个明确步骤。复用已确定方向，主动调研需要查证的事实。NarrativeOS 存储作品和判断；创作由宿主模型完成。工具成功不表示用户已确认后续全部流程。',
  });
  const available = visibleCapabilities(capabilities, context);
  server.setRequestHandler(ListToolsRequestSchema, async request => {
    if (request.params?.cursor) throw new McpError(ErrorCode.InvalidParams, '无效分页游标。');
    return { tools: available.map(item => ({ name: item.name, description: item.description,
      inputSchema: item.inputSchema as Tool['inputSchema'], outputSchema: item.outputSchema as Tool['outputSchema'],
      annotations: { readOnlyHint: item.readOnly, destructiveHint: false, idempotentHint: item.idempotent, openWorldHint: item.external },
    })) };
  });
  server.setRequestHandler(CallToolRequestSchema, async request => {
    const capability = available.find(item => item.name === request.params.name);
    if (!capability) throw new McpError(ErrorCode.InvalidParams, '该工具不存在或当前连接没有访问权限。');
    try {
      const output = await capability.invoke(request.params.arguments ?? {}, context);
      if (capability.readBinary) {
        const binary = await capability.readBinary(request.params.arguments ?? {}, context, output);
        const contents = (Array.isArray(binary) ? binary : [binary]).map(item => ({ type: item.mimeType.startsWith('audio/') ? 'audio' as const : 'image' as const, data: Buffer.from(item.bytes).toString('base64'), mimeType: item.mimeType }));
        return { content: [...contents,
          { type: 'text' as const, text: JSON.stringify(output) }], structuredContent: output };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(output) }], structuredContent: output };
    } catch (error) {
      const detail = error instanceof BusinessError ? error.detail : { code: 'INTERNAL_ERROR', message: '操作暂时无法完成，请稍后重试。', retryable: true };
      const output = { error: detail };
      return { content: [{ type: 'text' as const, text: JSON.stringify(output) }], isError: true };
    }
  });
  return server;
}

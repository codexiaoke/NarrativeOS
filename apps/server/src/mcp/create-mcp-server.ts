import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema, McpError, ErrorCode, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { BusinessError } from '@narrativeos/contracts/common';
import { visibleCapabilities, inCapabilityProfile, type Capability } from '@narrativeos/core/capabilities';
import type { GuidanceHint, GuidanceTopic } from '@narrativeos/contracts/guidance';
import type { ExecutionContext } from '@narrativeos/core/application';

export function createMcpServer(capabilities: readonly Capability[], context: ExecutionContext) {
  const profile = context.capabilityProfile ?? 'full';
  const hints: Record<string, GuidanceTopic> = { project_overview: 'overview', project_open: 'start', context_read: 'script', script_outline_read: 'script',
    production_read: 'shots', asset_context_read: 'assets', studio_read: 'assets', content_delete_preview: 'recycle', recycle_bin_read: 'recycle' };
  // Low-level SDK registration preserves the canonical TypeBox JSON Schemas without a second Zod contract.
  const server = new Server({ name: 'NarrativeOS', version: '0.1.0' }, {
    capabilities: { tools: {} },
    instructions: `NarrativeOS 当前使用 ${profile === 'creation' ? '固定常用' : '完整'}工具集合。处理作品任务先通过 narrativeos_guide 读取对应指导：继续作品/查看现状 overview，剧本 script，分镜 shots，素材 assets，删除和恢复 recycle，视频 video，审读 review；新方向用 start。只看现状时先 project_list 定位，直接 project_overview 后简短回复，不默认拉完整正文、分镜和历史制作数据，也不需先 project_open。已有准确作品引用可直接概览；多个作品无法确定时给候选，不从本地记忆猜。任务改变时自动选新的 topic，已经读过的同任务指导可复用。专业指导由 MCP 直接返回，不需要用户手动指定或安装某个专业技能。创作由客户端当前模型完成；重要方向按用户授权讨论决定，复用已确认内容。工具成功仅表示相应业务动作完成。`,
  });
  const available = visibleCapabilities(capabilities, context).filter(item => inCapabilityProfile(item.name, profile));
  server.setRequestHandler(ListToolsRequestSchema, async request => {
    if (request.params?.cursor) throw new McpError(ErrorCode.InvalidParams, '无效分页游标。');
    return { tools: available.map(item => ({ name: item.name, description: item.description,
      inputSchema: item.inputSchema as Tool['inputSchema'], outputSchema: item.outputSchema as Tool['outputSchema'],
      annotations: { readOnlyHint: item.readOnly, destructiveHint: item.destructive ?? false, idempotentHint: item.idempotent, openWorldHint: item.external },
    })) };
  });
  server.setRequestHandler(CallToolRequestSchema, async request => {
    const capability = available.find(item => item.name === request.params.name);
    if (!capability) throw new McpError(ErrorCode.InvalidParams, '该工具不存在或当前连接没有访问权限。');
    try {
      const output = await capability.invoke(request.params.arguments ?? {}, context);
      const topic = hints[capability.name];
      const guidance = topic && available.some(item => item.name === 'narrativeos_guide') ? [{ type: 'text' as const,
        text: JSON.stringify({ guidance: { tool: 'narrativeos_guide', topic,
          message: '本次读取提供正式内容，尚不代表已读取方法指导。若本轮涉及此主题且尚未加载，请自动读取对应指导；根据用户实际任务选择主题，已经读过可复用。用户不必指定技能。' } satisfies GuidanceHint }) }] : [];
      if (capability.readBinary) {
        const binary = await capability.readBinary(request.params.arguments ?? {}, context, output);
        const contents = (Array.isArray(binary) ? binary : [binary]).map(item => ({ type: item.mimeType.startsWith('audio/') ? 'audio' as const : 'image' as const, data: Buffer.from(item.bytes).toString('base64'), mimeType: item.mimeType }));
        return { content: [...contents,
          { type: 'text' as const, text: JSON.stringify(output) }, ...guidance], structuredContent: output };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(output) }, ...guidance], structuredContent: output };
    } catch (error) {
      const detail = error instanceof BusinessError ? error.detail : { code: 'INTERNAL_ERROR', message: '操作暂时无法完成，请稍后重试。', retryable: true };
      const output = { error: detail };
      return { content: [{ type: 'text' as const, text: JSON.stringify(output) }], isError: true };
    }
  });
  return server;
}

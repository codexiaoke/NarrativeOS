import { createHash } from 'node:crypto';

/** Match DSH mcp-client's publicToolName contract, not a model-generated alias. */
export function narrativeCallableToolName(rawName: string): string {
  const joined = `mcp__narrativeos__${rawName}`;
  const normalized = joined.replace(/[^A-Za-z0-9_-]/gu, '_');
  if (normalized === joined && normalized.length <= 64) return normalized;
  const hash = createHash('sha256').update(`narrativeos\0${rawName}`).digest('hex').slice(0, 12);
  return `${normalized.slice(0, 51)}_${hash}`;
}

export const NARRATIVE_TOOL_DISCOVERY_PROMPT =
  `当前工具契约：技能和历史中的点号名称只是领域名称，不是 DSH 调用名。激活入口是 ${narrativeCallableToolName('skill.activate')}；参数查询入口是 ${narrativeCallableToolName('tool.describe')}。` +
  '激活结果的 callableTools 给出本轮准确的 callableName，直接复制使用，不计算或猜测后缀。需要参数时调用查询入口，toolName 填领域名称；返回的 inputSchema 就是该工具当前公开参数。查询不会读取作品、激活技能或修改数据。' +
  '每条真实用户消息会重置技能范围；历史里的自动纠错消息（包括“不要重新激活技能”）只对产生它的旧回合有效。旧调用名和旧参数结构一律不能覆盖本轮工具契约。unknown tool 表示尚未执行业务操作，不能当作保存校验失败，不要原样重试或换后缀；按本轮目录查明工具后再调用。';

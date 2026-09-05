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
  `当前任务的可用 MCP 工具已由宿主加载：每个工具都有准确调用名、用途和完整参数 schema。直接从实际工具定义选择，不需要先激活技能。技能里的点号名称只是业务说明；需要定位参数时可调用 ${narrativeCallableToolName('tool.describe')}，toolName 填业务名称。` +
  '历史工具名称、猜测的别名和旧参数不能覆盖当前定义。禁止手写、拼接或猜测 MCP 后缀。unknown tool 表示操作尚未执行，应查询当前目录，不能换后缀重试。技能加载只提供工作方法，不改变当前目录或任务范围。';

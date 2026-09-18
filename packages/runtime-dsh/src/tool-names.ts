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
  `当前交付领域的 MCP 工具已由宿主加载，每个工具都有准确调用名、用途和完整参数 schema。需要补齐其他领域时，先调用 ${narrativeCallableToolName('tool.load')}，domains 选择 story、characters、storyline、screenplay、project、character_visual、production（地点/道具/单场状态制作设计、导演、镜头、文字分镜）或 media_generation（真实媒体生成），再从实际新加载的定义调用；加载不扩大当前任务授权。不要为了写剧本预先加载所有领域。技能里的点号名称只是业务说明；需要定位参数时可调用 ${narrativeCallableToolName('tool.describe')}，toolName 填业务名称。` +
  '每个用户回合都会建立新的任务工具目录；历史消息里调用过的动态工具名不表示本回合仍可用，即使上一轮刚用过，也必须以当前 tools 为准，缺少时先用 tool.load 加载，不能先复用旧调用名。当前 tools 中已经提供完整定义的工具直接调用，不要先用 tool.describe 重复查询。仅当所需定义尚未出现或确有参数歧义时查询。历史工具名称、猜测的别名和旧参数不能覆盖当前定义。禁止手写、拼接或猜测 MCP 后缀。unknown tool 表示操作尚未执行，应查询当前目录，不能换后缀重试。技能加载只提供工作方法，不改变当前目录或任务范围。';

export function toolNameMatches(actual: string, expected: string): boolean {
  const namespaced = `mcp__narrativeos__${expected}`;
  const transportName = `mcp__narrativeos__${expected.replaceAll('.', '_')}`;
  return (
    actual === narrativeCallableToolName(expected) ||
    actual === expected ||
    actual === namespaced ||
    actual.startsWith(`${namespaced}_`) ||
    actual === transportName ||
    actual.startsWith(`${transportName}_`)
  );
}

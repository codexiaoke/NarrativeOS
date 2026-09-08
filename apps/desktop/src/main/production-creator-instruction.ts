import type { RuntimeTaskRecord } from '@narrativeos/runtime-contracts';

import { ProjectAgentToolError } from './project-agent-query-service';

const MAX_INSTRUCTION_CHARACTERS = 4_000;

/** Carry the host-owned request through delegation without replacing it with a paraphrase. */
export function productionCreatorInstruction(
  task: RuntimeTaskRecord | undefined,
  agentSuggestion: string,
): string {
  if (task === undefined) {
    if (!agentSuggestion.trim())
      throw new ProjectAgentToolError('VALIDATION_ERROR', '缺少本次用户制作要求，未启动任务。');
    return agentSuggestion;
  }
  const creatorRequest =
    task.intent.continuesPrevious && task.authorizationSource.length > 0
      ? task.authorizationSource
      : task.userMessage;
  const source = {
    creatorRequest,
    ...(creatorRequest === task.userMessage ? {} : { latestUserMessage: task.userMessage }),
  };
  const header =
    '以下用户原话由宿主保存，定义本次修改目标；最新原话优先于此前委托。正式正文与正式空间引用仍是事实依据。agentSuggestion 仅为主 Agent 的执行建议，不能用其中的新编号、时长或状态替换用户要求和正式事实。只处理当前阶段相关内容。\n';
  const original = header + JSON.stringify(source);
  if (original.length > MAX_INSTRUCTION_CHARACTERS)
    throw new ProjectAgentToolError(
      'PRODUCTION_INSTRUCTION_TOO_LONG',
      '用户原话超出单场制作请求容量，未启动任务、未截断要求。请按场拆分明确的用户任务后再委派，不能用概括替代保留限制。',
    );
  const withSuggestion =
    header + JSON.stringify({ ...source, ...(agentSuggestion.trim() ? { agentSuggestion } : {}) });
  // Optional execution advice may be omitted; authoritative source text may never be clipped.
  return withSuggestion.length <= MAX_INSTRUCTION_CHARACTERS ? withSuggestion : original;
}

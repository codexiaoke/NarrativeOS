import type { CreativeDecision, CreativeDecisionOption } from '@narrativeos/contracts';

export const DEFAULT_STORYLINE_INSTRUCTION =
  '基于已经确认的人物与世界，生成第一版完整故事线。每个事件写清目标、触发、行动、转折、结果、直接因果和造成的世界状态变化。';

export function createStorylineDecisionSelectionInstruction(
  decision: CreativeDecision,
  option: CreativeDecisionOption,
): string {
  return [
    `我选择故事线决策“${decision.question}”中的方案“${option.label}”。`,
    `选择说明：${option.description}`,
    `预期影响：${option.impact}`,
    '请保留未受影响的正式事件和候选内容，只生成实现该选择所需的最小故事线 Revision。',
  ].join('\n');
}

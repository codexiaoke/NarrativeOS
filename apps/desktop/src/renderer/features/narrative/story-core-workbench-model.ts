import type { CreativeDecision, CreativeDecisionOption } from '@narrativeos/contracts';

export type StoryCoreSection = 'decisions' | 'document' | 'history';

export function storyCoreSectionLabel(section: StoryCoreSection): string {
  return {
    decisions: '创作决策',
    document: '故事核心稿',
    history: '版本历史',
  }[section];
}

export function createStoryCoreDecisionSelectionInstruction(
  decision: CreativeDecision,
  option: CreativeDecisionOption,
): string {
  return [
    `我选择故事核心决策“${decision.question}”中的方案“${option.label}”。`,
    `请按这个方向更新完整故事核心稿：${option.description}`,
    `预期影响：${option.impact}`,
    '将这项决策视为已经回答，保留其他未要求改变的内容，并返回新的完整故事核心候选。',
  ].join('\n');
}

export const DEFAULT_STORY_CORE_INSTRUCTION =
  '请根据已经确认的作品设定、故事分类和可用调研证据，生成第一版完整故事核心稿。主动补全前提、戏剧问题、主角驱动力、核心冲突、三层赌注、主题论证、故事引擎与情感承诺；遇到会明显改变方向的分叉，请同时生成可直接选择的决策选项。';

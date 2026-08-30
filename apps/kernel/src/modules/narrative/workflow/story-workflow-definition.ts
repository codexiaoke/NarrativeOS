import type { StoryWorkflowStageId } from '@narrativeos/contracts';

export interface StoryWorkflowStageDefinition {
  readonly description: string;
  readonly label: string;
  readonly stageId: StoryWorkflowStageId;
}

export const STORY_WORKFLOW_STAGE_DEFINITIONS: readonly StoryWorkflowStageDefinition[] = [
  {
    description: '确认创作模式、目标正典与本体基线，形成可追溯的创作约束。',
    label: '创作设定',
    stageId: 'creative_brief',
  },
  {
    description: '明确标题、核心命题、主题方向与一句话故事，建立故事北极星。',
    label: '故事核心',
    stageId: 'story_core',
  },
  {
    description: '建立角色、地点、组织、道具、规则及其正式关系。',
    label: '人物与世界',
    stageId: 'world_building',
  },
  {
    description: '用正式故事事件组织因果链、角色行动与世界时间。',
    label: '故事线',
    stageId: 'storyline',
  },
  {
    description: '锁定主副线、人物弧、戏剧承诺、高潮与解决方式。',
    label: '剧情结构',
    stageId: 'plot_structure',
  },
  {
    description: '把剧情结构拆成完整场景和场内节拍，为后续剧本写作提供清晰依据。',
    label: '场景规划',
    stageId: 'scene_planning',
  },
  {
    description: '检查世界事实、因果、人物弧、剧情承诺与场景覆盖。',
    label: '验证锁定',
    stageId: 'validation',
  },
  {
    description: '冻结故事输入基线，交给剧本工作台生成和编辑结构化剧本。',
    label: '剧本交接',
    stageId: 'script_handoff',
  },
] as const;

export function stageIndex(stageId: StoryWorkflowStageId): number {
  return STORY_WORKFLOW_STAGE_DEFINITIONS.findIndex((stage) => stage.stageId === stageId);
}

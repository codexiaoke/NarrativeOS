import type { StoryValidationFinding } from '@narrativeos/contracts';

export type StoryValidationFindingSource = Omit<StoryValidationFinding, 'remediation'>;

export function withStoryValidationRemediation(
  finding: StoryValidationFindingSource,
): StoryValidationFinding {
  const stageId = remediationStageFor(finding);
  const owner =
    finding.ownerId === null ? finding.ownerKind : `${finding.ownerKind}:${finding.ownerId}`;
  return {
    ...finding,
    remediation: {
      instruction: [
        `请修复验证 Finding ${finding.code}。`,
        `事实归属：${owner}。`,
        `确定性检查结果：${finding.message}`,
        ...(finding.code === 'PLOT_BASELINE_MISMATCH'
          ? [
              '请校核当前正式 PlotPlan 最近一个已有 SceneContract 及其现有 BeatContract 对当前 Story Baseline 的引用；若无需语义修改，使用它们的稳定 ID 原样 upsert，形成一个有界、显式、可追溯的重锁定 ChangeSet。',
            ]
          : []),
        `只提交解决这条 Finding 所需的最小${stageLabel(stageId)}候选。保留所有未受影响的正式内容，不扩大范围，不删除无法证明需要移除的事实，也不要假定候选已经被采用。`,
      ].join('\n'),
      stageId,
    },
  };
}

function remediationStageFor(
  finding: StoryValidationFindingSource,
): StoryValidationFinding['remediation']['stageId'] {
  if (finding.code === 'STORY_GRAPH_CONFLICT') return 'world_building';
  if (finding.code === 'EVENT_PARTICIPANT_MISSING') return 'storyline';
  if (finding.code === 'PLOT_BASELINE_MISMATCH') return 'scene_planning';
  if (finding.code === 'PLOT_MISSING_SCENES' || finding.code === 'PLOT_MISSING_BEATS')
    return 'scene_planning';
  if (finding.code === 'PLOT_DIAGNOSTIC' && finding.ownerKind === 'scene_contract')
    return 'scene_planning';
  return 'plot_structure';
}

function stageLabel(stageId: StoryValidationFinding['remediation']['stageId']): string {
  return {
    plot_structure: '剧情结构修订',
    scene_planning: '场景规划修订',
    storyline: '故事线修订',
    world_building: '人物与世界修订',
  }[stageId];
}

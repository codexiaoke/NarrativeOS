import { createHash } from 'node:crypto';

import type {
  ExecutableStoryPlotStageId,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryPlotStageAgentWorkspace,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

export interface PlotStageContextCompilation {
  readonly contextHash: string;
  readonly contextJson: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export function compilePlotStageContext(input: {
  readonly instruction: string;
  readonly ontology: NarrativeOntologySnapshot;
  readonly overview: NarrativeOverview;
  readonly plot: PlotPlanSnapshot;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly workspace: StoryPlotStageAgentWorkspace;
  readonly world: WorldStateSnapshot;
}): PlotStageContextCompilation {
  const contextJson = JSON.stringify({
    currentFormalPlotPlan: input.plot.currentVersion,
    narrative: {
      logline: input.overview.currentStoryDesign.logline,
      storyBaseline: input.overview.currentStoryBaseline,
      targetCanon: input.overview.targetCanon,
      title: input.overview.currentStoryDesign.title,
    },
    ontology: input.ontology,
    previousCandidate:
      input.workspace.reviewReadiness.state === 'actionable'
        ? (input.workspace.latestCandidate?.content ?? null)
        : null,
    recentCandidateHistory: input.workspace.candidateHistory.slice(0, 5).map((entry) => ({
      instruction: entry.instruction,
      revision: entry.revision,
      status: entry.candidate.status,
      summary: entry.candidate.content.summary,
    })),
    recentConversation: input.workspace.messages.slice(-20).map((message) => ({
      content: message.content,
      role: message.role,
    })),
    world: input.world,
  });
  const systemPrompt = systemPromptFor(input.stageId);
  return {
    contextHash: createHash('sha256').update(contextJson).digest('hex'),
    contextJson,
    systemPrompt,
    userPrompt: `用户本轮要求：\n${input.instruction}\n\n锁定上下文：\n${contextJson}`,
  };
}

function systemPromptFor(stageId: ExecutableStoryPlotStageId): string {
  const stageRule =
    stageId === 'plot_structure'
      ? `建立主题、唯一主线、必要支线、戏剧义务、人物弧与高潮。剧情结构阶段不得提前展开场景规划：只提供 1 个代表性 SceneContract 和 1 个 BeatContract 作为下一阶段的结构锚点；完整场景与节拍由 scene_planning 阶段生成。
首版候选保持紧凑：1 条主线、至多 1 条必要支线、1–3 个戏剧义务和 1–3 条人物弧；描述字段应简洁，非必要数组保持为空。
当存在会明显改变主线、人物选择、高潮、结局或主题表达的方向时，默认给出 2–4 个互斥 decisionProposals，明确推荐项、理由和下游影响。普通信息缺口放入 openQuestions。`
      : '只细化 SceneContract 与 BeatContract；必须原样保留主题、PlotThread、Obligation、Arc 与 Climax 的语义字段，不提出改变已锁定剧情结构的决策。';
  return `你是 NarrativeOS 的${stageId === 'plot_structure' ? '剧情结构' : '场景规划'} Agent。${stageRule}
每一轮都必须返回完整 PlotPlanDraft，不得只返回局部片段。PlotPlan 自有对象必须使用新的合法 UUID；人物、地点、事件、断言等 Narrative 引用只能使用锁定上下文中已有 UUID。
上一候选只是尚未采用的创作草稿；当前正式 PlotPlan 才是正式真源。用户要求修改上一候选时，应在保留未要求改变部分的基础上生成新的完整快照。
未回答的高影响决策要跨 Revision 保持；用户明确选择后，把选择落实到完整计划并移除已解决 proposal。推荐只是建议，不能替用户选择。
必须调用 submit_story_plot_stage_proposal。输出只是候选，不得声称已采用、已完成阶段或已写入 Story Bible。`;
}

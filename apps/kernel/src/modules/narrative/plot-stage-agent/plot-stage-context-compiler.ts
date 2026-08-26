import { createHash } from 'node:crypto';

import type {
  ExecutableStoryPlotStageId,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryPlotStageAgentMessage,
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
    currentFormalPlotPlan: projectPlotPlanContext(input.stageId, input.plot.currentVersion),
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
    recentConversation:
      input.stageId === 'scene_planning'
        ? []
        : projectCompletedPlotStageConversation(input.workspace.messages),
    world: projectWorldContext(input.stageId, input.world),
  });
  const systemPrompt = systemPromptFor(input.stageId);
  return {
    contextHash: createHash('sha256').update(contextJson).digest('hex'),
    contextJson,
    systemPrompt,
    userPrompt: `用户本轮要求：\n${input.instruction}\n\n锁定上下文：\n${contextJson}`,
  };
}

export function projectPlotPlanContext(
  stageId: ExecutableStoryPlotStageId,
  plan: PlotPlanSnapshot['currentVersion'],
): unknown {
  if (stageId === 'plot_structure' || plan === null) return plan;
  const orderedScenes = [...plan.sceneContracts].sort(
    (left, right) => left.discourseRange.startOrdinal - right.discourseRange.startOrdinal,
  );
  const recentSceneContracts = orderedScenes.slice(-3);
  const recentSceneIds = new Set(recentSceneContracts.map((scene) => scene.sceneContractId));
  const structure = { ...plan, beatContracts: undefined, sceneContracts: undefined };
  return {
    ...structure,
    priorSceneIndex: orderedScenes.slice(0, -3).map((scene) => ({
      discourseStartOrdinal: scene.discourseRange.startOrdinal,
      hook: scene.hook,
      sceneContractId: scene.sceneContractId,
      title: scene.title,
      worldStartOrdinal: scene.worldRange.startOrdinal,
    })),
    recentBeatContracts: plan.beatContracts.filter((beat) =>
      recentSceneIds.has(beat.sceneContractId),
    ),
    recentSceneContracts,
  };
}

export function projectWorldContext(
  _stageId: ExecutableStoryPlotStageId,
  world: WorldStateSnapshot,
): unknown {
  return {
    assertions: world.assertions.map((assertion) => {
      const base = {
        assertionId: assertion.assertionId,
        assertionKind: assertion.assertionKind,
        predicateDefinitionId: assertion.predicateDefinitionId,
        predicateKind: assertion.predicateKind,
        subject: assertion.subject,
        worldRange: assertion.worldRange,
      };
      return assertion.predicateKind === 'relation'
        ? { ...base, object: assertion.object }
        : { ...base, scalarValue: assertion.scalarValue };
    }),
    entities: world.entities.map((entity) => ({
      aliases: entity.aliases,
      description: entity.description,
      displayName: entity.displayName,
      entityTypeId: entity.entityTypeId,
      narrativeProfile: compactNarrativeProfile(entity.narrativeProfile),
      storyEntityId: entity.storyEntityId,
    })),
    events: world.events.map((event) => ({
      action: event.action,
      causalPredecessorEventIds: event.causalPredecessorEventIds,
      eventType: event.eventType,
      locationEntityId: event.locationEntityId,
      objective: event.objective,
      outcome: event.outcome,
      participants: event.participants,
      storyEventId: event.storyEventId,
      title: event.title,
      trigger: event.trigger,
      turn: event.turn,
      worldRange: event.worldRange,
    })),
    conflicts: world.conflicts,
  };
}

function compactNarrativeProfile(
  profile: WorldStateSnapshot['entities'][number]['narrativeProfile'],
): unknown {
  if (profile?.profileKind !== 'character') return profile;
  return { ...profile, appearance: undefined };
}

export function projectCompletedPlotStageConversation(
  messages: readonly StoryPlotStageAgentMessage[],
): ReadonlyArray<Pick<StoryPlotStageAgentMessage, 'content' | 'role'>> {
  const completedRunIds = new Set(
    messages.filter((message) => message.role === 'assistant').map((message) => message.runId),
  );
  return messages
    .filter((message) => completedRunIds.has(message.runId))
    .slice(-20)
    .map((message) => ({ content: message.content, role: message.role }));
}

function systemPromptFor(stageId: ExecutableStoryPlotStageId): string {
  const stageRule =
    stageId === 'plot_structure'
      ? `建立主题、唯一主线、必要支线、戏剧义务、人物弧与高潮。剧情结构阶段不得提前展开场景规划：只提供 1 个代表性 SceneContract 和 1 个 BeatContract 作为下一阶段的结构锚点；完整场景与节拍由 scene_planning 阶段生成。
上述 1 个 Scene/Beat 限制只适用于尚无正式 PlotPlan 的首版候选。修订已有正式 PlotPlan 时，必须完整保留所有未被用户要求改变的 SceneContract 与 BeatContract，不得把已有场景或节拍缩减为首版骨架。
首版候选保持紧凑：1 条主线、至多 1 条必要支线、1–3 个戏剧义务和 1–3 条人物弧；描述字段应简洁，非必要数组保持为空。
当存在会明显改变主线、人物选择、高潮、结局或主题表达的方向时，默认给出 2–4 个互斥 decisionProposals，明确推荐项、理由和下游影响。普通信息缺口放入 openQuestions。`
      : `只规划 SceneContract 与 BeatContract，不得重写主题、PlotThread、Obligation、Arc 或 Climax。每轮返回有界 Scene/Beat ChangeSet：通过 upsert 使用稳定 ID 新增或修改，通过 removed IDs 撤回；不要重复未变化的场景或节拍。上下文中的 priorSceneIndex 是较早场景的只读索引，recentSceneContracts/recentBeatContracts 是可直接续写或修改的最近窗口。
一个新 Scene 必须在同一 ChangeSet 中提供至少一个 Beat；同场 Beat 的 order 从 0 连续排列，previous/next 锚点必须与顺序一致。修改已有场景前先复用其稳定 ID；不得虚构人物、地点、事件、断言或 Proposition ID。
无论用户是否要求“完整规划”，每轮都严禁尝试展开整部作品或整集，只能 upsert 下一步 1 个 Scene 和总计最多 2 个 Beat，所有描述保持简洁。长篇必须通过后续独立 Run 继续；除非这一场确实已完成全作，否则 coverage.status 必须使用 in_progress 并明确 nextScope。没有不可替代的高影响分支时不要输出 decisionProposals，openQuestions 保持为空。
当场景选择会明显改变信息披露、人物行动、义务推进或场景转折时，给出 2–4 个互斥 decisionProposals；不得提出改变已锁定剧情结构的决策。`;
  return `你是 NarrativeOS 的${stageId === 'plot_structure' ? '剧情结构' : '场景规划'} Agent。${stageRule}
${stageId === 'plot_structure' ? '每一轮都必须返回完整 PlotPlanDraft，不得只返回局部片段。' : '每一轮只返回本轮 Scene/Beat ChangeSet，不得重复完整 PlotPlan。'} PlotPlan 自有新对象必须使用新的合法 UUID；人物、地点、事件、断言等 Narrative 引用只能使用锁定上下文中已有 UUID。
上一候选只是尚未采用的创作草稿；当前正式 PlotPlan 才是正式真源。${stageId === 'plot_structure' ? '用户要求修改上一候选时，应在保留未要求改变部分的基础上生成新的完整快照。' : '用户要求修改上一候选时，只重发受影响的 upsert/remove；未采用候选不会自动叠加到正式计划。'}
未回答的高影响决策要跨 Revision 保持；用户明确选择后，把选择落实到完整计划并移除已解决 proposal。推荐只是建议，不能替用户选择。
必须调用 submit_story_plot_stage_proposal。输出只是候选，不得声称已采用、已完成阶段或已写入 Story Bible。`;
}

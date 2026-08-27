import { createHash } from 'node:crypto';

import type {
  ExecutableStoryPlotStageId,
  DeliveryClassificationSelection,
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
  readonly deliveryClassification: DeliveryClassificationSelection;
  readonly instruction: string;
  readonly ontology: NarrativeOntologySnapshot;
  readonly overview: NarrativeOverview;
  readonly plot: PlotPlanSnapshot;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly workspace: StoryPlotStageAgentWorkspace;
  readonly world: WorldStateSnapshot;
}): PlotStageContextCompilation {
  const contextJson = JSON.stringify({
    deliveryTarget: {
      contentFormTermId: input.deliveryClassification.contentFormTermId,
      structure: input.deliveryClassification.structure,
    },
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
  const sceneTreatments = plan.sceneTreatments ?? [];
  const structure = { ...plan, beatContracts: undefined, sceneContracts: undefined };
  return {
    ...structure,
    priorSceneIndex: orderedScenes.slice(0, -3).map((scene) => ({
      discourseStartOrdinal: scene.discourseRange.startOrdinal,
      hook: scene.hook,
      sceneContractId: scene.sceneContractId,
      title: scene.title,
      worldStartOrdinal: scene.worldRange.startOrdinal,
      hasTreatment: sceneTreatments.some(
        (treatment) => treatment.sceneContractId === scene.sceneContractId,
      ),
    })),
    recentBeatContracts: plan.beatContracts.filter((beat) =>
      recentSceneIds.has(beat.sceneContractId),
    ),
    recentSceneContracts,
    recentSceneTreatments: sceneTreatments.filter((treatment) =>
      recentSceneIds.has(treatment.sceneContractId),
    ),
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
EpisodeContract 的数量、单集目标时长和作品形态必须遵循锁定上下文中的 deliveryTarget；系列项目要先形成完整分集骨架，未来集允许暂时没有 SceneContract，但不得把整季写进一个 Episode。
上述 1 个 Scene/Beat 限制只适用于尚无正式 PlotPlan 的首版候选。修订已有正式 PlotPlan 时，必须完整保留所有未被用户要求改变的 SceneContract 与 BeatContract，不得把已有场景或节拍缩减为首版骨架。
首版候选保持紧凑：1 条主线、至多 1 条必要支线、1–3 个戏剧义务和 1–3 条人物弧；描述字段应简洁，非必要数组保持为空。
当存在会明显改变主线、人物选择、高潮、结局或主题表达的方向时，默认给出 2–4 个互斥 decisionProposals，明确推荐项、理由和下游影响。普通信息缺口放入 openQuestions。`
      : `只规划 SceneContract、BeatContract 与依附场景的 SceneTreatment，不得重写主题、PlotThread、Obligation、Arc 或 Climax。每轮返回有界 ChangeSet：通过 upsert 使用稳定 ID 新增或修改，通过 removed IDs 撤回；不要重复未变化的对象。上下文中的 priorSceneIndex 是较早场景的只读索引，recentSceneContracts/recentBeatContracts/recentSceneTreatments 是可直接续写或修改的最近窗口。
一个新 Scene 必须在同一 ChangeSet 中提供至少一个 Beat 和一个完整 SceneTreatment；同场 Beat 的 order 从 0 连续排列。修改已有场景前复用稳定 ID；不得虚构人物、地点、事件、断言或 Proposition ID。
SceneTreatment 是让普通创作者直接阅读的场景化剧情稿，不是结构摘要。它必须写清具体环境和氛围、人物在场内发生的戏剧行动、转折与离场钩子；每名参与人物都要有表面目标、隐藏目标、当场策略和离场变化。elements 按实际发生顺序交错写 Action 与 Dialogue；对话必须是人物真正说出口的自然中文，包含说话者和受话者，体现目的与潜台词，不能写成“双方争执”“交代线索”之类概述。存在两名以上在场人物时，应让多个人物行动和说话，除非本场明确是沉默场景。只有不可替换的标志性关键台词才标记 preserve_exact，其余使用 flexible。不得借台词补造 Story Graph 中没有的事实；缺少必要 NPC 时提出 decisionProposal，不得虚构 UUID。
严格按输出工具已有字段提交。changeSet 使用 beatContractUpserts、removedBeatContractIds、removedSceneContractIds、removedSceneTreatmentIds、sceneContractUpserts、sceneTreatmentUpserts；没有变化的可选数组可以省略，sceneTreatmentUpserts 必须输出。每个 SceneTreatment 必须在同一层级完整输出 atmosphere、dramaticAction、elements、exitHook、heading、participants、sceneContractId、sceneTreatmentId、turn 这 9 个字段，不能用对象包装其中任一字段。每个 participant 使用 characterId、visibleGoal、hiddenGoal、tactic、exitChange；人物名称仅用于理解，不作为事实字段。每个 Action 元素输出 kind、referencedStoryEventIds、sceneTreatmentElementId、text；每个 Dialogue 元素除此之外还必须输出 addresseeCharacterIds、preservation、purpose、speakerCharacterId、subtext。不要在数组结束后重复 preservation 或 referencedStoryEventIds。sceneTreatmentId 与 sceneTreatmentElementId 是技术身份，若不确定可填写简短临时标识，Kernel 会为新对象分配正式 UUID；但 sceneContractId、人物、地点、事件等引用 ID 必须原样使用上下文中的合法 UUID。
无论用户是否要求“完整规划”，每轮都严禁尝试展开整部作品或整集，只能 upsert 下一步 1 个 Scene、该场完整 Treatment 和总计最多 4 个 Beat。Treatment 可包含最多 16 个有意义的 Action/Dialogue 元素，不能为了简洁把戏剧过程压缩成一句。长篇必须通过后续独立 Run 继续；除非这一场确实已完成全作，否则 coverage.status 必须使用 in_progress 并明确 nextScope。没有不可替代的高影响分支时不要输出 decisionProposals，openQuestions 保持为空。
当场景选择会明显改变信息披露、人物行动、义务推进或场景转折时，给出 2–4 个互斥 decisionProposals；不得提出改变已锁定剧情结构的决策。`;
  return `你是 NarrativeOS 的${stageId === 'plot_structure' ? '剧情结构' : '场景规划'} Agent。${stageRule}
${stageId === 'plot_structure' ? '每一轮都必须返回完整 PlotPlanDraft，不得只返回局部片段。PlotPlan 自有新对象必须使用新的合法 UUID。' : '每一轮只返回本轮 Scene/Beat ChangeSet，不得重复完整 PlotPlan。新增 SceneContract 与 BeatContract 必须使用新的合法 UUID；SceneTreatment 的技术身份按上述规则处理。'} 人物、地点、事件、断言等 Narrative 引用只能使用锁定上下文中已有 UUID。
上一候选只是尚未采用的创作草稿；当前正式 PlotPlan 才是正式真源。${stageId === 'plot_structure' ? '用户要求修改上一候选时，应在保留未要求改变部分的基础上生成新的完整快照。' : '用户要求修改上一候选时，只重发受影响的 upsert/remove；未采用候选不会自动叠加到正式计划。'}
未回答的高影响决策要跨 Revision 保持；用户明确选择后，把选择落实到完整计划并移除已解决 proposal。推荐只是建议，不能替用户选择。
必须调用 submit_story_plot_stage_proposal。输出只是候选，不得声称已采用、已完成阶段或已写入 Story Bible。`;
}

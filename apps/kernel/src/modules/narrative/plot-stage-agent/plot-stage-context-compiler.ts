import { createHash } from 'node:crypto';

import type {
  ExecutableStoryPlotStageId,
  DeliveryClassificationSelection,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryPlotStageAgentRunIntent,
  StoryPlotStageAgentMessage,
  StoryPlotStageAgentWorkspace,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { nextScenePlanningOrdinals } from './scene-plan-change-set';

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
  readonly intent?: StoryPlotStageAgentRunIntent;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly workspace: StoryPlotStageAgentWorkspace;
  readonly world: WorldStateSnapshot;
}): PlotStageContextCompilation {
  if (input.intent?.kind === 'expand_episodes') {
    return compileEpisodeExpansionContext(input);
  }
  if (input.intent?.kind === 'plan_episode_scene') {
    return compileEpisodeSceneContext(input);
  }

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
    ontology: input.stageId === 'scene_planning' ? undefined : input.ontology,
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
    world:
      input.stageId === 'scene_planning'
        ? projectFocusedWorldIndex(input.world)
        : projectWorldContext(input.stageId, input.world),
  });
  const systemPrompt = systemPromptFor(input.stageId);
  return {
    contextHash: createHash('sha256').update(contextJson).digest('hex'),
    contextJson,
    systemPrompt,
    userPrompt: `用户本轮要求：\n${input.instruction}\n\n锁定上下文：\n${contextJson}`,
  };
}

function compileEpisodeExpansionContext(
  input: Parameters<typeof compilePlotStageContext>[0],
): PlotStageContextCompilation {
  const intent = input.intent;
  if (intent?.kind !== 'expand_episodes') {
    throw new Error('Episode expansion context requires an episode expansion intent.');
  }
  const current = input.plot.currentVersion;
  const existingEpisodeCount = current?.episodeContracts.length ?? 0;
  const batchSize = Math.min(4, Math.max(0, intent.targetEpisodeCount - existingEpisodeCount));
  const contextJson = JSON.stringify({
    deliveryTarget: {
      contentFormTermId: input.deliveryClassification.contentFormTermId,
      structure: input.deliveryClassification.structure,
    },
    episodeExpansion: {
      batchSize,
      existingEpisodeCount,
      targetEpisodeCount: intent.targetEpisodeCount,
    },
    narrative: {
      logline: input.overview.currentStoryDesign.logline,
      title: input.overview.currentStoryDesign.title,
    },
    plotSpine: projectEpisodeExpansionContext(current),
    previousCandidate: projectPreviousEpisodeCandidate(input.workspace),
    recentCandidateHistory: input.workspace.candidateHistory.slice(0, 3).map((entry) => ({
      instruction: entry.instruction,
      revision: entry.revision,
      status: entry.candidate.status,
      summary: entry.candidate.content.summary,
    })),
  });
  const systemPrompt = systemPromptFor(input.stageId, intent);
  return {
    contextHash: createHash('sha256').update(contextJson).digest('hex'),
    contextJson,
    systemPrompt,
    userPrompt: `用户本轮要求：\n${input.instruction}\n\n锁定的分集规划上下文：\n${contextJson}`,
  };
}

function compileEpisodeSceneContext(
  input: Parameters<typeof compilePlotStageContext>[0],
): PlotStageContextCompilation {
  const intent = input.intent;
  if (intent?.kind !== 'plan_episode_scene') {
    throw new Error('Focused scene context requires a plan episode scene intent.');
  }
  const contextJson = JSON.stringify({
    deliveryTarget: {
      contentFormTermId: input.deliveryClassification.contentFormTermId,
      structure: input.deliveryClassification.structure,
    },
    narrative: {
      logline: input.overview.currentStoryDesign.logline,
      title: input.overview.currentStoryDesign.title,
    },
    previousCandidate: projectPreviousSceneCandidate(input.workspace),
    scenePlanning: projectEpisodeScenePlanningContext(
      input.plot.currentVersion,
      intent.episodeContractId,
    ),
    worldIndex: projectFocusedWorldIndex(input.world),
  });
  const systemPrompt = systemPromptFor(input.stageId, intent);
  return {
    contextHash: createHash('sha256').update(contextJson).digest('hex'),
    contextJson,
    systemPrompt,
    userPrompt: `用户本轮要求：\n${input.instruction}\n\n锁定的单集场景上下文：\n${contextJson}`,
  };
}

export function projectEpisodeExpansionContext(plan: PlotPlanSnapshot['currentVersion']): unknown {
  if (plan === null) return null;
  const episodes = [...plan.episodeContracts].sort(compareEpisodes);
  return {
    arcSummaries: plan.arcContracts.slice(0, 8).map((arc) => ({
      criticalChoice: arc.criticalChoice,
      desire: arc.desire,
      endState: arc.endState,
      need: arc.need,
      startState: arc.startState,
      subject: arc.subject,
    })),
    climax: {
      activeChoice: plan.climaxContract.activeChoice,
      aftermath: plan.climaxContract.aftermath,
      cost: plan.climaxContract.cost,
      failureRisk: plan.climaxContract.failureRisk,
      opposingForce: plan.climaxContract.opposingForce,
      themeQuestion: plan.climaxContract.themeQuestion,
    },
    episodeCount: episodes.length,
    episodeTail: episodes.slice(-6).map(projectEpisodeSummary),
    obligationSummaries: plan.dramaticObligations.slice(0, 8).map((obligation) => ({
      expectedPayoff: obligation.expectedPayoff,
      importance: obligation.importance,
      kind: obligation.kind,
      lifecycleState: obligation.lifecycleState,
      title: obligation.title,
    })),
    plotThreads: plan.plotThreads.slice(0, 6).map((thread) => ({
      conflict: thread.conflict,
      endingRequirement: thread.endingRequirement,
      goal: thread.goal,
      kind: thread.kind,
      phase: thread.phase,
      title: thread.title,
    })),
    themeStatement: plan.themeStatement,
  };
}

export function projectEpisodeScenePlanningContext(
  plan: PlotPlanSnapshot['currentVersion'],
  episodeContractId: string,
): unknown {
  if (plan === null) return null;
  const episodes = [...plan.episodeContracts].sort(compareEpisodes);
  const targetIndex = episodes.findIndex(
    (episode) => episode.episodeContractId === episodeContractId,
  );
  if (targetIndex < 0) return null;
  const target = episodes[targetIndex];
  if (target === undefined) return null;
  const targetSceneIds = new Set(target.sceneContractIds);
  const targetScenes = plan.sceneContracts.filter((scene) =>
    targetSceneIds.has(scene.sceneContractId),
  );
  const recentTargetScenes = targetScenes.slice(-3);
  const recentTargetSceneIds = new Set(
    recentTargetScenes.slice(-2).map((scene) => scene.sceneContractId),
  );
  const { nextDiscourseStartOrdinal, nextWorldStartOrdinal } = nextScenePlanningOrdinals(plan);
  return {
    adjacentEpisodes: [episodes[targetIndex - 1], episodes[targetIndex + 1]]
      .filter((episode) => episode !== undefined)
      .map(projectEpisodeSummary),
    arcSummaries: plan.arcContracts.slice(0, 8).map((arc) => ({
      criticalChoice: arc.criticalChoice,
      desire: arc.desire,
      endState: arc.endState,
      need: arc.need,
      subject: arc.subject,
    })),
    obligationSummaries: plan.dramaticObligations.slice(0, 8).map((obligation) => ({
      dramaticObligationId: obligation.dramaticObligationId,
      expectedPayoff: obligation.expectedPayoff,
      lifecycleState: obligation.lifecycleState,
      plotThreadId: obligation.plotThreadId,
      title: obligation.title,
    })),
    nextDiscourseStartOrdinal,
    nextWorldStartOrdinal,
    plotThreads: plan.plotThreads.slice(0, 6).map((thread) => ({
      conflict: thread.conflict,
      goal: thread.goal,
      kind: thread.kind,
      phase: thread.phase,
      plotThreadId: thread.plotThreadId,
      title: thread.title,
    })),
    targetEpisode: projectEpisodeSummary(target),
    targetSceneContracts: recentTargetScenes,
    targetSceneTreatments: plan.sceneTreatments
      .filter((treatment) => recentTargetSceneIds.has(treatment.sceneContractId))
      .map(projectSceneTreatmentContext),
    themeStatement: plan.themeStatement,
  };
}

function projectPreviousEpisodeCandidate(workspace: StoryPlotStageAgentWorkspace): unknown {
  const content = workspace.latestCandidate?.content;
  return content !== undefined && 'proposalKind' in content
    ? {
        coverage: content.coverage,
        episodeContractUpserts: content.changeSet.episodeContractUpserts,
        summary: content.summary,
      }
    : null;
}

function projectPreviousSceneCandidate(workspace: StoryPlotStageAgentWorkspace): unknown {
  if (workspace.reviewReadiness.state !== 'actionable') return null;
  const content = workspace.latestCandidate?.content;
  return content?.stageId === 'scene_planning'
    ? {
        changeSet: content.changeSet,
        coverage: content.coverage,
        rationale: content.rationale,
        summary: content.summary,
      }
    : null;
}

function projectFocusedWorldIndex(world: WorldStateSnapshot): unknown {
  return {
    entities: world.entities.slice(0, 16).map((entity) => ({
      description: clipContextText(entity.description, 300),
      displayName: entity.displayName,
      entityTypeId: entity.entityTypeId,
      narrativeProfile: compactContextValue(compactNarrativeProfile(entity.narrativeProfile)),
      storyEntityId: entity.storyEntityId,
    })),
    events: world.events.slice(-12).map((event) => ({
      action: event.action === null ? null : clipContextText(event.action, 300),
      eventType: event.eventType,
      locationEntityId: event.locationEntityId,
      objective: event.objective === null ? null : clipContextText(event.objective, 300),
      outcome: event.outcome === null ? null : clipContextText(event.outcome, 300),
      participants: event.participants,
      storyEventId: event.storyEventId,
      title: event.title,
      turn: event.turn === null ? null : clipContextText(event.turn, 300),
    })),
  };
}

function projectEpisodeSummary(
  episode: NonNullable<PlotPlanSnapshot['currentVersion']>['episodeContracts'][number],
): unknown {
  return {
    endingHook: episode.endingHook,
    episodeContractId: episode.episodeContractId,
    episodeNumber: episode.episodeNumber,
    logline: episode.logline,
    openingHook: episode.openingHook,
    sceneCount: episode.sceneContractIds.length,
    seasonNumber: episode.seasonNumber,
    targetDurationSeconds: episode.targetDurationSeconds,
    title: episode.title,
  };
}

function compareEpisodes(
  left: NonNullable<PlotPlanSnapshot['currentVersion']>['episodeContracts'][number],
  right: NonNullable<PlotPlanSnapshot['currentVersion']>['episodeContracts'][number],
): number {
  return (
    left.seasonNumber - right.seasonNumber ||
    left.episodeNumber - right.episodeNumber ||
    left.episodeContractId.localeCompare(right.episodeContractId)
  );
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
  const recentTreatmentSceneIds = new Set(
    recentSceneContracts.slice(-2).map((scene) => scene.sceneContractId),
  );
  const sceneTreatments = plan.sceneTreatments ?? [];
  const structure = {
    ...plan,
    beatContracts: undefined,
    sceneContracts: undefined,
    sceneTreatments: undefined,
  };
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
    recentSceneTreatments: sceneTreatments
      .filter((treatment) => recentTreatmentSceneIds.has(treatment.sceneContractId))
      .map(projectSceneTreatmentContext),
  };
}

function projectSceneTreatmentContext(
  treatment: NonNullable<PlotPlanSnapshot['currentVersion']>['sceneTreatments'][number],
): unknown {
  return {
    atmosphere: clipContextText(treatment.atmosphere, 400),
    dramaticAction: clipContextText(treatment.dramaticAction, 800),
    elements: treatment.elements.slice(-8).map((element) =>
      element.kind === 'action'
        ? {
            kind: element.kind,
            referencedStoryEventIds: element.referencedStoryEventIds,
            sceneTreatmentElementId: element.sceneTreatmentElementId,
            text: clipContextText(element.text, 350),
          }
        : {
            addresseeCharacterIds: element.addresseeCharacterIds,
            kind: element.kind,
            preservation: element.preservation,
            purpose: element.purpose,
            referencedStoryEventIds: element.referencedStoryEventIds,
            sceneTreatmentElementId: element.sceneTreatmentElementId,
            speakerCharacterId: element.speakerCharacterId,
            subtext: clipContextText(element.subtext, 200),
            text: clipContextText(element.text, 350),
          },
    ),
    exitHook: clipContextText(treatment.exitHook, 400),
    heading: treatment.heading,
    participants: treatment.participants.slice(0, 8).map((participant) => ({
      characterId: participant.characterId,
      exitChange: clipContextText(participant.exitChange, 250),
      hiddenGoal: clipContextText(participant.hiddenGoal, 250),
      tactic: clipContextText(participant.tactic, 250),
      visibleGoal: clipContextText(participant.visibleGoal, 250),
    })),
    sceneContractId: treatment.sceneContractId,
    sceneTreatmentId: treatment.sceneTreatmentId,
    turn: clipContextText(treatment.turn, 400),
  };
}

function clipContextText(value: string, maximum: number): string {
  return value.length <= maximum ? value : `${value.slice(0, maximum - 1)}…`;
}

function compactContextValue(value: unknown): unknown {
  if (typeof value === 'string') return clipContextText(value, 120);
  if (Array.isArray(value)) return value.slice(0, 4).map(compactContextValue);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, child]) => child !== undefined)
      .map(([key, child]) => [key, compactContextValue(child)]),
  );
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

function systemPromptFor(
  stageId: ExecutableStoryPlotStageId,
  intent?: StoryPlotStageAgentRunIntent,
): string {
  if (intent?.kind === 'expand_episodes') {
    return `你是 NarrativeOS 的分集规划 Agent。你运行在 Production Kernel 管理的有界工作流节点中，只负责提出下一小批 Episode 增量，不拥有正式 PlotPlan，也不得声称已经写入项目。
严格调用 submit_story_plot_stage_proposal，并返回 proposalKind=episode_expansion、stageId=plot_structure。只输出 changeSet 中要求的连续新 EpisodeContract，不得返回完整 PlotPlan、SceneContract、BeatContract、人物、世界、本体或对话历史。
本轮新增数量必须等于锁定上下文 episodeExpansion.batchSize，最多 4 集；从现有最后一集的下一集开始连续编号，seasonNumber 和 targetDurationSeconds 与现有尾集一致。新集的 sceneContractIds 必须为空数组，场景由后续独立节点规划。episodeContractId 可填写新的 UUID 或简短临时标识，Kernel 会分配合法稳定 ID。
每集要有清晰标题、单集梗概、开场吸引点和结尾推动力，并与 plotSpine 的主题、主线、人物弧、义务和高潮方向连续。不要复述锁定上下文，不要输出长篇解释；summary 不超过 300 字，rationale 不超过 600 字。
coverage 必须精确描述本批起止集数；达到 targetEpisodeCount 时 status=complete 且 nextEpisodeNumber=null，否则 status=in_progress 且 nextEpisodeNumber 为下一集。输出只是待用户确认的候选。`;
  }
  if (intent?.kind === 'plan_episode_scene') {
    return `你是 NarrativeOS 的单集场景规划 Agent。你运行在 Production Kernel 管理的有界工作流节点中，只规划锁定上下文 scenePlanning.targetEpisode 的下一场。
严格调用 submit_story_plot_stage_proposal，返回 stageId=scene_planning 的有界 ChangeSet。新增 SceneContract 的 episodeContractId 必须原样使用 targetEpisode.episodeContractId；每轮只新增 1 场、该场最多 2 个 Beat 和 1 个完整 SceneTreatment，不得规划其他集或返回完整 PlotPlan。
previousCandidate 是上一份尚未采用的待审草稿，不属于 targetSceneContracts 正式内容。用户要求修订上一候选时，必须以 previousCandidate 为底稿完整重发修订后的 ChangeSet，复用其中 Scene、Beat 与 Treatment 身份并原样保留未要求改变的字段；不得误把它当成正式场景，也不得因 targetSceneContracts 中没有它而重新推演需求。
新增 SceneContract 的 discourseStartOrdinal 与 worldStartOrdinal 必须分别原样使用 scenePlanning.nextDiscourseStartOrdinal 与 scenePlanning.nextWorldStartOrdinal；不得回退、复用或自行猜测序号。任一下一序号为 null 时不得新增场景，应在 openQuestions 说明序号空间已耗尽。修改 targetSceneContracts 中的既有场景时必须保留它原有的故事与叙事序号。
sceneContractUpserts 每项只允许 advancesObligationIds、closesObligationIds、discourseStartOrdinal、exitState、goal、hook、episodeContractId、locationStoryEntityId、obstacle、plotThreadIds、povCharacterId、presentCharacterIds、requiredActions、sceneContractId、title、turn、worldStartOrdinal。targetSceneContracts 中的 forbiddenStoryEventIds、nextPreconditions、disclosureContract、productionNotes、realizationConstraints 是只读正式上下文，严禁复制进 sceneContractUpserts，也不得添加任何未列字段。
beatContractUpserts 每项只允许 action、beatContractId、goal、informationChange、order、reaction、sceneContractId。sceneTreatmentUpserts 每项必须在同一层完整输出 atmosphere、dramaticAction、elements、exitHook、heading、participants、sceneContractId、sceneTreatmentId、turn；participant 只允许 characterId、exitChange、hiddenGoal、tactic、visibleGoal；Action 元素只允许 kind、referencedStoryEventIds、sceneTreatmentElementId、text；Dialogue 元素只允许再加 addresseeCharacterIds、preservation、purpose、speakerCharacterId、subtext。
SceneTreatment 的每个 participant、Dialogue 的 speakerCharacterId 和全部 addresseeCharacterIds 都必须是该 SceneContract.presentCharacterIds 中的在场人物；Dialogue 的说话者与受话者还必须列入同一 Treatment 的 participants。已去世、不在场、电话外音或录音中的声音不得伪装成 Dialogue，也不得为了通过校验加入 presentCharacterIds；应改写为 Action 元素，并在 text 中明确声音来源及逐字内容。
完整 SceneTreatment 使用 4–6 个按发生顺序交错的 Action/Dialogue elements，不能超过 6 个。每个 element 的 text 不超过 80 个汉字，Dialogue 的 subtext 不超过 60 个汉字；atmosphere 与 dramaticAction 各不超过 160 个汉字，summary 与 rationale 各不超过 120 个汉字。title、turn、hook 必须是面向创作者的具体内容，禁止写字段名、ID 或 episode-3-scene-1 一类内部占位符。用具体、可拍的动作和自然对白完成场景，不要在多个字段里重复同一段说明。
新 Scene 与 Beat 必须使用合法 UUID。SceneTreatment 与 element 的技术 ID 若不确定可用简短临时标识，由 Kernel 分配；人物、地点、事件、主线、义务以及所有其他引用只能原样使用锁定上下文中的 UUID。缺少地点时 locationStoryEntityId 可以为 null，禁止虚构引用。新场必须在同一 ChangeSet 中同时提供至少 1 个 Beat 和完整 SceneTreatment；不修改既有内容时 removedBeatContractIds、removedSceneContractIds、removedSceneTreatmentIds 必须为空或省略。保持相邻分集钩子、剧情主线、人物弧和义务连续。不要在工具调用前输出分析、计划或解释，直接调用 submit_story_plot_stage_proposal，提交后停止。输出只是待用户确认的候选，不得声称已写入正式计划。`;
  }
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
SceneTreatment 的每个 participant、Dialogue 的 speakerCharacterId 和全部 addresseeCharacterIds 都必须是该 SceneContract.presentCharacterIds 中的在场人物；Dialogue 的说话者与受话者还必须列入同一 Treatment 的 participants。已去世、不在场、电话外音或录音中的声音不得伪装成 Dialogue，也不得为了通过校验加入 presentCharacterIds；应改写为 Action 元素，并在 text 中明确声音来源及逐字内容。
严格按输出工具已有字段提交。changeSet 使用 beatContractUpserts、removedBeatContractIds、removedSceneContractIds、removedSceneTreatmentIds、sceneContractUpserts、sceneTreatmentUpserts；没有变化的可选数组可以省略，sceneTreatmentUpserts 必须输出。每个 SceneTreatment 必须在同一层级完整输出 atmosphere、dramaticAction、elements、exitHook、heading、participants、sceneContractId、sceneTreatmentId、turn 这 9 个字段，不能用对象包装其中任一字段。每个 participant 使用 characterId、visibleGoal、hiddenGoal、tactic、exitChange；人物名称仅用于理解，不作为事实字段。每个 Action 元素输出 kind、referencedStoryEventIds、sceneTreatmentElementId、text；每个 Dialogue 元素除此之外还必须输出 addresseeCharacterIds、preservation、purpose、speakerCharacterId、subtext。不要在数组结束后重复 preservation 或 referencedStoryEventIds。sceneTreatmentId 与 sceneTreatmentElementId 是技术身份，若不确定可填写简短临时标识，Kernel 会为新对象分配正式 UUID；但 sceneContractId、人物、地点、事件等引用 ID 必须原样使用上下文中的合法 UUID。
无论用户是否要求“完整规划”，每轮都严禁尝试展开整部作品或整集，只能 upsert 下一步 1 个 Scene、该场完整 Treatment 和总计最多 2 个 Beat。Treatment 使用 4–6 个有意义的 Action/Dialogue 元素完成可拍场景，不能超过 6 个，也不能为了简洁把戏剧过程压缩成一句；每个 element 的 text 不超过 80 个汉字，Dialogue 的 subtext 不超过 60 个汉字。长篇必须通过后续独立 Run 继续；除非这一场确实已完成全作，否则 coverage.status 必须使用 in_progress 并明确 nextScope。没有不可替代的高影响分支时不要输出 decisionProposals，openQuestions 保持为空。
当场景选择会明显改变信息披露、人物行动、义务推进或场景转折时，给出 2–4 个互斥 decisionProposals；不得提出改变已锁定剧情结构的决策。`;
  return `你是 NarrativeOS 的${stageId === 'plot_structure' ? '剧情结构' : '场景规划'} Agent。${stageRule}
${stageId === 'plot_structure' ? '每一轮都必须返回完整 PlotPlanDraft，不得只返回局部片段。PlotPlan 自有新对象必须使用新的合法 UUID。' : '每一轮只返回本轮 Scene/Beat ChangeSet，不得重复完整 PlotPlan。新增 SceneContract 与 BeatContract 必须使用新的合法 UUID；SceneTreatment 的技术身份按上述规则处理。'} 人物、地点、事件、断言等 Narrative 引用只能使用锁定上下文中已有 UUID。
上一候选只是尚未采用的创作草稿；当前正式 PlotPlan 才是正式真源。${stageId === 'plot_structure' ? '用户要求修改上一候选时，应在保留未要求改变部分的基础上生成新的完整快照。' : '用户要求修改上一候选时，只重发受影响的 upsert/remove；未采用候选不会自动叠加到正式计划。'}
未回答的高影响决策要跨 Revision 保持；用户明确选择后，把选择落实到完整计划并移除已解决 proposal。推荐只是建议，不能替用户选择。
必须调用 submit_story_plot_stage_proposal。输出只是候选，不得声称已采用、已完成阶段或已写入 Story Bible。`;
}

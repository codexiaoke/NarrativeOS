import { createHash } from 'node:crypto';

import type {
  ExecutableStoryStageAgentStageId,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryStageAgentCandidateHistoryEntry,
  StoryStageAgentMessage,
  StoryStageAgentProposal,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { stageAgentPreset } from './stage-agent-preset';

export function compileStageAgentContext(input: {
  readonly candidateHistory: readonly StoryStageAgentCandidateHistoryEntry[];
  readonly conversation: readonly Pick<StoryStageAgentMessage, 'content' | 'role'>[];
  readonly instruction: string;
  readonly ontology: NarrativeOntologySnapshot;
  readonly overview: NarrativeOverview;
  readonly plot: PlotPlanSnapshot;
  readonly previousCandidate: StoryStageAgentProposal | null;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly worldState: WorldStateSnapshot;
}) {
  const preset = stageAgentPreset(input.stageId);
  const context = {
    currentStoryDesign: clipLongStrings(input.overview.currentStoryDesign),
    recentCandidates: compactRecentCandidateContext(input.candidateHistory),
    lockedStoryBaseline: input.overview.currentStoryBaseline,
    ontology: compactOntologyContext(input.ontology),
    plotPlan: compactPlotPlanContext(input.plot.currentVersion),
    stageId: input.stageId,
    targetCanon: clipLongStrings(input.overview.targetCanon),
    previousCandidate: compactPreviousCandidateContext(input.previousCandidate),
    worldState: clipLongStrings(
      compactWorldStateContext(input.worldState, {
        includeNarrativeProfiles: input.stageId === 'world_building',
      }),
    ),
  };
  const contextContent = JSON.stringify(context);
  const systemPrompt = [
    `你是 NarrativeOS 的${preset.role}。`,
    '你必须把提供的 Ontology Release 视为唯一类型、字段和关系词汇，不能发明未注册 ID。',
    '你读取的是 Target Canon 的锁定 Story Baseline；不要覆盖 Source Canon，也不要声称直接修改正式事实。',
    '只调用提供的一个 Proposal Tool。工具成功只形成待审候选，用户采用后 Kernel 才会调用正式命令。',
    input.stageId === 'world_building'
      ? [
          '每次提交一份可独立审阅、原子采纳的人物与世界 ChangeSet；它可以是首版建档，也可以只修改用户点名的正式实体，但不能假装已直接写入正式事实。',
          '首次建档应覆盖推动故事核心所需的主要人物、重要配角、地点、组织、道具、概念、世界规则和必要关系；不需要为了数量创建无功能实体。',
          '输出工具的硬上限是每个候选最多 4 个新建实体和 4 个实体修订。用户需要更多对象时，只提交一批自洽且可立即采纳的最多 4 个高价值实体，并在摘要中说明下一批尚需补充的对象；绝不声称本批已经交付未包含的对象。',
          '每条 assertion 的 proposedEntityKey 只能引用本批 entities 中真实提交的 key；其余对象必须等后续批次正式采纳后再用 StoryEntityId 建关系，不得引用本批省略或计划以后创建的实体。',
          '提交前先检查 worldState.entities：若尚无 nos.core.location，本批必须优先创建至少一个承载主要事件的正式地点；已有角色不要重复创建。之后再补关键道具、概念与世界规则。',
          '每批最多 10 条必要事实、0–2 个真正改变方向的决策，通过多轮待确认与采纳完成最小完整世界。',
          '整个工具参数必须少于 3500 个中文字符；每段说明只写 1 句并控制在 80 字内，禁止复述上下文、扩写场景或输出长篇散文。',
          '每个新实体都必须提供与 entityTypeId 匹配的 narrativeProfile。修改已有正式实体必须放入 entityRevisions，并原样引用 StoryEntityId 与当前 StoryEntityVersionId，禁止把它重新创建成同名实体。',
          '人物 narrativeProfile 必须包含故事功能、外在目标、内在需要、核心矛盾、弧光、性格、语言风格，以及纯文字的稳定外貌、日常衣着、发妆、身份标志和剧情状态妆造；这里只描述叙事事实，不生成图片或生产视觉方案。',
          '地点、组织、道具、概念与世界规则也必须填写对应的类型化文字档案，说明戏剧功能及其核心约束。',
          '建立每条关系前必须核对 ontology.relations 的 domainTypeIds 与 rangeTypeIds；例如 located_at 的主体只能是人物或道具，地点之间的归属不能使用 located_at，可改用允许对应类型的 related_to。',
          '引用新实体时使用 proposedEntityKey；已有正式实体使用 StoryEntityId，避免重复创建。',
          '要结束旧事实时使用 assertionEnds；要替换旧事实时新事实填写 supersedesAssertionId。不要静默删除或让互斥事实并存。',
          '当存在多个会明显改变人物弧光、关系网络或世界运行方式的方向时，默认给出 2–4 个互斥 decisionProposals，并明确推荐项、理由和影响。普通信息缺口放入 openQuestions，不伪装成决策。',
        ].join('\n')
      : [
          '每次提交一份可独立审阅、原子采纳的故事线 ChangeSet；它可以创建多个相互关联的新事件，也可以修订既有正式事件。',
          '输出工具的硬上限是每个候选合计最多 6 个新增或修订事件。即使用户要求一次生成更多，也只能直接提交按世界时间最早的 1 批最多 6 个事件；在摘要中说明剩余批次，等用户采纳后再引用正式 StoryEventId 继续，绝不把完整长篇规划写成普通文本。',
          '不要输出分析、计划、解释、Markdown 或裸 JSON；阅读上下文后立即调用唯一的 Proposal Tool。整个工具参数控制在 6500 个中文字符内，每个叙事字段只写 1 句、尽量不超过 70 字。',
          '每个事件都要写清目标、触发、行动或选择、转折与结果；这些是事件事实，不要扩写成完整场景或剧本对白。',
          '新事件必须使用稳定 proposedEventKey；修改已有事件必须放入 eventRevisions，并原样引用 StoryEventId 与当前 StoryEventVersionId，禁止重新创建同名事件。',
          '只引用 worldState.entities 中存在的 StoryEntityId。location 只能引用 entityTypeId 为 nos.core.location 的 StoryEntityId，严禁把 mainRealityFrameId、CanonScopeId、版本 ID 或其他实体冒充地点；不足时放入 openQuestions，不得发明 UUID。',
          '明确 worldRange 的世界发生顺序和 discourseRange 的观众获知顺序。assert_fact.worldRange.startOrdinal 与 end_fact.endWorldOrdinal 都必须大于或等于所属事件的结果序号（event.worldRange.endOrdinal ?? startOrdinal）。',
          '没有确定且符合 Ontology 的世界状态变化时，stateDeltas 必须使用空数组；不要为了填字段而虚构唯一性、所有权或人物状态。',
          '只有 A 的结果直接造成 B 时才把 A 写入 B.causalPredecessors；普通接续、相关、同场发生或主题呼应不是 causes。禁止自因果和因果环。',
          '事件造成的可验证世界变化必须用 stateDeltas 表达：新增事实使用 assert_fact，终止既有事实使用 end_fact；只能采用锁定 Ontology 中允许主体、客体和值类型的字段或关系。',
          '如果用户要求调整已经正式存在的事件，优先生成 Revision，并完整重述该事件当前应有的直接因果前驱和 StateDelta，不静默复制旧错误。',
          '当存在多个会明显改变主角选择、因果链、结局或主题表达的方向时，默认给出 2–4 个互斥 decisionProposals，并明确推荐项、理由和影响。普通信息缺口放入 openQuestions。',
          '完整故事线通过多轮“最多 6 个事件的候选 → 用户审阅采纳 → 下一批”完成；如果用户只要求局部修改，只提交最小影响范围，不重写无关事件。',
        ].join('\n'),
  ].join('\n');
  const fixedPrompt = `${input.instruction}\n\n锁定上下文：\n${contextContent}`;
  const conversation = fitConversation(input.conversation, 58_000 - fixedPrompt.length - 12);
  const userPrompt =
    conversation.length === 0
      ? fixedPrompt
      : `${input.instruction}\n\n最近对话：\n${conversation}\n\n锁定上下文：\n${contextContent}`;
  if (userPrompt.length > 58_000) {
    throw new Error('Story Stage Agent context exceeds the bounded prompt budget.');
  }
  return {
    contextContent,
    contextHash: hash(contextContent),
    promptHash: hash(`${systemPrompt}\n${userPrompt}`),
    systemPrompt,
    userPrompt,
  };
}

interface RecentCandidateContextSource {
  readonly candidate: {
    readonly candidateId: string;
    readonly content: { readonly rationale: string; readonly summary: string };
    readonly stageId: ExecutableStoryStageAgentStageId;
    readonly status: 'adopted' | 'pending' | 'rejected';
  };
  readonly revision: number;
}

export function compactRecentCandidateContext(
  candidateHistory: readonly RecentCandidateContextSource[],
) {
  return candidateHistory.slice(0, 5).map(({ candidate, revision }) => ({
    candidateId: candidate.candidateId,
    rationale: candidate.content.rationale,
    revision,
    stageId: candidate.stageId,
    status: candidate.status,
    summary: candidate.content.summary,
  }));
}

export function compactPreviousCandidateContext(candidate: StoryStageAgentProposal | null) {
  if (candidate === null) return null;
  const common = {
    openQuestions: candidate.openQuestions,
    rationale: candidate.rationale,
    stageId: candidate.stageId,
    summary: candidate.summary,
  };
  if (candidate.stageId === 'world_building') {
    return clipLongStrings({
      ...common,
      assertionEnds: candidate.assertionEnds,
      assertions: candidate.assertions,
      entities: candidate.entities.map((entity) => ({
        displayName: entity.displayName,
        entityTypeId: entity.entityTypeId,
        proposedEntityKey: entity.proposedEntityKey,
      })),
      entityRevisions: candidate.entityRevisions.map((revision) => ({
        displayName: revision.displayName,
        entityTypeId: revision.entityTypeId,
        expectedStoryEntityVersionId: revision.expectedStoryEntityVersionId,
        storyEntityId: revision.storyEntityId,
      })),
    });
  }
  return clipLongStrings({
    ...common,
    eventRevisions: candidate.eventRevisions.map((event) => ({
      causalPredecessors: event.causalPredecessors,
      discourseRange: event.discourseRange,
      eventType: event.eventType,
      expectedStoryEventVersionId: event.expectedStoryEventVersionId,
      location: event.location,
      participants: event.participants,
      stateDeltas: event.stateDeltas,
      storyEventId: event.storyEventId,
      title: event.title,
      worldRange: event.worldRange,
    })),
    events: candidate.events.map((event) => ({
      causalPredecessors: event.causalPredecessors,
      discourseRange: event.discourseRange,
      eventType: event.eventType,
      location: event.location,
      participants: event.participants,
      proposedEventKey: event.proposedEventKey,
      stateDeltas: event.stateDeltas,
      title: event.title,
      worldRange: event.worldRange,
    })),
  });
}

export function compactOntologyContext(ontology: NarrativeOntologySnapshot) {
  if (ontology.state !== 'ready') return ontology;
  return {
    fields: ontology.release.fields.map((field) => ({
      cardinality: field.cardinality,
      fieldId: field.fieldId,
      label: field.label,
      ownerTypeId: field.ownerTypeId,
      required: field.required,
      valueKind: field.valueKind,
    })),
    ontologyReleaseId: ontology.release.ontologyReleaseId,
    relations: ontology.release.relations.map((relation) => ({
      cardinality: relation.cardinality,
      conflictStrategy: relation.conflictStrategy,
      direction: relation.direction,
      domainTypeIds: relation.domainTypeIds,
      inverseRelationId: relation.inverseRelationId,
      label: relation.label,
      rangeTypeIds: relation.rangeTypeIds,
      relationId: relation.relationId,
      temporal: relation.temporal,
    })),
    state: ontology.state,
    types: ontology.release.types.map((type) => ({
      baseTypeId: type.baseTypeId,
      label: type.label,
      typeId: type.typeId,
    })),
  };
}

export function compactPlotPlanContext(plotPlan: PlotPlanSnapshot['currentVersion']) {
  if (plotPlan === null) return null;
  return clipLongStrings({
    arcContracts: plotPlan.arcContracts.map((arc) => ({
      arcContractId: arc.arcContractId,
      criticalChoice: arc.criticalChoice,
      desire: arc.desire,
      endState: arc.endState,
      need: arc.need,
      obstacle: arc.obstacle,
      requiredStoryEventIds: arc.requiredStoryEventIds,
      subject: arc.subject,
    })),
    climaxContract: {
      activeChoice: plotPlan.climaxContract.activeChoice,
      climaxContractId: plotPlan.climaxContract.climaxContractId,
      finalCharacterState: plotPlan.climaxContract.finalCharacterState,
      predecessorStoryEventIds: plotPlan.climaxContract.predecessorStoryEventIds,
      protagonistCharacterId: plotPlan.climaxContract.protagonistCharacterId,
      themeQuestion: plotPlan.climaxContract.themeQuestion,
    },
    dramaticObligations: plotPlan.dramaticObligations.map((obligation) => ({
      dramaticObligationId: obligation.dramaticObligationId,
      expectedPayoff: obligation.expectedPayoff,
      importance: obligation.importance,
      kind: obligation.kind,
      lifecycleState: obligation.lifecycleState,
      title: obligation.title,
    })),
    episodeContracts: plotPlan.episodeContracts.map((episode) => ({
      endingHook: episode.endingHook,
      episodeNumber: episode.episodeNumber,
      logline: episode.logline,
      openingHook: episode.openingHook,
      sceneContractIds: episode.sceneContractIds,
      targetDurationSeconds: episode.targetDurationSeconds,
      title: episode.title,
    })),
    plotPlanVersionId: plotPlan.plotPlanVersionId,
    plotThreads: plotPlan.plotThreads.map((thread) => ({
      conflict: thread.conflict,
      endingRequirement: thread.endingRequirement,
      goal: thread.goal,
      kind: thread.kind,
      participantCharacterIds: thread.participantCharacterIds,
      plotThreadId: thread.plotThreadId,
      title: thread.title,
    })),
    sceneContracts: plotPlan.sceneContracts.map((scene) => ({
      discourseRange: scene.discourseRange,
      goal: scene.goal,
      hook: scene.hook,
      locationStoryEntityId: scene.locationStoryEntityId,
      presentCharacterIds: scene.presentCharacterIds,
      requiredStoryEventIds: scene.requiredStoryEventIds,
      sceneContractId: scene.sceneContractId,
      title: scene.title,
      worldRange: scene.worldRange,
    })),
    themeStatement: plotPlan.themeStatement,
    version: plotPlan.version,
  });
}

export function compactWorldStateContext(
  worldState: WorldStateSnapshot,
  options: { readonly includeNarrativeProfiles?: boolean } = {},
) {
  const includeNarrativeProfiles = options.includeNarrativeProfiles ?? true;
  return {
    assertions: worldState.assertions.map((assertion) => {
      const common = {
        assertionId: assertion.assertionId,
        discourseRange: assertion.discourseRange,
        endedAtWorldOrdinal: assertion.endedAtWorldOrdinal,
        predicateDefinitionId: assertion.predicateDefinitionId,
        predicateKind: assertion.predicateKind,
        subject: assertion.subject,
        supersedesAssertionId: assertion.supersedesAssertionId,
        worldRange: assertion.worldRange,
      };
      return assertion.predicateKind === 'relation'
        ? { ...common, object: assertion.object }
        : { ...common, scalarValue: assertion.scalarValue };
    }),
    conflicts: worldState.conflicts,
    entities: worldState.entities.map((entity) => ({
      aliases: entity.aliases,
      description: entity.description,
      displayName: entity.displayName,
      entityTypeId: entity.entityTypeId,
      ...(includeNarrativeProfiles ? { narrativeProfile: entity.narrativeProfile } : {}),
      storyEntityId: entity.storyEntityId,
      storyEntityVersionId: entity.storyEntityVersionId,
      version: entity.version,
    })),
    events: worldState.events.map((event) => ({
      action: event.action,
      causalPredecessorEventIds: event.causalPredecessorEventIds,
      discourseRange: event.discourseRange,
      eventType: event.eventType,
      locationEntityId: event.locationEntityId,
      objective: event.objective,
      outcome: event.outcome,
      participants: event.participants,
      stateDeltas: event.stateDeltas,
      storyEventId: event.storyEventId,
      storyEventVersionId: event.storyEventVersionId,
      title: event.title,
      trigger: event.trigger,
      turn: event.turn,
      version: event.version,
      worldRange: event.worldRange,
    })),
  };
}

function fitConversation(
  messages: readonly Pick<StoryStageAgentMessage, 'content' | 'role'>[],
  availableCharacters: number,
): string {
  if (availableCharacters <= 10) return '';
  const selected: string[] = [];
  let length = 0;
  for (const message of [...messages].reverse()) {
    const formatted = `${message.role === 'user' ? '用户' : 'AI'}：${message.content}`;
    const separatorLength = selected.length === 0 ? 0 : 2;
    if (length + separatorLength + formatted.length > availableCharacters) break;
    selected.push(formatted);
    length += separatorLength + formatted.length;
  }
  return selected.reverse().join('\n\n');
}

function clipLongStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.length <= 240 ? value : `${value.slice(0, 239)}…`;
  if (Array.isArray(value)) return value.map(clipLongStrings);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, clipLongStrings(entry)]),
  );
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

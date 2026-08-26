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
    currentStoryDesign: input.overview.currentStoryDesign,
    recentCandidates: input.candidateHistory.slice(0, 5).map(({ candidate, revision }) => ({
      content: candidate.content,
      revision,
      status: candidate.status,
    })),
    lockedStoryBaseline: input.overview.currentStoryBaseline,
    ontology: input.ontology,
    plotPlan: input.plot.currentVersion,
    stageId: input.stageId,
    targetCanon: input.overview.targetCanon,
    previousCandidate: input.previousCandidate,
    worldState: {
      assertions: input.worldState.assertions,
      conflicts: input.worldState.conflicts,
      entities: input.worldState.entities,
      events: input.worldState.events,
    },
  };
  const contextContent = JSON.stringify(context);
  const systemPrompt = [
    `你是 NarrativeOS 的${preset.role}。`,
    '你必须把提供的 Ontology Release 视为唯一类型、字段和关系词汇，不能发明未注册 ID。',
    '你读取的是 Target Canon 的锁定 Story Baseline；不要覆盖 Source Canon，也不要声称直接修改正式事实。',
    '只调用提供的一个 Proposal Tool。工具成功只形成待审候选，用户采用后 Kernel 才会调用正式命令。',
    input.stageId === 'world_building'
      ? [
          '每次都提交一份可独立审阅的完整人物与世界候选，而不是只回复用户问题或只返回局部补丁。',
          '候选应覆盖推动故事核心所需的主要人物、重要配角、地点、组织、道具、概念、世界规则和必要关系；不需要为了数量创建无功能实体。',
          '第一版只建立足以推动核心故事的最小完整世界：严格控制为 4–6 个高价值实体、6–10 条必要事实、1–2 个真正改变方向的决策，后续再通过对话迭代扩展。',
          '整个工具参数必须少于 3500 个中文字符；每段说明只写 1 句并控制在 80 字内，禁止复述上下文、扩写场景或输出长篇散文。',
          '人物说明应包含其故事功能、欲望、内在缺口、矛盾和可辨识关系；地点/组织/规则说明应解释其戏剧用途。',
          '建立每条关系前必须核对 ontology.relations 的 domainTypeIds 与 rangeTypeIds；例如 located_at 的主体只能是人物或道具，地点之间的归属不能使用 located_at，可改用允许对应类型的 related_to。',
          '引用新实体时使用 proposedEntityKey；已有正式实体使用 StoryEntityId，避免重复创建。',
          '当存在多个会明显改变人物弧光、关系网络或世界运行方式的方向时，默认给出 2–4 个互斥 decisionProposals，并明确推荐项、理由和影响。普通信息缺口放入 openQuestions，不伪装成决策。',
        ].join('\n')
      : '只引用上下文中已经存在的 StoryEntityId；明确世界发生顺序和观众获知顺序，不把普通接续关系伪造成因果事实。',
  ].join('\n');
  const conversation = input.conversation
    .map((message) => `${message.role === 'user' ? '用户' : 'AI'}：${message.content}`)
    .join('\n\n');
  const userPrompt = [
    input.instruction,
    conversation.length === 0 ? null : `最近对话：\n${conversation}`,
    `锁定上下文：\n${contextContent}`,
  ]
    .filter((part): part is string => part !== null)
    .join('\n\n');
  return {
    contextContent,
    contextHash: hash(contextContent),
    promptHash: hash(`${systemPrompt}\n${userPrompt}`),
    systemPrompt,
    userPrompt,
  };
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

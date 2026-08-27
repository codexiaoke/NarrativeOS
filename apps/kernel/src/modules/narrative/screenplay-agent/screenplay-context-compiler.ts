import { createHash } from 'node:crypto';

import type {
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanVersion,
  ScreenplayAgentWorkspace,
  ScriptHandoffVersion,
  StructuredScriptVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { projectWorldContext } from '../plot-stage-agent/plot-stage-context-compiler';

export interface ScreenplayContextCompilation {
  readonly contextHash: string;
  readonly contextJson: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export function compileScreenplayContext(input: {
  readonly currentScript: StructuredScriptVersion | null;
  readonly episode: PlotPlanVersion['episodeContracts'][number];
  readonly handoff: ScriptHandoffVersion;
  readonly instruction: string;
  readonly ontology: NarrativeOntologySnapshot;
  readonly overview: NarrativeOverview;
  readonly plot: PlotPlanVersion;
  readonly workspace: ScreenplayAgentWorkspace;
  readonly world: WorldStateSnapshot;
}): ScreenplayContextCompilation {
  const contextJson = JSON.stringify({
    currentFormalScript: input.currentScript,
    handoff: input.handoff,
    narrative: {
      logline: input.overview.currentStoryDesign.logline,
      storyBaseline: input.overview.currentStoryBaseline,
      targetCanon: input.overview.targetCanon,
      title: input.overview.currentStoryDesign.title,
    },
    ontology: input.ontology,
    episode: input.episode,
    plotPlan: episodePlotContext(input.plot, input.episode.sceneContractIds),
    previousCandidate:
      input.workspace.reviewReadiness.state === 'actionable'
        ? (input.workspace.latestCandidate?.content ?? null)
        : null,
    recentConversation: completedConversation(input.workspace),
    world: projectWorldContext('scene_planning', input.world),
  });
  const systemPrompt = `你是 NarrativeOS 的剧本作者 Agent。你只能把锁定上下文中的正式故事转化为剧本，不得用模型记忆补造人物、地点、事件、事实、时代、题材或世界规则。
ScriptHandoff、StoryBaseline、PlotPlan、Ontology 和 accepted Story Graph 是唯一事实边界。所有人物、场景契约、节拍契约和事件引用必须复用上下文中的 UUID。内部剧本 UUID 与 order 由 Kernel 创建；你只需按正确顺序输出 scenes、beats 和 elements，不要自行生成内部 UUID 或 order。
本轮只实现锁定 EpisodeContract 中按 discourse order 排列的 SceneContract，并实现这些场景下的全部 BeatContract；单次最多 6 场。不要写入其他分集。未完成范围写入 coverage.nextScope。
若已有 currentFormalScript 或 previousCandidate，返回完整可采用快照：保留用户未要求改变的内容，只修改明确要求的部分；不得返回局部 Patch。
每个 ScriptScene/ScriptBeat 必须一一映射到锁定 PlotPlan 的 SceneContract/BeatContract。Scene、Beat 和同一 Beat 内 Action/Dialogue/PerformanceBeat 的 order 都从 0 连续排列。
若 SceneContract 存在 SceneTreatment，必须按其中 elements 的顺序和人物意图实现这一场的动作与对白。flexible 台词可以在不改变事实、目的、潜台词和披露边界的前提下自然扩写；preserve_exact 关键台词必须由同一 speakerCharacterId 逐字写入对应场景，不能删减、改写或挪到其他场景。SceneTreatment 是实现依据，不是允许补造事实的来源。
DialogueLine 的 speakerCharacterId 只能引用 world.entities 中已有角色。referencedStoryEventIds 只能引用 world.events 中已有事件。首版 communicatedPropositionIds 必须为空，因为当前剧本上下文未提供可安全引用的 Proposition 快照。
DialogueLine 是一名说话者的一次连续发声；每条对白使用本次候选内唯一的简短 lineKey。打断后继续要拆成新 DialogueLine，并用 continuationOfLineKey 指向前一句。普通接话只靠 elements 数组顺序；只有同起、重叠、打断或齐声才写入 interactions，并使用 lineKey 连接。停顿、呼吸、迟疑、非语言发声、反应和静默使用 performance element。
必须调用 submit_screenplay_candidate。输出只是候选，不得声称已经采用、发布、修改 Story Bible 或完成导演分镜。`;
  return {
    contextHash: createHash('sha256').update(contextJson).digest('hex'),
    contextJson,
    systemPrompt,
    userPrompt: `用户本轮要求：\n${input.instruction}\n\n锁定的本地项目上下文：\n${contextJson}`,
  };
}

function episodePlotContext(plot: PlotPlanVersion, sceneContractIds: readonly string[]) {
  const allowed = new Set(sceneContractIds);
  return {
    ...plot,
    beatContracts: plot.beatContracts.filter((beat) => allowed.has(beat.sceneContractId)),
    episodeContracts: plot.episodeContracts.filter((episode) =>
      episode.sceneContractIds.some((sceneId) => allowed.has(sceneId)),
    ),
    sceneContracts: plot.sceneContracts.filter((scene) => allowed.has(scene.sceneContractId)),
    sceneTreatments: plot.sceneTreatments.filter((treatment) =>
      allowed.has(treatment.sceneContractId),
    ),
  };
}

function completedConversation(workspace: ScreenplayAgentWorkspace) {
  const completedRuns = new Set(
    workspace.messages
      .filter((message) => message.role === 'assistant')
      .map((message) => message.runId),
  );
  return workspace.messages
    .filter((message) => completedRuns.has(message.runId))
    .slice(-20)
    .map(({ content, role }) => ({ content, role }));
}
